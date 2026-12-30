import crypto from "node:crypto";
import mongoose from "mongoose";
import Purchase from "../models/purchase.model.js";
import Transaction from "../models/transaction.model.js";
import Vendor from "../models/vendor.model.js";
import { amountToKobo } from "../utils/financial-amount.js";
import User from "../models/user.model.js";
import VendorEarning from "../models/vendorEarning.model.js";
import VendorSettlement from "../models/vendorSettlement.model.js";
import VendorSettlementAccount from "../models/vendorSettlementAccount.model.js";
import { writeAdminAuditLogInTransaction } from "./admin-audit.service.js";

const ACTIVE_STATUSES = ["pending", "approved", "processing"];
const FUNDED_STATUSES = [...ACTIVE_STATUSES, "paid"];

export class VendorSettlementError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.name = "VendorSettlementError";
    this.statusCode = statusCode;
  }
}

const conflict = (message) => {
  throw new VendorSettlementError(409, message);
};

const invalid = (message) => {
  throw new VendorSettlementError(400, message);
};

const safeKobo = (value, label) => {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`Invalid ${label} amount in kobo.`);
  }
  return BigInt(value);
};

const transactionUnsupported = (error) =>
  error?.code === 20 ||
  error?.code === 303 ||
  /transaction numbers are only allowed|does not support transactions|transactions are not supported/i.test(
    error?.message || ""
  );

const createSettlementAccount = async (vendorId) => {
  try {
    await VendorSettlementAccount.updateOne(
      { vendor: vendorId },
      { $setOnInsert: { vendor: vendorId } },
      { upsert: true }
    );
  } catch (error) {
    if (error?.code !== 11000) throw error;
    if (!(await VendorSettlementAccount.exists({ vendor: vendorId }))) {
      throw error;
    }
  }
};

const lockVendorAccount = async (vendorId, session) => {
  const account = await VendorSettlementAccount.findOneAndUpdate(
    { vendor: vendorId },
    { $inc: { lockVersion: 1 } },
    { returnDocument: "after", session }
  );
  if (!account) throw new Error("Vendor settlement account could not be locked.");
};

const withVendorTransaction = async (vendorId, operation) => {
  await createSettlementAccount(vendorId);
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      await lockVendorAccount(vendorId, session);
      result = await operation(session);
    });
    return result;
  } catch (error) {
    if (transactionUnsupported(error)) {
      throw new VendorSettlementError(
        503,
        "Vendor settlement changes require MongoDB transaction support; no balance was changed."
      );
    }
    throw error;
  } finally {
    await session.endSession();
  }
};

export const requireApprovedVendor = async (vendorId, session = null) => {
  const vendor = await Vendor.findOne({
    _id: vendorId,
    status: "approved",
  }).session(session);
  if (!vendor) {
    throw new VendorSettlementError(
      403,
      "An approved vendor profile is required for settlement services."
    );
  }
  const user = await User.findById(vendor.user).select("role status").session(session);
  if (!user || user.status !== "active" || user.role !== "vendor") {
    throw new VendorSettlementError(
      403,
      "An active vendor account is required for settlement services."
    );
  }
  return vendor;
};

