import mongoose from "mongoose";
import AttributedSale from "../models/attributedSale.model.js";
import CommissionLedger from "../models/commissionLedger.model.js";
import Purchase from "../models/purchase.model.js";
import RecoveryExposure from "../models/recoveryExposure.model.js";
import RefundConfirmation from "../models/refundConfirmation.model.js";
import RefundRecord from "../models/refundRecord.model.js";
import Transaction from "../models/transaction.model.js";
import Vendor from "../models/vendor.model.js";
import VendorEarning from "../models/vendorEarning.model.js";
import VendorSettlement from "../models/vendorSettlement.model.js";
import Withdrawal from "../models/withdrawal.model.js";
import {
  lockFinancialAccountsForUser,
  writeAdminAuditLogInTransaction,
} from "./admin-audit.service.js";
import { reverseAttributedSale } from "./attributed-sale.service.js";
import { recordVendorRefundReversal } from "./vendor-settlement.service.js";

export class RefundProcessingError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.name = "RefundProcessingError";
    this.statusCode = statusCode;
  }
}

const invalid = (message) => {
  throw new RefundProcessingError(400, message);
};

const conflict = (message) => {
  throw new RefundProcessingError(409, message);
};

const transactionUnsupported = (error) =>
  error?.code === 20 ||
  error?.code === 303 ||
  /transaction numbers are only allowed|does not support transactions|transactions are not supported/i.test(
    error?.message || ""
  );

const validReference = (value) =>
  typeof value === "string" &&
  value.length >= 3 &&
  value.length <= 200 &&
  /^[A-Za-z0-9][A-Za-z0-9._:-]{2,199}$/.test(value);

const sameRefund = (record, details) =>
  record.providerRefundReference === details.providerRefundReference &&
  record.providerReference === details.providerReference &&
  String(record.transaction) === String(details.transactionId) &&
  String(record.purchase) === String(details.purchaseId) &&
  record.amountKobo === details.amountKobo &&
  record.currency === details.currency;

const sameConfirmation = (record, details) =>
  String(record.purchase) === String(details.purchaseId) &&
  record.providerRefundReference === details.providerRefundReference &&
  record.amountKobo === details.amountKobo &&
  record.currency === details.currency &&
  record.evidenceReference === details.evidenceReference &&
  record.reason === details.reason;

