import mongoose from "mongoose";
import Withdrawal from "../models/withdrawal.model.js";
import {
  createWithdrawalSchema,
  setBankBeneficiarySchema,
  withdrawalFailureSchema,
  withdrawalPayoutSchema,
  withdrawalRejectionSchema,
  withdrawalReviewSchema,
} from "../validators/withdrawal.validator.js";
import {
  createWithdrawal,
  getBankBeneficiary,
  getWithdrawalBalance,
  serializeBeneficiary,
  serializeAdminWithdrawal,
  serializeWithdrawal,
  transitionWithdrawal,
  upsertBankBeneficiary,
  WithdrawalServiceError,
} from "../services/withdrawal.service.js";
import { decimalIntegerToBigInt } from "../utils/financial-amount.js";

const parsePagination = (query) => {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 20));
  return { page, limit, skip: (page - 1) * limit };
};

const dateFilter = (query) => {
  const createdAt = {};
  if (query.from) {
    const from = new Date(query.from);
    if (!Number.isNaN(from.getTime())) createdAt.$gte = from;
  }
  if (query.to) {
    const to = new Date(query.to);
    if (!Number.isNaN(to.getTime())) createdAt.$lte = to;
  }
  return Object.keys(createdAt).length ? { createdAt } : {};
};

const validationError = (res, message, error) =>
  res.status(400).json({
    success: false,
    message,
    errors: error.issues.map((issue) => ({
      field: issue.path.join("."),
      message: issue.message,
    })),
  });

const handleError = (res, next, error) => {
  if (error instanceof WithdrawalServiceError) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message,
    });
  }
  return next(error);
};

const populateAdminWithdrawal = (query) =>
  query
    .populate("user", "firstName lastName email")
    .populate("affiliate", "role referralCode status")
    .populate("reviewer", "firstName lastName")
    .populate("paidConfirmedBy", "firstName lastName");

export const getMyWithdrawalBalance = async (req, res, next) => {
  try {
    const balance = await getWithdrawalBalance(req.user._id);
    return res.status(200).json({ success: true, data: { balance } });
  } catch (error) {
    return handleError(res, next, error);
  }
};

export const getMyBankBeneficiary = async (req, res, next) => {
  try {
    const beneficiary = await getBankBeneficiary(req.user._id);
    return res.status(200).json({
      success: true,
      data: { beneficiary: serializeBeneficiary(beneficiary) },
    });
  } catch (error) {
    return handleError(res, next, error);
  }
};

export const setMyBankBeneficiary = async (req, res, next) => {
  const parsed = setBankBeneficiarySchema.safeParse(req.body);
  if (!parsed.success) {
    return validationError(res, "Invalid bank beneficiary details.", parsed.error);
  }
  try {
    const beneficiary = await upsertBankBeneficiary({
      userId: req.user._id,
      ...parsed.data,
    });
    return res.status(200).json({
      success: true,
      data: { beneficiary: serializeBeneficiary(beneficiary) },
    });
  } catch (error) {
    return handleError(res, next, error);
  }
};

export const requestWithdrawal = async (req, res, next) => {
  const parsed = createWithdrawalSchema.safeParse(req.body);
  if (!parsed.success) {
    return validationError(res, "Invalid withdrawal request.", parsed.error);
  }
  try {
    const result = await createWithdrawal({
      userId: req.user._id,
      ...parsed.data,
    });
    return res
      .status(result.duplicate ? 200 : 201)
      .json({
        success: true,
        data: { withdrawal: serializeWithdrawal(result.withdrawal) },
      });
  } catch (error) {
    return handleError(res, next, error);
  }
};

export const getMyWithdrawals = async (req, res, next) => {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const filter = { user: req.user._id };
    if (
      [
        "pending",
        "approved",
        "processing",
        "paid",
        "rejected",
        "failed",
        "cancelled",
      ].includes(req.query.status)
    ) {
      filter.status = req.query.status;
    }
    Object.assign(filter, dateFilter(req.query));
    const [withdrawals, total] = await Promise.all([
      Withdrawal.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
      Withdrawal.countDocuments(filter),
    ]);
    return res.status(200).json({
      success: true,
      data: {
        withdrawals: withdrawals.map(serializeWithdrawal),
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      },
    });
  } catch (error) {
    return next(error);
  }
};

export const getMyWithdrawalById = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid withdrawal ID." });
    }
    const withdrawal = await Withdrawal.findOne({
      _id: req.params.id,
      user: req.user._id,
    });
    if (!withdrawal) {
      return res.status(404).json({ success: false, message: "Withdrawal not found." });
    }
    return res.status(200).json({
      success: true,
      data: { withdrawal: serializeWithdrawal(withdrawal) },
    });
  } catch (error) {
    return next(error);
  }
};

export const cancelMyWithdrawal = async (req, res, next) => {
  try {
    const withdrawal = await transitionWithdrawal({
      withdrawalId: req.params.id,
      allowedUserId: req.user._id,
      fromStatuses: ["pending", "approved"],
      status: "cancelled",
    });
    return res.status(200).json({
      success: true,
      data: { withdrawal: serializeAdminWithdrawal(withdrawal) },
    });
  } catch (error) {
    return handleError(res, next, error);
  }
};

export const getAdminWithdrawals = async (req, res, next) => {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const filter = {};
    if (
      [
        "pending",
        "approved",
        "processing",
        "paid",
        "rejected",
        "failed",
        "cancelled",
      ].includes(req.query.status)
    ) {
      filter.status = req.query.status;
    }
    if (req.query.affiliateId) {
      if (!mongoose.isValidObjectId(req.query.affiliateId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid affiliate ID.",
        });
      }
      filter.affiliate = req.query.affiliateId;
    }
    Object.assign(filter, dateFilter(req.query));
    const [withdrawals, total] = await Promise.all([
      populateAdminWithdrawal(
        Withdrawal.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit)
      ),
      Withdrawal.countDocuments(filter),
    ]);
    return res.status(200).json({
      success: true,
      data: {
        withdrawals: withdrawals.map(serializeAdminWithdrawal),
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      },
    });
  } catch (error) {
    return next(error);
  }
};