export const recordVendorSaleEarning = async ({ purchaseId, transactionId }) => {
  if (
    !mongoose.isValidObjectId(purchaseId) ||
    !mongoose.isValidObjectId(transactionId)
  ) {
    invalid("Invalid purchase or transaction reference.");
  }
  const [purchase, transaction] = await Promise.all([
    Purchase.findById(purchaseId),
    Transaction.findById(transactionId),
  ]);
  const refundedAfterPayment =
    transaction?.status === "refunded" &&
    transaction?.refundStatus === "full" &&
    purchase?.status === "refunded" &&
    purchase?.refundStatus === "full";
  if (
    !purchase ||
    !transaction ||
    transaction.provider !== "paystack" ||
    (transaction.status !== "success" && !refundedAfterPayment) ||
    !transaction.paidAt ||
    !transaction.verifiedAt ||
    (purchase.status !== "verified" && !refundedAfterPayment) ||
    String(transaction.purchase) !== String(purchase._id) ||
    String(transaction.vendor) !== String(purchase.vendor) ||
    String(transaction.customer) !== String(purchase.customer) ||
    String(transaction.product) !== String(purchase.product)
  ) {
    return null;
  }
  if (
    String(transaction.currency).trim().toUpperCase() !== "NGN" ||
    String(purchase.currency).trim().toUpperCase() !== "NGN" ||
    String(transaction.currency).trim().toUpperCase() !==
      String(purchase.currency).trim().toUpperCase()
  ) {
    throw new Error("Verified transaction and purchase currencies do not match.");
  }
  if (
    transaction.currency.toUpperCase() !== "NGN" ||
    (!refundedAfterPayment &&
      (transaction.refundStatus !== "none" ||
        purchase.refundStatus !== "none"))
  ) {
    return null;
  }
  const expectedAmount = amountToKobo(purchase.amount);
  if (
    !Number.isSafeInteger(transaction.amount) ||
    transaction.amount !== expectedAmount
  ) {
    throw new Error("Verified transaction and purchase amounts do not match.");
  }
  if (!(await Vendor.exists({ _id: purchase.vendor }))) {
    throw new Error("Verified purchase references an unknown vendor.");
  }

  try {
    return await VendorEarning.create({
      vendor: purchase.vendor,
      purchase: purchase._id,
      transaction: transaction._id,
      kind: "sale_gross",
      amountKobo: transaction.amount,
      currency: "NGN",
      idempotencyKey: `sale:${transaction._id}`,
      reason: "Verified Paystack purchase gross receipt.",
    });
  } catch (error) {
    if (error?.code !== 11000) throw error;
    const existing = await VendorEarning.findOne({
      transaction: transaction._id,
      kind: "sale_gross",
    });
    if (
      !existing ||
      existing.amountKobo !== transaction.amount ||
      existing.currency !== "NGN" ||
      String(existing.purchase) !== String(purchase._id) ||
      String(existing.vendor) !== String(purchase.vendor)
    ) {
      throw new Error("Existing vendor earning conflicts with verified payment.");
    }
    return existing;
  }
};

export const recordVendorRefundReversal = async ({ purchaseId, session = null }) => {
  if (!mongoose.isValidObjectId(purchaseId)) {
    invalid("Invalid purchase ID.");
  }
  const purchaseQuery = Purchase.findById(purchaseId);
  if (session) purchaseQuery.session(session);
  const purchase = await purchaseQuery;
  if (!purchase || purchase.status !== "refunded" || purchase.refundStatus !== "full") {
    return null;
  }
  const transactionQuery = Transaction.findOne({
    purchase: purchase._id,
    status: "refunded",
    refundStatus: "full",
  });
  if (session) transactionQuery.session(session);
  const transaction = await transactionQuery;
  if (!transaction) return null;
  const saleQuery = VendorEarning.findOne({
    vendor: purchase.vendor,
    purchase: purchase._id,
    transaction: transaction._id,
    kind: "sale_gross",
  });
  if (session) saleQuery.session(session);
  const sale = await saleQuery;
  if (!sale) return null;

  const createReversal = async (activeSession) => {
    const existingQuery = VendorEarning.findOne({
      transaction: transaction._id,
      kind: "refund_reversal",
    });
    if (activeSession) existingQuery.session(activeSession);
    const existing = await existingQuery;
    if (existing) return existing;
    const [reversal] = await VendorEarning.create(
      [
        {
          vendor: purchase.vendor,
          purchase: purchase._id,
          transaction: transaction._id,
          kind: "refund_reversal",
          amountKobo: sale.amountKobo,
          currency: "NGN",
          idempotencyKey: `refund:${transaction._id}`,
          reverses: sale._id,
          reason: "Full refund reversal of gross vendor receipt.",
        },
      ],
      activeSession ? { session: activeSession } : {}
    );
    return reversal;
  };

  try {
    return session
      ? await createReversal(session)
      : await withVendorTransaction(purchase.vendor, createReversal);
  } catch (error) {
    if (error?.code !== 11000 || session) throw error;
    const existingQuery = VendorEarning.findOne({
      transaction: transaction._id,
      kind: "refund_reversal",
    });
    return existingQuery;
  }
};