const createRecoveryExposures = async ({
  session,
  purchase,
  refund,
  attributedSale,
  vendorUserId,
}) => {
  const ledgerRows = attributedSale
    ? await CommissionLedger.find({ attributedSale: attributedSale._id })
        .session(session)
    : [];
  const ledgerIds = ledgerRows.map((row) => row._id);
  const ledgerOwners = [...new Set(ledgerRows.map((row) => String(row.beneficiaryUser)))];
  const earningRows = await VendorEarning.find({
    purchase: purchase._id,
    kind: "sale_gross",
  }).session(session);
  const earningIds = earningRows.map((row) => row._id);
  const ownerIds = [...new Set([...ledgerOwners, String(vendorUserId)])];

  for (const userId of ownerIds.sort()) {
    await lockFinancialAccountsForUser(userId, session);
  }

  let createdCount = 0;
  if (ledgerIds.length) {
    const paidWithdrawals = await Withdrawal.find({
      status: "paid",
      "allocations.commissionLedger": { $in: ledgerIds },
    }).session(session);
    for (const withdrawal of paidWithdrawals) {
      for (const allocation of withdrawal.allocations) {
        const row = ledgerRows.find(
          (ledger) => String(ledger._id) === String(allocation.commissionLedger)
        );
        if (!row || !Number.isSafeInteger(allocation.amountKobo) || allocation.amountKobo <= 0) {
          continue;
        }
        const idempotencyKey =
          `refund:${refund._id}:withdrawal:${withdrawal._id}:` +
          String(allocation.commissionLedger);
        const exists = await RecoveryExposure.exists({ idempotencyKey }).session(session);
        if (exists) continue;
        await RecoveryExposure.create(
          [
            {
              idempotencyKey,
              purchase: purchase._id,
              refund: refund._id,
              attributedSale: attributedSale?._id || null,
              payoutType: "withdrawal",
              payout: withdrawal._id,
              beneficiaryUser: row.beneficiaryUser,
              exposureKobo: allocation.amountKobo,
              currency: "NGN",
              status: "pending_review",
            },
          ],
          { session }
        );
        createdCount += 1;
      }
    }
  }

  if (earningIds.length) {
    const paidSettlements = await VendorSettlement.find({
      status: "paid",
      "allocations.vendorEarning": { $in: earningIds },
    }).session(session);
    for (const settlement of paidSettlements) {
      for (const allocation of settlement.allocations) {
        const earning = earningRows.find(
          (row) => String(row._id) === String(allocation.vendorEarning)
        );
        if (
          !earning ||
          !Number.isSafeInteger(allocation.amountKobo) ||
          allocation.amountKobo <= 0
        ) {
          continue;
        }
        const idempotencyKey =
          `refund:${refund._id}:vendor-settlement:${settlement._id}:` +
          String(allocation.vendorEarning);
        const exists = await RecoveryExposure.exists({ idempotencyKey }).session(session);
        if (exists) continue;
        await RecoveryExposure.create(
          [
            {
              idempotencyKey,
              purchase: purchase._id,
              refund: refund._id,
              attributedSale: attributedSale?._id || null,
              payoutType: "vendor_settlement",
              payout: settlement._id,
              beneficiaryUser: vendorUserId,
              vendor: purchase.vendor,
              exposureKobo: allocation.amountKobo,
              currency: "NGN",
              status: "pending_review",
            },
          ],
          { session }
        );
        createdCount += 1;
      }
    }
  }
  return createdCount;
};

