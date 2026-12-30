import crypto from "node:crypto";
import mongoose from "mongoose";
import Affiliate from "../models/affiliate.model.js";
import BankBeneficiary from "../models/bankBeneficiary.model.js";
import CommissionLedger from "../models/commissionLedger.model.js";
import User from "../models/user.model.js";
import Withdrawal from "../models/withdrawal.model.js";
import WithdrawalAccount from "../models/withdrawalAccount.model.js";
import { writeAdminAuditLogInTransaction } from "./admin-audit.service.js";

const AFFILIATE_ROLES = [
  "main_affiliate",
  "sub_affiliate",
  "third_party_affiliate",
];
const ACTIVE_WITHDRAWAL_STATUSES = ["pending", "approved", "processing"];
const RESERVED_ALLOCATION_STATUSES = [
  ...ACTIVE_WITHDRAWAL_STATUSES,
  "paid",
];
const EARNED_COMMISSION_STATUSES = [
  "pending",
  "approved",
  "available",
  "processing",
  "paid",
];

export class WithdrawalServiceError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.name = "WithdrawalServiceError";
    this.statusCode = statusCode;
  }
}

const invalid = (message) => {
  throw new WithdrawalServiceError(400, message);
};

const conflict = (message) => {
  throw new WithdrawalServiceError(409, message);
};

const checkedKobo = (value, label) => {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`Invalid ${label} amount in kobo.`);
  }
  return BigInt(value);
};

const addKobo = (total, amount, label) =>
  total + checkedKobo(amount, label);

const makeReference = () =>
  `WDR-${crypto.randomUUID().replace(/-/g, "").toUpperCase()}`;

const ensureWithdrawalsEnabled = () => {
  if (process.env.WITHDRAWALS_ENABLED?.trim().toLowerCase() !== "true") {
    throw new WithdrawalServiceError(
      503,
      "Withdrawal requests are disabled until withdrawal policies are configured."
    );
  }
};

const ensureEligibleAffiliate = async (userId, session = null) => {
  const [affiliate, user] = await Promise.all([
    Affiliate.findOne({ user: userId }).session(session),
    User.findById(userId).select("role status").session(session),
  ]);
  if (
    !affiliate ||
    !user ||
    user.status !== "active" ||
    user.role !== affiliate.role ||
    affiliate.status !== "approved" ||
    !AFFILIATE_ROLES.includes(affiliate.role)
  ) {
    throw new WithdrawalServiceError(
      403,
      "Only approved affiliates can access withdrawal services."
    );
  }
  return affiliate;
};

const ensureAccountExists = async (userId) => {
  try {
    await WithdrawalAccount.updateOne(
      { user: userId },
      { $setOnInsert: { user: userId } },
      { upsert: true }
    );
  } catch (error) {
    if (error?.code !== 11000) throw error;
    if (!(await WithdrawalAccount.exists({ user: userId }))) throw error;
  }
};

const acquireAccountLock = async (userId, session) => {
  const account = await WithdrawalAccount.findOneAndUpdate(
    { user: userId },
    { $inc: { lockVersion: 1 } },
    { returnDocument: "after", session }
  );
  if (!account) {
    throw new Error("Withdrawal account could not be locked.");
  }
};

const transactionNotSupported = (error) =>
  error?.code === 20 ||
  error?.code === 303 ||
  /transaction numbers are only allowed|does not support transactions|transactions are not supported/i.test(
    error?.message || ""
  );

const withAccountTransaction = async (userId, operation) => {
  await ensureAccountExists(userId);
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      await acquireAccountLock(userId, session);
      result = await operation(session);
    });
    return result;
  } catch (error) {
    if (transactionNotSupported(error)) {
      throw new WithdrawalServiceError(
        503,
        "Withdrawal changes require MongoDB transaction support; no balance was changed."
      );
    }
    throw error;
  } finally {
    await session.endSession();
  }
};