export const reconcileVendorEarnings = async ({ limit = 500, afterId = null } = {}) => {
  const filter = {
    status: { $in: ["success", "refunded"] },
    currency: "NGN",
  };
  if (afterId) {
    if (!mongoose.isValidObjectId(afterId)) {
      invalid("Invalid reconciliation cursor.");
    }
    filter._id = { $gt: afterId };
  }
  const transactions = await Transaction.find(filter)
    .sort({ _id: 1 })
    .limit(limit)
    .select("_id purchase status");
  let salesCreated = 0;
  let reversalsCreated = 0;
  for (const transaction of transactions) {
    if (transaction.status === "success") {
      const before = await VendorEarning.exists({
        transaction: transaction._id,
        kind: "sale_gross",
      });
      await recordVendorSaleEarning({
        purchaseId: transaction.purchase,
        transactionId: transaction._id,
      });
      if (!before) {
        const after = await VendorEarning.exists({
          transaction: transaction._id,
          kind: "sale_gross",
        });
        if (after) salesCreated += 1;
      }
    } else {
      await recordVendorSaleEarning({
        purchaseId: transaction.purchase,
        transactionId: transaction._id,
      });
      const before = await VendorEarning.exists({
        transaction: transaction._id,
        kind: "refund_reversal",
      });
      await recordVendorRefundReversal({
        purchaseId: transaction.purchase,
      });
      if (!before) {
        const after = await VendorEarning.exists({
          transaction: transaction._id,
          kind: "refund_reversal",
        });
        if (after) reversalsCreated += 1;
      }
    }
  }
  return {
    scanned: transactions.length,
    salesCreated,
    reversalsCreated,
    nextCursor:
      transactions.length === limit
        ? String(transactions[transactions.length - 1]._id)
        : null,
  };
};

const configuredSettlementEnabled = () =>
  process.env.VENDOR_SETTLEMENTS_ENABLED?.trim().toLowerCase() === "true" &&
  process.env.VENDOR_SETTLEMENT_GROSS_BASIS_CONFIRMED?.trim().toLowerCase() ===
    "true";

const activeAmountForCredit = (credit, transaction, purchase, reversalAmount) => {
  const original = safeKobo(credit.amountKobo, "vendor earning");
  if (reversalAmount > original) {
    return { eligible: 0n, hold: 0n, invalid: true };
  }
  if (
    transaction?.refundStatus === "partial" ||
    purchase?.refundStatus === "partial"
  ) {
    return { eligible: 0n, hold: original - reversalAmount, invalid: false };
  }
  if (
    transaction?.refundStatus === "full" ||
    purchase?.refundStatus === "full" ||
    transaction?.status === "refunded" ||
    purchase?.status === "refunded"
  ) {
    return { eligible: 0n, hold: 0n, invalid: reversalAmount !== original };
  }
  if (!transaction || transaction.status !== "success") {
    return { eligible: 0n, hold: original - reversalAmount, invalid: false };
  }
  return { eligible: original - reversalAmount, hold: 0n, invalid: false };
};

const loadVendorAmounts = async (vendorId, session = null) => {
  const [entries, settlements] = await Promise.all([
    VendorEarning.find({ vendor: vendorId }).session(session).lean(),
    VendorSettlement.find({
      vendor: vendorId,
      status: { $in: FUNDED_STATUSES },
    })
      .select("status amountKobo allocations")
      .session(session)
      .lean(),
  ]);
  const credits = entries.filter((entry) => entry.kind === "sale_gross");
  const reversals = entries.filter((entry) => entry.kind === "refund_reversal");
  const reversalBySale = new Map();
  for (const reversal of reversals) {
    const key = String(reversal.reverses);
    reversalBySale.set(
      key,
      (reversalBySale.get(key) || 0n) +
        safeKobo(reversal.amountKobo, "vendor refund reversal")
    );
  }

  const transactionIds = [...new Set(credits.map((entry) => String(entry.transaction)))];
  const purchaseIds = [...new Set(credits.map((entry) => String(entry.purchase)))];
  const [transactions, purchases] = await Promise.all([
    Transaction.find({ _id: { $in: transactionIds } })
      .select("_id status refundStatus")
      .session(session)
      .lean(),
    Purchase.find({ _id: { $in: purchaseIds } })
      .select("_id status refundStatus")
      .session(session)
      .lean(),
  ]);
  const transactionById = new Map(
    transactions.map((transaction) => [String(transaction._id), transaction])
  );
  const purchaseById = new Map(
    purchases.map((purchase) => [String(purchase._id), purchase])
  );

  let grossPaidSales = 0n;
  let grossRefundReversals = 0n;
  let refundHold = 0n;
  let eligibleGross = 0n;
  let inconsistent = false;
  const eligibleCredits = [];
  const eligibleCreditAmounts = new Map();

  for (const credit of credits) {
    const original = safeKobo(credit.amountKobo, "vendor earning");
    grossPaidSales += original;
    const reversal = reversalBySale.get(String(credit._id)) || 0n;
    const state = activeAmountForCredit(
      credit,
      transactionById.get(String(credit.transaction)),
      purchaseById.get(String(credit.purchase)),
      reversal
    );
    grossRefundReversals += reversal;
    refundHold += state.hold;
    eligibleGross += state.eligible;
    if (state.invalid) inconsistent = true;
    if (state.eligible > 0n) {
      eligibleCredits.push(credit);
      eligibleCreditAmounts.set(String(credit._id), state.eligible);
    }
  }

  let pendingSettlements = 0n;
  let reservedSettlements = 0n;
  let paidSettlements = 0n;
  let allocated = 0n;
  const usedByEarning = new Map();
  for (const settlement of settlements) {
    const amount = safeKobo(settlement.amountKobo, "vendor settlement");
    if (settlement.status === "pending") pendingSettlements += amount;
    if (["approved", "processing"].includes(settlement.status)) {
      reservedSettlements += amount;
    }
    if (settlement.status === "paid") paidSettlements += amount;
    for (const allocation of settlement.allocations || []) {
      const allocationAmount = safeKobo(
        allocation.amountKobo,
        "settlement allocation"
      );
      const earningId = String(allocation.vendorEarning);
      usedByEarning.set(
        earningId,
        (usedByEarning.get(earningId) || 0n) + allocationAmount
      );
      allocated += allocationAmount;
    }
  }
  for (const [earningId, amount] of usedByEarning) {
    const available = eligibleCreditAmounts.get(earningId) || 0n;
    if (amount > available) inconsistent = true;
  }

  const beforeReservations = eligibleGross;
  const rawAvailable = beforeReservations - allocated;
  const recoveryExposure = rawAvailable < 0n ? -rawAvailable : 0n;
  if (rawAvailable < 0n) inconsistent = true;
  const available = rawAvailable > 0n ? rawAvailable : 0n;
  return {
    grossPaidSales,
    grossRefundReversals,
    refundHold,
    pendingSettlements,
    reservedSettlements,
    paidSettlements,
    available,
    recoveryExposure,
    inconsistent,
    eligibleCredits,
    eligibleGross,
    settlements,
  };
};