const applyRefund = async (details) => {
  if (
    details.source === "paystack_webhook" &&
    (typeof details.providerReference !== "string" ||
      !details.providerReference.trim() ||
      details.providerReference.length > 255)
  ) {
    invalid("A valid Paystack transaction reference is required.");
  }
  if (
    details.source === "admin_confirmation" &&
    !mongoose.isValidObjectId(details.purchaseId)
  ) {
    invalid("A valid purchase ID is required.");
  }
  if (!validReference(details.providerRefundReference)) {
    invalid("A valid provider refund reference is required.");
  }
  if (
    !Number.isSafeInteger(details.amountKobo) ||
    details.amountKobo <= 0 ||
    details.currency !== "NGN" ||
    !(details.processedAt instanceof Date) ||
    Number.isNaN(details.processedAt.getTime()) ||
    details.processedAt > new Date()
  ) {
    invalid("Refund amount, currency, and processing date are invalid.");
  }
  if (details.source === "admin_confirmation") {
    if (
      !mongoose.isValidObjectId(details.adminUserId) ||
      !validReference(details.evidenceReference) ||
      typeof details.reason !== "string" ||
      !details.reason.trim() ||
      details.reason.length > 1000
    ) {
      invalid("Refund confirmation evidence and reason are required.");
    }
  }

  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      let transactionQuery = details.providerReference
        ? Transaction.find({
            providerReference: details.providerReference,
            provider: "paystack",
          })
        : Transaction.find({
            purchase: details.purchaseId,
            provider: "paystack",
            status: { $in: ["success", "refunded"] },
          }).sort({ verifiedAt: -1, createdAt: -1 });
      transactionQuery = transactionQuery
        .select("+processedRefundIds")
        .session(session);
      const transactionMatches = await transactionQuery.limit(2);
      if (!details.providerReference && transactionMatches.length > 1) {
        conflict("Purchase has multiple successful transactions; refund requires reconciliation.");
      }
      const transaction = transactionMatches[0];
      if (!transaction) {
        throw new RefundProcessingError(404, "Transaction not found.");
      }
      const purchase = await Purchase.findById(transaction.purchase).session(session);
      if (!purchase) {
        throw new RefundProcessingError(404, "Purchase not found.");
      }
      if (
        transaction.currency !== details.currency ||
        purchase.currency !== details.currency ||
        !Number.isSafeInteger(transaction.amount) ||
        transaction.amount <= 0
      ) {
        conflict("Refund currency or transaction amount does not match.");
      }

      const providerReference = transaction.providerReference;
      const refundId =
        `${providerReference}:${details.providerRefundReference}`;
      const existingRefund = await RefundRecord.findOne({
        providerRefundReference: details.providerRefundReference,
      }).session(session);
      if (existingRefund && !sameRefund(existingRefund, {
        ...details,
        providerReference,
        transactionId: transaction._id,
        purchaseId: purchase._id,
      })) {
        conflict("Provider refund reference is already used for different refund details.");
      }

      if (
        details.source === "paystack_webhook" &&
        existingRefund &&
        transaction.processedRefundIds.includes(
          `${providerReference}:${details.providerRefundReference}`
        )
      ) {
        result = {
          refund: existingRefund,
          duplicate: true,
          refundStatus: transaction.refundStatus,
        };
        return;
      }

      let confirmation = null;
      if (details.source === "admin_confirmation") {
        confirmation = await RefundConfirmation.findOne({
          providerRefundReference: details.providerRefundReference,
        }).session(session);
        if (confirmation) {
          if (!sameConfirmation(confirmation, { ...details, purchaseId: purchase._id })) {
            conflict("This refund reference already has a different admin confirmation.");
          }
          if (!existingRefund) {
            conflict("The confirmed refund record is missing and requires reconciliation.");
          }
          result = {
            refund: existingRefund,
            duplicate: true,
            refundStatus: transaction.refundStatus,
          };
          return;
        }
      }

      const alreadyApplied = transaction.processedRefundIds.includes(refundId);
      if (!existingRefund && alreadyApplied && transaction.refundedAmount < details.amountKobo) {
        conflict("Refund processing state is inconsistent and requires reconciliation.");
      }
      if (existingRefund && !alreadyApplied) {
        conflict("Refund record exists without its transaction idempotency marker.");
      }

      if (!alreadyApplied) {
        const updated = await Transaction.updateOne(
          {
            _id: transaction._id,
            provider: "paystack",
            status: { $in: ["success", "refunded"] },
            processedRefundIds: { $ne: refundId },
            $expr: {
              $lte: [
                { $add: [{ $ifNull: ["$refundedAmount", 0] }, details.amountKobo] },
                "$amount",
              ],
            },
          },
          {
            $inc: { refundedAmount: details.amountKobo },
            $addToSet: { processedRefundIds: refundId },
            $set: { failureReason: "Paystack refund processed." },
          },
          { session }
        );
        if (updated.modifiedCount !== 1) {
          conflict("Refund exceeds the remaining transaction amount or state changed.");
        }
      }

      const refreshedTransaction = await Transaction.findById(transaction._id)
        .select("+processedRefundIds")
        .session(session);
      const cumulativeRefund = Number(refreshedTransaction.refundedAmount || 0);
      const refundStatus =
        cumulativeRefund >= refreshedTransaction.amount ? "full" : "partial";
      const confirmedAt = details.adminUserId ? new Date() : null;
      const refundRecord =
        existingRefund ||
        (
          await RefundRecord.create(
            [
              {
                providerRefundReference: details.providerRefundReference,
                providerReference,
                transaction: transaction._id,
                purchase: purchase._id,
                amountKobo: details.amountKobo,
                currency: details.currency,
                processedAt: details.processedAt,
                source: details.source,
                confirmedBy: details.adminUserId || null,
                confirmedAt,
                evidenceReference: details.evidenceReference || null,
              },
            ],
            { session }
          )
        )[0];

      const updatedTransaction = await Transaction.updateOne(
        { _id: transaction._id },
        {
          $set: {
            status: refundStatus === "full" ? "refunded" : "success",
            refundStatus,
          },
        },
        { session }
      );
      if (updatedTransaction.matchedCount !== 1) {
        conflict("Transaction refund status changed concurrently.");
      }
      const purchaseUpdate = await Purchase.updateOne(
        { _id: purchase._id },
        {
          $set: {
            status: refundStatus === "full" ? "refunded" : purchase.status,
            refundedAt: refundStatus === "full" ? details.processedAt : null,
            refundedAmount: cumulativeRefund,
            refundStatus,
          },
        },
        { session }
      );
      if (purchaseUpdate.matchedCount !== 1) {
        conflict("Purchase refund status changed concurrently.");
      }

      if (details.source === "admin_confirmation") {
        const [createdConfirmation] = await RefundConfirmation.create(
          [
            {
              providerRefundReference: details.providerRefundReference,
              refund: refundRecord._id,
              transaction: transaction._id,
              purchase: purchase._id,
              amountKobo: details.amountKobo,
              currency: details.currency,
              processedAt: details.processedAt,
              confirmedBy: details.adminUserId,
              confirmedAt,
              evidenceReference: details.evidenceReference,
              reason: details.reason.trim(),
            },
          ],
          { session }
        );
        confirmation = createdConfirmation;
      }

      let recoveryExposureCount = 0;
      if (refundStatus === "full") {
        const vendor = await Vendor.findById(purchase.vendor).session(session);
        if (!vendor) {
          throw new Error("Refunded purchase references an unknown vendor.");
        }
        const sale = await AttributedSale.findOne({ purchase: purchase._id }).session(session);
        recoveryExposureCount = await createRecoveryExposures({
          session,
          purchase,
          refund: refundRecord,
          attributedSale: sale,
          vendorUserId: vendor.user,
        });
        await reverseAttributedSale(purchase._id, "refunded", session);
        await recordVendorRefundReversal({ purchaseId: purchase._id, session });
      }

      if (details.source === "admin_confirmation") {
        await writeAdminAuditLogInTransaction({
          session,
          adminUserId: details.adminUserId,
          targetUserId: purchase.customer,
          targetVendorId: purchase.vendor,
          targetResourceType: "refund",
          targetResourceId: refundRecord._id,
          action: "purchase.refund_confirmed",
          previousValue: {
            transactionStatus: transaction.status,
            refundStatus: transaction.refundStatus,
            refundedAmount: transaction.refundedAmount,
          },
          newValue: {
            purchaseId: purchase._id,
            providerRefundReference: details.providerRefundReference,
            amountKobo: details.amountKobo,
            cumulativeRefundKobo: cumulativeRefund,
            currency: details.currency,
            processedAt: details.processedAt,
            evidenceReference: details.evidenceReference,
            confirmedBy: details.adminUserId,
            confirmedAt: confirmation.confirmedAt,
            recoveryExposureCount,
          },
          reason: details.reason,
        });
      }
      result = {
        refund: refundRecord,
        duplicate:
          details.source === "paystack_webhook" &&
          Boolean(existingRefund && alreadyApplied),
        refundStatus,
      };
    });
    return result;
  } catch (error) {
    if (transactionUnsupported(error)) {
      throw new RefundProcessingError(
        503,
        "Refund processing requires MongoDB transaction support; no changes were applied."
      );
    }
    throw error;
  } finally {
    await session.endSession();
  }
};

export const processPaystackRefund = ({
  providerReference,
  providerRefundReference,
  amountKobo,
  currency,
  processedAt,
}) =>
  applyRefund({
    providerReference,
    providerRefundReference,
    amountKobo,
    currency,
    processedAt,
    source: "paystack_webhook",
  });

export const confirmManualRefund = ({
  purchaseId,
  providerRefundReference,
  amountKobo,
  currency,
  processedAt,
  evidenceReference,
  adminUserId,
  reason,
}) =>
  applyRefund({
    purchaseId,
    providerRefundReference,
    amountKobo,
    currency,
    processedAt,
    evidenceReference,
    adminUserId,
    reason,
    source: "admin_confirmation",
  });