const loadAccountAmounts = async (userId, session) => {
  const ledgers = await CommissionLedger.find({
    beneficiaryUser: userId,
    beneficiaryRole: { $in: AFFILIATE_ROLES },
    status: { $in: EARNED_COMMISSION_STATUSES },
  })
    .select("_id status commissionAmount")
    .session(session)
    .lean();
  const availableLedgers = ledgers.filter(
    (ledger) => ledger.status === "available"
  );
  const availableById = new Map(
    availableLedgers.map((ledger) => [String(ledger._id), ledger])
  );
  const withdrawals = await Withdrawal.find({
    user: userId,
    status: { $in: RESERVED_ALLOCATION_STATUSES },
  })
    .select("status amountKobo allocations")
    .session(session)
    .lean();

  let commissionBalance = 0n;
  let availableCommission = 0n;
  let reservedBalance = 0n;
  let totalWithdrawn = 0n;
  let usedAvailableAllocations = 0n;
  const allocatedByLedger = new Map();
  let requiresReview = false;

  for (const ledger of ledgers) {
    const amount = checkedKobo(ledger.commissionAmount, "commission");
    commissionBalance += amount;
    if (ledger.status === "available") {
      availableCommission += amount;
    }
  }

  for (const withdrawal of withdrawals) {
    const amount = checkedKobo(withdrawal.amountKobo, "withdrawal");
    if (ACTIVE_WITHDRAWAL_STATUSES.includes(withdrawal.status)) {
      reservedBalance += amount;
    }
    if (withdrawal.status === "paid") {
      totalWithdrawn += amount;
    }

    for (const allocation of withdrawal.allocations || []) {
      const allocationAmount = checkedKobo(
        allocation.amountKobo,
        "withdrawal allocation"
      );
      const ledgerId = String(allocation.commissionLedger);
      if (!availableById.has(ledgerId)) continue;

      const allocated = (allocatedByLedger.get(ledgerId) || 0n) + allocationAmount;
      allocatedByLedger.set(ledgerId, allocated);
      usedAvailableAllocations += allocationAmount;
    }
  }

  for (const [ledgerId, allocated] of allocatedByLedger) {
    const ledger = availableById.get(ledgerId);
    if (allocated > checkedKobo(ledger.commissionAmount, "commission")) {
      requiresReview = true;
    }
  }

  const remaining = availableCommission - usedAvailableAllocations;
  if (remaining < 0n) requiresReview = true;

  return {
    commissionBalance,
    availableBalance: remaining > 0n ? remaining : 0n,
    reservedBalance,
    totalWithdrawn,
    requiresReview,
    availableLedgers,
    withdrawals,
  };
};

const balanceResponse = (amounts) => ({
  commissionBalanceKobo: amounts.commissionBalance.toString(),
  availableBalanceKobo: amounts.availableBalance.toString(),
  reservedBalanceKobo: amounts.reservedBalance.toString(),
  totalWithdrawnKobo: amounts.totalWithdrawn.toString(),
  currency: "NGN",
  requiresReview: amounts.requiresReview,
});

export const getWithdrawalBalance = async (userId) => {
  await ensureEligibleAffiliate(userId);
  const amounts = await loadAccountAmounts(userId, null);
  return balanceResponse(amounts);
};

const lockCommissionEntries = async (userId, allocations, session) => {
  const ids = [...new Set(allocations.map((item) => String(item.commissionLedger)))];
  for (const id of ids) {
    const result = await CommissionLedger.updateOne(
      {
        _id: id,
        beneficiaryUser: userId,
        beneficiaryRole: { $in: AFFILIATE_ROLES },
        status: "available",
      },
      { $inc: { withdrawalLockVersion: 1 } },
      { session, timestamps: false }
    );
    if (result.modifiedCount !== 1) {
      conflict("One or more reserved commissions are no longer available.");
    }
  }
};

const allocateCommissions = (availableLedgers, withdrawals, requestedKobo) => {
  const usedByLedger = new Map();
  for (const withdrawal of withdrawals) {
    for (const allocation of withdrawal.allocations || []) {
      const ledgerId = String(allocation.commissionLedger);
      if (!usedByLedger.has(ledgerId)) usedByLedger.set(ledgerId, 0n);
      usedByLedger.set(
        ledgerId,
        usedByLedger.get(ledgerId) +
          checkedKobo(allocation.amountKobo, "withdrawal allocation")
      );
    }
  }

  let remaining = BigInt(requestedKobo);
  const allocations = [];
  for (const ledger of availableLedgers) {
    const amount = checkedKobo(ledger.commissionAmount, "commission");
    const alreadyUsed = usedByLedger.get(String(ledger._id)) || 0n;
    if (alreadyUsed > amount) {
      throw new WithdrawalServiceError(
        409,
        "Commission reservations are inconsistent and require administrative review."
      );
    }
    const available = amount - alreadyUsed;
    const reserved = available < remaining ? available : remaining;
    if (reserved > 0n) {
      allocations.push({
        commissionLedger: ledger._id,
        amountKobo: Number(reserved),
      });
      remaining -= reserved;
    }
    if (remaining === 0n) break;
  }
  if (remaining > 0n) {
    conflict("Available commission balance is insufficient.");
  }
  return allocations;
};