const summaryResponse = (amounts) => ({
  currency: "NGN",
  grossPaidSalesKobo: amounts.grossPaidSales.toString(),
  grossRefundReversalsKobo: amounts.grossRefundReversals.toString(),
  refundHoldKobo: amounts.refundHold.toString(),
  pendingSettlementKobo: amounts.pendingSettlements.toString(),
  reservedSettlementKobo: amounts.reservedSettlements.toString(),
  totalPaidSettlementsKobo: amounts.paidSettlements.toString(),
  availableSettlementBalanceKobo: configuredSettlementEnabled()
    ? amounts.available.toString()
    : "0",
  unconfiguredGrossBalanceKobo: configuredSettlementEnabled()
    ? "0"
    : amounts.available.toString(),
  recoveryExposureKobo: amounts.recoveryExposure.toString(),
  requiresReview: amounts.inconsistent,
  settlementRequestsEnabled: configuredSettlementEnabled(),
});

export const getVendorEarningsSummary = async (vendorId) => {
  await requireApprovedVendor(vendorId);
  return summaryResponse(await loadVendorAmounts(vendorId));
};

const settlementReference = () =>
  `VST-${crypto.randomUUID().replace(/-/g, "").toUpperCase()}`;

const allocateVendorEarnings = (credits, settlements, amountKobo) => {
  const used = new Map();
  for (const settlement of settlements) {
    for (const allocation of settlement.allocations || []) {
      const earningId = String(allocation.vendorEarning);
      used.set(
        earningId,
        (used.get(earningId) || 0n) +
          safeKobo(allocation.amountKobo, "settlement allocation")
      );
    }
  }
  let remaining = BigInt(amountKobo);
  const allocations = [];
  for (const credit of credits) {
    const creditAmount = safeKobo(credit.amountKobo, "vendor earning");
    const alreadyAllocated = used.get(String(credit._id)) || 0n;
    if (alreadyAllocated > creditAmount) {
      conflict("Vendor earning reservations require administrative review.");
    }
    const amount = creditAmount - alreadyAllocated;
    const reserved = amount < remaining ? amount : remaining;
    if (reserved > 0n) {
      allocations.push({
        vendorEarning: credit._id,
        amountKobo: Number(reserved),
      });
      remaining -= reserved;
    }
    if (remaining === 0n) break;
  }
  if (remaining > 0n) conflict("Available vendor earnings are insufficient.");
  return allocations;
};