export const getAdminWithdrawalById = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid withdrawal ID." });
    }
    const withdrawal = await populateAdminWithdrawal(
      Withdrawal.findById(req.params.id)
    );
    if (!withdrawal) {
      return res.status(404).json({ success: false, message: "Withdrawal not found." });
    }
    return res.status(200).json({
      success: true,
      data: { withdrawal: serializeAdminWithdrawal(withdrawal) },
    });
  } catch (error) {
    return next(error);
  }
};

export const approveWithdrawal = async (req, res, next) => {
  const parsed = withdrawalReviewSchema.safeParse(req.body);
  if (!parsed.success) {
    return validationError(res, "Invalid approval details.", parsed.error);
  }
  return transitionAdminWithdrawal(req, res, next, {
    fromStatuses: ["pending"],
    status: "approved",
    reviewNotes: parsed.data.reviewNotes,
  });
};

export const rejectWithdrawal = async (req, res, next) => {
  const parsed = withdrawalRejectionSchema.safeParse(req.body);
  if (!parsed.success) {
    return validationError(res, "A rejection reason is required.", parsed.error);
  }
  return transitionAdminWithdrawal(req, res, next, {
    fromStatuses: ["pending", "approved"],
    status: "rejected",
    rejectionReason: parsed.data.reason,
  });
};

export const processWithdrawal = async (req, res, next) => {
  const parsed = withdrawalReviewSchema.safeParse(req.body);
  if (!parsed.success) {
    return validationError(res, "Invalid processing details.", parsed.error);
  }
  return transitionAdminWithdrawal(req, res, next, {
    fromStatuses: ["approved"],
    status: "processing",
    reviewNotes: parsed.data.reviewNotes,
  });
};

export const recordWithdrawalPayout = async (req, res, next) => {
  const parsed = withdrawalPayoutSchema.safeParse(req.body);
  if (!parsed.success) {
    return validationError(
      res,
      "Verified payout reference, amount, currency, payment date, evidence, and reason are required.",
      parsed.error
    );
  }
  return transitionAdminWithdrawal(req, res, next, {
    fromStatuses: ["processing"],
    status: "paid",
    payoutReference: parsed.data.payoutReference,
    amountKobo: parsed.data.amountKobo,
    currency: parsed.data.currency,
    paymentDate: new Date(parsed.data.paymentDate),
    evidenceReference: parsed.data.evidenceReference,
    reviewNotes: parsed.data.reason,
  });
};

export const recordWithdrawalFailure = async (req, res, next) => {
  const parsed = withdrawalFailureSchema.safeParse(req.body);
  if (!parsed.success) {
    return validationError(res, "A payout failure reason is required.", parsed.error);
  }
  return transitionAdminWithdrawal(req, res, next, {
    fromStatuses: ["processing"],
    status: "failed",
    rejectionReason: parsed.data.reason,
    payoutReference: parsed.data.payoutReference,
  });
};

const transitionAdminWithdrawal = async (req, res, next, transition) => {
  try {
    const withdrawal = await transitionWithdrawal({
      ...transition,
      withdrawalId: req.params.id,
      actorUserId: req.user._id,
    });
    return res.status(200).json({
      success: true,
      data: { withdrawal: serializeAdminWithdrawal(withdrawal) },
    });
  } catch (error) {
    return handleError(res, next, error);
  }
};

export const getAdminPayoutHistory = async (req, res, next) => {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const filter = { status: { $in: ["paid", "failed"] } };
    Object.assign(filter, dateFilter(req.query));
    const [withdrawals, total] = await Promise.all([
      populateAdminWithdrawal(
        Withdrawal.find(filter).sort({ updatedAt: -1 }).skip(skip).limit(limit)
      ),
      Withdrawal.countDocuments(filter),
    ]);
    return res.status(200).json({
      success: true,
      data: {
        payouts: withdrawals.map(serializeWithdrawal),
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      },
    });
  } catch (error) {
    return next(error);
  }
};

export const getAdminWithdrawalSummary = async (req, res, next) => {
  try {
    const filter = {
      affiliate: { $exists: true },
      ...dateFilter(req.query),
    };
    const summary = {
      pending: "0",
      approved: "0",
      processing: "0",
      paid: "0",
      rejected: "0",
      failed: "0",
      cancelled: "0",
      totalReservedKobo: "0",
      totalWithdrawnKobo: "0",
    };
    const totals = Object.fromEntries(
      Object.keys(summary).map((key) => [key, 0n])
    );
    const rows = await Withdrawal.aggregate([
      { $match: filter },
      {
        $group: {
          _id: "$status",
          amount: { $sum: { $toDecimal: "$amountKobo" } },
        },
      },
    ]);
    for (const row of rows) {
      if (Object.prototype.hasOwnProperty.call(totals, row._id)) {
        totals[row._id] += decimalIntegerToBigInt(
          row.amount,
          "withdrawal"
        );
      }
    }
    for (const status of Object.keys(summary)) {
      if (status in totals) summary[status] = totals[status].toString();
    }
    summary.totalReservedKobo = (
      totals.pending +
      totals.approved +
      totals.processing
    ).toString();
    summary.totalWithdrawnKobo = totals.paid.toString();
    return res.status(200).json({ success: true, data: { summary } });
  } catch (error) {
    return next(error);
  }
};