const sameRequest = (existing, amountKobo, bankBeneficiaryId) =>
  existing.amountKobo === amountKobo &&
  String(existing.bankBeneficiary) === String(bankBeneficiaryId);

export const createWithdrawal = async ({
  userId,
  amountKobo,
  idempotencyKey,
  bankBeneficiaryId,
}) => {
  ensureWithdrawalsEnabled();
  await ensureEligibleAffiliate(userId);
  if (!mongoose.isValidObjectId(bankBeneficiaryId)) {
    invalid("Invalid bank beneficiary ID.");
  }
  const beneficiary = await BankBeneficiary.findOne({
    _id: bankBeneficiaryId,
    user: userId,
  });
  if (!beneficiary) {
    throw new WithdrawalServiceError(404, "Bank beneficiary not found.");
  }

  const existing = await Withdrawal.findOne({ user: userId, idempotencyKey });
  if (existing) {
    if (!sameRequest(existing, amountKobo, bankBeneficiaryId)) {
      conflict("Idempotency key was already used for a different request.");
    }
    return { withdrawal: existing, duplicate: true };
  }

  try {
    const withdrawal = await withAccountTransaction(userId, async (session) => {
      const eligibleAffiliate = await ensureEligibleAffiliate(userId, session);
      const repeated = await Withdrawal.findOne({
        user: userId,
        idempotencyKey,
      }).session(session);
      if (repeated) {
        if (!sameRequest(repeated, amountKobo, bankBeneficiaryId)) {
          conflict("Idempotency key was already used for a different request.");
        }
        return repeated;
      }

      const amounts = await loadAccountAmounts(userId, session);
      if (amounts.requiresReview) {
        conflict("Commission reservations require administrative review.");
      }
      if (BigInt(amountKobo) > amounts.availableBalance) {
        conflict("Available commission balance is insufficient.");
      }
      const allocations = allocateCommissions(
        amounts.availableLedgers,
        amounts.withdrawals,
        amountKobo
      );
      await lockCommissionEntries(userId, allocations, session);

      const [created] = await Withdrawal.create(
        [
          {
            user: userId,
            affiliate: eligibleAffiliate._id,
            reference: makeReference(),
            idempotencyKey,
            amountKobo,
            currency: "NGN",
            status: "pending",
            bankBeneficiary: beneficiary._id,
            beneficiarySnapshot: {
              bankName: beneficiary.bankName,
              bankCode: beneficiary.bankCode,
              accountName: beneficiary.accountName,
              accountLastFour: beneficiary.accountLastFour,
            },
            allocations,
          },
        ],
        { session }
      );
      return created;
    });
    return { withdrawal, duplicate: false };
  } catch (error) {
    if (error?.code === 11000) {
      const repeated = await Withdrawal.findOne({ user: userId, idempotencyKey });
      if (repeated && sameRequest(repeated, amountKobo, bankBeneficiaryId)) {
        return { withdrawal: repeated, duplicate: true };
      }
      if (repeated) {
        conflict("Idempotency key was already used for a different request.");
      }
    }
    throw error;
  }
};

const assertWithdrawalFunded = async (userId, withdrawal, session) => {
  const allocations = withdrawal.allocations || [];
  const allocatedAmount = allocations.reduce(
    (sum, allocation) =>
      addKobo(sum, allocation.amountKobo, "withdrawal allocation"),
    0n
  );
  if (allocatedAmount !== checkedKobo(withdrawal.amountKobo, "withdrawal")) {
    conflict("Withdrawal reservation is incomplete; payout is blocked.");
  }

  const amounts = await loadAccountAmounts(userId, session);
  if (amounts.requiresReview) {
    conflict("Commission reservations require administrative review.");
  }

  const availableIds = new Set(
    amounts.availableLedgers.map((ledger) => String(ledger._id))
  );
  if (
    allocations.some(
      (allocation) => !availableIds.has(String(allocation.commissionLedger))
    )
  ) {
    conflict("Reserved commissions are no longer available; payout is blocked.");
  }

  await lockCommissionEntries(userId, allocations, session);
};