export const createVendorSettlement = async ({
  vendorId,
  amountKobo,
  idempotencyKey,
}) => {
  if (!configuredSettlementEnabled()) {
    throw new VendorSettlementError(
      503,
      "Vendor settlements are disabled until the gross settlement basis is explicitly confirmed."
    );
  }
  await requireApprovedVendor(vendorId);
  const existing = await VendorSettlement.findOne({ vendor: vendorId, idempotencyKey });
  if (existing) {
    if (existing.amountKobo !== amountKobo) {
      conflict("Idempotency key was already used for a different request.");
    }
    return { settlement: existing, duplicate: true };
  }

  try {
    const settlement = await withVendorTransaction(vendorId, async (session) => {
      await requireApprovedVendor(vendorId, session);
      const duplicate = await VendorSettlement.findOne({
        vendor: vendorId,
        idempotencyKey,
      }).session(session);
      if (duplicate) {
        if (duplicate.amountKobo !== amountKobo) {
          conflict("Idempotency key was already used for a different request.");
        }
        return duplicate;
      }
      const amounts = await loadVendorAmounts(vendorId, session);
      if (amounts.inconsistent) {
        conflict("Vendor earnings require administrative reconciliation.");
      }
      if (BigInt(amountKobo) > amounts.available) {
        conflict("Available vendor settlement balance is insufficient.");
      }
      const allocations = allocateVendorEarnings(
        amounts.eligibleCredits,
        amounts.settlements,
        amountKobo
      );
      const [created] = await VendorSettlement.create(
        [
          {
            vendor: vendorId,
            reference: settlementReference(),
            idempotencyKey,
            amountKobo,
            currency: "NGN",
            status: "pending",
            allocations,
          },
        ],
        { session }
      );
      return created;
    });
    return { settlement, duplicate: false };
  } catch (error) {
    if (error?.code === 11000) {
      const duplicate = await VendorSettlement.findOne({
        vendor: vendorId,
        idempotencyKey,
      });
      if (duplicate && duplicate.amountKobo === amountKobo) {
        return { settlement: duplicate, duplicate: true };
      }
      if (duplicate) conflict("Idempotency key was already used for a different request.");
    }
    throw error;
  }
};

const ensureSettlementFunded = async (vendorId, settlement, session) => {
  const allocated = (settlement.allocations || []).reduce(
    (sum, allocation) =>
      sum + safeKobo(allocation.amountKobo, "settlement allocation"),
    0n
  );
  if (allocated !== safeKobo(settlement.amountKobo, "settlement")) {
    conflict("Settlement reservation is incomplete; payout is blocked.");
  }
  const amounts = await loadVendorAmounts(vendorId, session);
  if (amounts.inconsistent) {
    conflict("Vendor earnings require administrative reconciliation.");
  }
  const available = new Map(
    amounts.eligibleCredits.map((credit) => [String(credit._id), credit])
  );
  for (const allocation of settlement.allocations || []) {
    if (!available.has(String(allocation.vendorEarning))) {
      conflict("Reserved vendor earnings are under refund review; payout is blocked.");
    }
  }
};

