import mongoose from "mongoose";
import AdminAuditLog from "../models/adminAuditLog.model.js";
import WithdrawalAccount from "../models/withdrawalAccount.model.js";
import Vendor from "../models/vendor.model.js";
import VendorSettlementAccount from "../models/vendorSettlementAccount.model.js";

export class AdminAuditError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.name = "AdminAuditError";
    this.statusCode = statusCode;
  }
}

export const lockFinancialAccountsForUser = async (userId, session) => {
  await WithdrawalAccount.findOneAndUpdate(
    { user: userId },
    { $inc: { lockVersion: 1 }, $setOnInsert: { user: userId } },
    { upsert: true, returnDocument: "after", session, runValidators: true }
  );
  const vendor = await Vendor.findOne({ user: userId }).select("_id").session(session);
  if (vendor) {
    await VendorSettlementAccount.findOneAndUpdate(
      { vendor: vendor._id },
      { $inc: { lockVersion: 1 }, $setOnInsert: { vendor: vendor._id } },
      { upsert: true, returnDocument: "after", session, runValidators: true }
    );
  }
};

const transactionUnsupported = (error) =>
  error?.code === 20 ||
  error?.code === 303 ||
  /transaction numbers are only allowed|does not support transactions|transactions are not supported/i.test(
    error?.message || ""
  );

export const safeAuditReason = (reason) => {
  const value = String(reason || "").trim();
  if (
    /\b(password|token|secret|account\s*(?:number|no\.?)|bank\s*(?:account|details))\b/i.test(value) ||
    /\d(?:[\s-]?\d){9,17}/.test(value) ||
    /\beyJ[A-Za-z0-9_-]{10,}\./.test(value)
  ) {
    throw new AdminAuditError(
      400,
      "Audit reasons must not contain credentials, bank details, or long account numbers."
    );
  }
  return value;
};

export const writeAdminAuditLogInTransaction = async ({
  session,
  adminUserId = null,
  actorUserId = null,
  targetUserId = null,
  targetAffiliateId = null,
  targetVendorId = null,
  targetResourceType = null,
  targetResourceId = null,
  action,
  previousValue,
  newValue,
  reason = "",
}) => {
  const [entry] = await AdminAuditLog.create(
    [
      {
        adminUser: adminUserId,
        actorUser: actorUserId,
        targetUser: targetUserId,
        targetAffiliate: targetAffiliateId,
        targetVendor: targetVendorId,
        targetResourceType,
        targetResourceId,
        action,
        previousValue,
        newValue,
        reason: safeAuditReason(reason),
      },
    ],
    { session }
  );
  return entry;
};

export const withAuditedTransaction = async ({
  adminUserId = null,
  actorUserId = null,
  action,
  reason = "",
  mutate,
}) => {
  const auditReason = safeAuditReason(reason);
  const session = await mongoose.startSession();
  try {
    let response;
    await session.withTransaction(async () => {
      const change = await mutate(session);
      if (!change) {
        throw new Error("Audited admin action did not provide an audit record.");
      }
      await writeAdminAuditLogInTransaction({
        session,
        adminUserId,
        actorUserId: change.actorUser || actorUserId,
        targetUserId: change.targetUser || null,
        targetAffiliateId: change.targetAffiliate || null,
        targetVendorId: change.targetVendor || null,
        targetResourceType: change.targetResourceType || null,
        targetResourceId: change.targetResourceId || null,
        action,
        previousValue: change.previousValue,
        newValue: change.newValue,
        reason: auditReason,
      });
      response = change.response;
    });
    return response;
  } catch (error) {
    if (transactionUnsupported(error)) {
      throw new AdminAuditError(
        503,
        "Audited changes require MongoDB transaction support; no changes were applied."
      );
    }
    throw error;
  } finally {
    await session.endSession();
  }
};

export const withAdminAuditTransaction = (options) =>
  withAuditedTransaction(options);

export const withSecurityAuditTransaction = (options) =>
  withAuditedTransaction(options);