export const transitionWithdrawal = async ({
  withdrawalId,
  actorUserId,
  allowedUserId = null,
  fromStatuses,
  status,
  reviewNotes,
  rejectionReason,
  payoutReference,
  amountKobo,
  currency,
  paymentDate,
  evidenceReference,
  failedAt,
}) => {
  if (!mongoose.isValidObjectId(withdrawalId)) {
    invalid("Invalid withdrawal ID.");
  }
  const preliminary = await Withdrawal.findById(withdrawalId).select("user");
  if (!preliminary) {
    throw new WithdrawalServiceError(404, "Withdrawal not found.");
  }
  if (
    allowedUserId &&
    String(preliminary.user) !== String(allowedUserId)
  ) {
    throw new WithdrawalServiceError(404, "Withdrawal not found.");
  }

  try {
    return await withAccountTransaction(preliminary.user, async (session) => {
      const withdrawal = await Withdrawal.findOne({
        _id: withdrawalId,
        ...(allowedUserId ? { user: allowedUserId } : {}),
      }).session(session);
      if (!withdrawal) {
        throw new WithdrawalServiceError(404, "Withdrawal not found.");
      }
      if (!fromStatuses.includes(withdrawal.status)) {
        conflict(`Withdrawal cannot transition from ${withdrawal.status} to ${status}.`);
      }
      const previousStatus = withdrawal.status;
      if (status === "paid") {
        if (
          amountKobo !== withdrawal.amountKobo ||
          currency !== withdrawal.currency ||
          !payoutReference ||
          !paymentDate ||
          !evidenceReference
        ) {
          invalid("Confirmed payout details must match the reserved withdrawal.");
        }
      }
      if (["approved", "processing", "paid"].includes(status)) {
        await ensureEligibleAffiliate(preliminary.user, session);
        await assertWithdrawalFunded(preliminary.user, withdrawal, session);
      }

      const now = new Date();
      withdrawal.status = status;
      if (actorUserId) withdrawal.reviewer = actorUserId;
      if (reviewNotes !== undefined) withdrawal.reviewNotes = reviewNotes;
      if (rejectionReason !== undefined) {
        withdrawal.rejectionReason = rejectionReason;
      }
      if (status === "approved") withdrawal.approvedAt = now;
      if (status === "processing") withdrawal.processingAt = now;
      if (status === "paid") {
        withdrawal.paidAt = now;
        withdrawal.payoutReference = payoutReference;
        withdrawal.paymentDate = paymentDate;
        withdrawal.evidenceReference = evidenceReference;
        withdrawal.paidConfirmedBy = actorUserId;
      }
      if (status === "failed") {
        withdrawal.failedAt = now;
        withdrawal.rejectionReason = rejectionReason;
        if (payoutReference) withdrawal.payoutReference = payoutReference;
      }
      await withdrawal.save({ session });
      if (actorUserId && !allowedUserId) {
        await writeAdminAuditLogInTransaction({
          session,
          adminUserId: actorUserId,
          targetUserId: withdrawal.user,
          targetResourceType: "withdrawal",
          targetResourceId: withdrawal._id,
          action: "withdrawal.status_changed",
          previousValue: {
            status: previousStatus,
            amountKobo: withdrawal.amountKobo,
            currency: withdrawal.currency,
          },
          newValue: {
            status: withdrawal.status,
            amountKobo: withdrawal.amountKobo,
            currency: withdrawal.currency,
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
      return withdrawal;
    });
  } catch (error) {
    if (error?.code === 11000 && payoutReference) {
      conflict("Payout reference has already been recorded.");
    }
    throw error;
  }
};

const encryptionKey = () => {
  const value = process.env.BANK_DETAILS_ENCRYPTION_KEY?.trim();
  if (!value || !/^[a-fA-F0-9]{64}$/.test(value)) {
    throw new WithdrawalServiceError(
      503,
      "Bank beneficiary storage is unavailable because encryption is not configured."
    );
  }
  return Buffer.from(value, "hex");
};

export const upsertBankBeneficiary = async ({
  userId,
  bankName,
  bankCode,
  accountName,
  accountNumber,
}) => {
  await ensureEligibleAffiliate(userId);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(accountNumber, "utf8"),
    cipher.final(),
  ]);
  const beneficiary = await BankBeneficiary.findOneAndUpdate(
    { user: userId },
    {
      $set: {
        bankName,
        bankCode,
        accountName,
        accountNumberEncrypted: encrypted.toString("hex"),
        encryptionIV: iv.toString("hex"),
        encryptionAuthTag: cipher.getAuthTag().toString("hex"),
        encryptionVersion: 1,
        accountLastFour: accountNumber.slice(-4),
        paystackRecipientCode: null,
        verifiedAt: null,
      },
    },
    { upsert: true, returnDocument: "after", runValidators: true }
  );
  return beneficiary;
};

export const decryptBeneficiaryAccountNumber = (beneficiary) => {
  if (beneficiary.encryptionVersion !== 1) {
    throw new Error("Unsupported bank account encryption version.");
  }
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(beneficiary.encryptionIV, "hex")
  );
  decipher.setAuthTag(Buffer.from(beneficiary.encryptionAuthTag, "hex"));
  return Buffer.concat([
    decipher.update(Buffer.from(beneficiary.accountNumberEncrypted, "hex")),
    decipher.final(),
  ]).toString("utf8");
};

export const getBankBeneficiary = async (userId) => {
  await ensureEligibleAffiliate(userId);
  return BankBeneficiary.findOne({ user: userId });
};

export const serializeBeneficiary = (beneficiary) => {
  if (!beneficiary) return null;
  return {
    id: beneficiary._id,
    bankName: beneficiary.bankName,
    bankCode: beneficiary.bankCode,
    accountName: beneficiary.accountName,
    maskedAccountNumber: `******${beneficiary.accountLastFour}`,
    verified: Boolean(beneficiary.verifiedAt),
    createdAt: beneficiary.createdAt,
    updatedAt: beneficiary.updatedAt,
  };
};

export const serializeWithdrawal = (withdrawal) => ({
  id: withdrawal._id,
  user:
    withdrawal.user?.firstName && withdrawal.user?.lastName
      ? {
          id: withdrawal.user._id,
          firstName: withdrawal.user.firstName,
          lastName: withdrawal.user.lastName,
          email: withdrawal.user.email,
        }
      : withdrawal.user,
  affiliate:
    withdrawal.affiliate?.role
      ? {
          id: withdrawal.affiliate._id,
          role: withdrawal.affiliate.role,
          referralCode: withdrawal.affiliate.referralCode,
          status: withdrawal.affiliate.status,
        }
      : withdrawal.affiliate,
  reference: withdrawal.reference,
  amountKobo: withdrawal.amountKobo,
  currency: withdrawal.currency,
  status: withdrawal.status,
  beneficiary: withdrawal.beneficiarySnapshot,
  reviewer:
    withdrawal.reviewer?.firstName
      ? {
          id: withdrawal.reviewer._id,
          firstName: withdrawal.reviewer.firstName,
          lastName: withdrawal.reviewer.lastName,
        }
      : withdrawal.reviewer,
  reviewNotes: withdrawal.reviewNotes,
  rejectionReason: withdrawal.rejectionReason,
  payoutReference: withdrawal.payoutReference,
  approvedAt: withdrawal.approvedAt,
  processingAt: withdrawal.processingAt,
  paidAt: withdrawal.paidAt,
  failedAt: withdrawal.failedAt,
  createdAt: withdrawal.createdAt,
  updatedAt: withdrawal.updatedAt,
});

export const serializeAdminWithdrawal = (withdrawal) => ({
  ...serializeWithdrawal(withdrawal),
  paymentDate: withdrawal.paymentDate,
  evidenceReference: withdrawal.evidenceReference,
  paidConfirmedBy:
    withdrawal.paidConfirmedBy?.firstName
      ? {
          id: withdrawal.paidConfirmedBy._id,
          firstName: withdrawal.paidConfirmedBy.firstName,
          lastName: withdrawal.paidConfirmedBy.lastName,
        }
      : withdrawal.paidConfirmedBy,
});