export const transitionVendorSettlement = async ({
  settlementId,
  vendorId = null,
  actorUserId = null,
  fromStatuses,
  status,
  reviewNotes,
  rejectionReason,
  payoutReference,
  amountKobo,
  currency,
  paymentDate,
  evidenceReference,
}) => {
  if (!mongoose.isValidObjectId(settlementId)) {
    invalid("Invalid vendor settlement ID.");
  }
  if (
    ["approved", "processing", "paid"].includes(status) &&
    !configuredSettlementEnabled()
  ) {
    throw new VendorSettlementError(
      503,
      "Vendor settlement processing is disabled until the gross settlement basis is explicitly confirmed."
    );
  }
  const preliminary = await VendorSettlement.findById(settlementId).select("vendor");
  if (!preliminary) {
    throw new VendorSettlementError(404, "Vendor settlement not found.");
  }
  if (vendorId && String(preliminary.vendor) !== String(vendorId)) {
    throw new VendorSettlementError(404, "Vendor settlement not found.");
  }

  try {
    return await withVendorTransaction(preliminary.vendor, async (session) => {
      const settlement = await VendorSettlement.findOne({
        _id: settlementId,
        ...(vendorId ? { vendor: vendorId } : {}),
      }).session(session);
      if (!settlement) {
        throw new VendorSettlementError(404, "Vendor settlement not found.");
      }
      if (!fromStatuses.includes(settlement.status)) {
        conflict(`Settlement cannot transition from ${settlement.status} to ${status}.`);
      }
      const previousStatus = settlement.status;
      if (status === "paid") {
        if (
          amountKobo !== settlement.amountKobo ||
          currency !== settlement.currency ||
          !payoutReference ||
          !paymentDate ||
          !evidenceReference
        ) {
          invalid("Confirmed payout details must match the reserved settlement.");
        }
      }
      if (["approved", "processing", "paid"].includes(status)) {
        await requireApprovedVendor(preliminary.vendor, session);
        await ensureSettlementFunded(preliminary.vendor, settlement, session);
      }

      const now = new Date();
      settlement.status = status;
      if (actorUserId) settlement.reviewer = actorUserId;
      if (reviewNotes !== undefined) settlement.reviewNotes = reviewNotes;
      if (rejectionReason !== undefined) settlement.rejectionReason = rejectionReason;
      if (status === "approved") settlement.approvedAt = now;
      if (status === "processing") settlement.processingAt = now;
      if (status === "paid") {
        settlement.paidAt = now;
        settlement.payoutReference = payoutReference;
        settlement.paymentDate = paymentDate;
        settlement.evidenceReference = evidenceReference;
        settlement.paidConfirmedBy = actorUserId;
      }
      if (status === "failed") {
        settlement.failedAt = now;
        settlement.rejectionReason = rejectionReason;
        if (payoutReference) settlement.payoutReference = payoutReference;
      }
      await settlement.save({ session });
      if (actorUserId && !vendorId) {
        const vendor = await Vendor.findById(preliminary.vendor)
          .select("user")
          .session(session);
        await writeAdminAuditLogInTransaction({
          session,
          adminUserId: actorUserId,
          targetUserId: vendor?.user || null,
          targetVendorId: preliminary.vendor,
          targetResourceType: "vendor_settlement",
          targetResourceId: settlement._id,
          action: "vendor_settlement.status_changed",
          previousValue: {
            status: previousStatus,
            amountKobo: settlement.amountKobo,
            currency: settlement.currency,
          },
          newValue: {
            status: settlement.status,
            amountKobo: settlement.amountKobo,
            currency: settlement.currency,
            payoutReference: status === "paid" ? payoutReference : undefined,
            paymentDate: status === "paid" ? paymentDate : undefined,
            evidenceReference: status === "paid" ? evidenceReference : undefined,
            confirmedAt: status === "paid" ? now : undefined,
            confirmedBy: status === "paid" ? actorUserId : undefined,
            rejectionReason: rejectionReason || undefined,
            reviewNotes: reviewNotes || undefined,
          },
          reason: rejectionReason || reviewNotes || "",
        });
      }
      return settlement;
    });
  } catch (error) {
    if (error?.code === 11000 && payoutReference) {
      conflict("Payout reference has already been recorded.");
    }
    throw error;
  }
};

export const serializeVendorSettlement = (settlement) => ({
  id: settlement._id,
  vendor:
    settlement.vendor?.businessName
      ? {
          id: settlement.vendor._id,
          businessName: settlement.vendor.businessName,
          status: settlement.vendor.status,
        }
      : settlement.vendor,
  reference: settlement.reference,
  amountKobo: settlement.amountKobo,
  currency: settlement.currency,
  status: settlement.status,
  reviewer:
    settlement.reviewer?.firstName
      ? {
          id: settlement.reviewer._id,
          firstName: settlement.reviewer.firstName,
          lastName: settlement.reviewer.lastName,
        }
      : settlement.reviewer,
  reviewNotes: settlement.reviewNotes,
  rejectionReason: settlement.rejectionReason,
  payoutReference: settlement.payoutReference,
  approvedAt: settlement.approvedAt,
  processingAt: settlement.processingAt,
  paidAt: settlement.paidAt,
  failedAt: settlement.failedAt,
  createdAt: settlement.createdAt,
  updatedAt: settlement.updatedAt,
});

export const serializeAdminVendorSettlement = (settlement) => ({
  ...serializeVendorSettlement(settlement),
  paymentDate: settlement.paymentDate,
  evidenceReference: settlement.evidenceReference,
  paidConfirmedBy:
    settlement.paidConfirmedBy?.firstName
      ? {
          id: settlement.paidConfirmedBy._id,
          firstName: settlement.paidConfirmedBy.firstName,
          lastName: settlement.paidConfirmedBy.lastName,
        }
      : settlement.paidConfirmedBy,
});

export const getVendorSettlementSummary = async (vendorId) => {
  await requireApprovedVendor(vendorId);
  return summaryResponse(await loadVendorAmounts(vendorId));
};
