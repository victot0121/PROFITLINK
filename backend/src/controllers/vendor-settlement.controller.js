import mongoose from "mongoose";
import Vendor from "../models/vendor.model.js";
import VendorEarning from "../models/vendorEarning.model.js";
import VendorSettlement from "../models/vendorSettlement.model.js";
import {
  createVendorSettlementSchema,
  vendorSettlementFailureSchema,
  vendorSettlementPayoutSchema,
  vendorSettlementRejectionSchema,
  vendorSettlementReviewSchema,
} from "../validators/vendor-settlement.validator.js";
import {
  createVendorSettlement,
  getVendorEarningsSummary,
  reconcileVendorEarnings,
  serializeAdminVendorSettlement,
  serializeVendorSettlement,
  transitionVendorSettlement,
  VendorSettlementError,
} from "../services/vendor-settlement.service.js";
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
  if (error instanceof VendorSettlementError) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message,
    });
  }
  return next(error);
};

const adminPopulation = (query) =>
  query
    .populate("vendor", "businessName status user")
    .populate("reviewer", "firstName lastName")
    .populate("paidConfirmedBy", "firstName lastName");

const listStatuses = [
  "pending",
  "approved",
  "processing",
  "paid",
  "rejected",
  "failed",
  "cancelled",
];

export const getMyVendorEarnings = async (req, res, next) => {
  try {
    const summary = await getVendorEarningsSummary(req.vendor._id);
    const sales = await VendorEarning.find({
      vendor: req.vendor._id,
      kind: { $in: ["sale_gross", "refund_reversal"] },
    })
      .populate("purchase", "status amount currency refundStatus")
      .populate("transaction", "status amount currency refundStatus providerReference")
      .sort({ createdAt: -1 })
      .limit(100)
      .select("-__v -idempotencyKey");
    return res.status(200).json({
      success: true,
      data: {
        summary,
        earnings: sales,
      },
    });
  } catch (error) {
    return handleError(res, next, error);
  }
};

export const createMyVendorSettlement = async (req, res, next) => {
  const parsed = createVendorSettlementSchema.safeParse(req.body);
  if (!parsed.success) {
    return validationError(res, "Invalid vendor settlement request.", parsed.error);
  }
  try {
    const result = await createVendorSettlement({
      vendorId: req.vendor._id,
      ...parsed.data,
    });
    return res.status(result.duplicate ? 200 : 201).json({
      success: true,
      data: { settlement: serializeVendorSettlement(result.settlement) },
    });
  } catch (error) {
    return handleError(res, next, error);
  }
};

export const getMyVendorSettlements = async (req, res, next) => {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const filter = { vendor: req.vendor._id };
    if (listStatuses.includes(req.query.status)) filter.status = req.query.status;
    Object.assign(filter, dateFilter(req.query));
    const [settlements, total] = await Promise.all([
      VendorSettlement.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
      VendorSettlement.countDocuments(filter),
    ]);
    return res.status(200).json({
      success: true,
      data: {
        settlements: settlements.map(serializeVendorSettlement),
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      },
    });
  } catch (error) {
    return next(error);
  }
};

export const getMyVendorSettlementById = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid vendor settlement ID.",
      });
    }
    const settlement = await VendorSettlement.findOne({
      _id: req.params.id,
      vendor: req.vendor._id,
    });
    if (!settlement) {
      return res.status(404).json({
        success: false,
        message: "Vendor settlement not found.",
      });
    }
    return res.status(200).json({
      success: true,
      data: { settlement: serializeVendorSettlement(settlement) },
    });
  } catch (error) {
    return next(error);
  }
};

export const cancelMyVendorSettlement = async (req, res, next) => {
  try {
    const settlement = await transitionVendorSettlement({
      settlementId: req.params.id,
      vendorId: req.vendor._id,
      fromStatuses: ["pending", "approved"],
      status: "cancelled",
    });
    return res.status(200).json({
      success: true,
      data: { settlement: serializeVendorSettlement(settlement) },
    });
  } catch (error) {
    return handleError(res, next, error);
  }
};

export const getAdminVendorSettlements = async (req, res, next) => {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const filter = {};
    if (listStatuses.includes(req.query.status)) filter.status = req.query.status;
    if (req.query.vendorId) {
      if (!mongoose.isValidObjectId(req.query.vendorId)) {
        return res.status(400).json({ success: false, message: "Invalid vendor ID." });
      }
      filter.vendor = req.query.vendorId;
    }
    Object.assign(filter, dateFilter(req.query));
    const [settlements, total] = await Promise.all([
      adminPopulation(
        VendorSettlement.find(filter)
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limit)
      ),
      VendorSettlement.countDocuments(filter),
    ]);
    return res.status(200).json({
      success: true,
      data: {
        settlements: settlements.map(serializeAdminVendorSettlement),
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      },
    });
  } catch (error) {
    return next(error);
  }
};

export const getAdminVendorSettlementById = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid vendor settlement ID.",
      });
    }
    const settlement = await adminPopulation(
      VendorSettlement.findById(req.params.id)
    );
    if (!settlement) {
      return res.status(404).json({
        success: false,
        message: "Vendor settlement not found.",
      });
    }
    return res.status(200).json({
      success: true,
      data: { settlement: serializeAdminVendorSettlement(settlement) },
    });
  } catch (error) {
    return next(error);
  }
};

export const reviewVendorSettlement = async (req, res, next) => {
  const parsed = vendorSettlementReviewSchema.safeParse(req.body);
  if (!parsed.success) {
    return validationError(res, "Invalid approval details.", parsed.error);
  }
  return performAdminTransition(req, res, next, {
    fromStatuses: ["pending"],
    status: "approved",
    reviewNotes: parsed.data.reviewNotes,
  });
};

export const rejectVendorSettlement = async (req, res, next) => {
  const parsed = vendorSettlementRejectionSchema.safeParse(req.body);
  if (!parsed.success) {
    return validationError(res, "A rejection reason is required.", parsed.error);
  }
  return performAdminTransition(req, res, next, {
    fromStatuses: ["pending", "approved"],
    status: "rejected",
    rejectionReason: parsed.data.reason,
  });
};

export const processVendorSettlement = async (req, res, next) => {
  const parsed = vendorSettlementReviewSchema.safeParse(req.body);
  if (!parsed.success) {
    return validationError(res, "Invalid processing details.", parsed.error);
  }
  return performAdminTransition(req, res, next, {
    fromStatuses: ["approved"],
    status: "processing",
    reviewNotes: parsed.data.reviewNotes,
  });
};

export const recordVendorSettlementPaid = async (req, res, next) => {
  const parsed = vendorSettlementPayoutSchema.safeParse(req.body);
  if (!parsed.success) {
    return validationError(
      res,
      "Verified payout reference, amount, currency, payment date, evidence, and reason are required.",
      parsed.error
    );
  }
  return performAdminTransition(req, res, next, {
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

export const recordVendorSettlementFailure = async (req, res, next) => {
  const parsed = vendorSettlementFailureSchema.safeParse(req.body);
  if (!parsed.success) {
    return validationError(res, "A payout failure reason is required.", parsed.error);
  }
  return performAdminTransition(req, res, next, {
    fromStatuses: ["processing"],
    status: "failed",
    rejectionReason: parsed.data.reason,
    payoutReference: parsed.data.payoutReference,
  });
};

const performAdminTransition = async (req, res, next, transition) => {
  try {
    const settlement = await transitionVendorSettlement({
      ...transition,
      settlementId: req.params.id,
      actorUserId: req.user._id,
    });
    return res.status(200).json({
      success: true,
      data: { settlement: serializeAdminVendorSettlement(settlement) },
    });
  } catch (error) {
    return handleError(res, next, error);
  }
};

export const getAdminVendorSettlementPayouts = async (req, res, next) => {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const filter = { status: { $in: ["paid", "failed"] } };
    if (req.query.status === "paid") filter.status = "paid";
    if (req.query.status === "failed") filter.status = "failed";
    Object.assign(filter, dateFilter(req.query));
    const [settlements, total] = await Promise.all([
      adminPopulation(
        VendorSettlement.find(filter)
          .sort({ updatedAt: -1 })
          .skip(skip)
          .limit(limit)
      ),
      VendorSettlement.countDocuments(filter),
    ]);
    return res.status(200).json({
      success: true,
      data: {
        payouts: settlements.map(serializeAdminVendorSettlement),
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      },
    });
  } catch (error) {
    return next(error);
  }
};

export const getAdminVendorEarnings = async (req, res, next) => {
  try {
    if (!req.query.vendorId || !mongoose.isValidObjectId(req.query.vendorId)) {
      return res.status(400).json({
        success: false,
        message: "A valid vendor ID is required.",
      });
    }
    const { page, limit, skip } = parsePagination(req.query);
    const filter = { vendor: req.query.vendorId };
    if (["sale_gross", "refund_reversal"].includes(req.query.kind)) {
      filter.kind = req.query.kind;
    }
    Object.assign(filter, dateFilter(req.query));
    const [earnings, total] = await Promise.all([
      VendorEarning.find(filter)
        .populate("purchase", "status amount currency refundStatus")
        .populate("transaction", "status amount currency refundStatus providerReference")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .select("-__v -idempotencyKey"),
      VendorEarning.countDocuments(filter),
    ]);
    return res.status(200).json({
      success: true,
      data: {
        earnings,
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      },
    });
  } catch (error) {
    return next(error);
  }
};

export const getAdminVendorSettlementSummary = async (req, res, next) => {
  try {
    const filter = {};
    if (req.query.vendorId) {
      if (!mongoose.isValidObjectId(req.query.vendorId)) {
        return res.status(400).json({ success: false, message: "Invalid vendor ID." });
      }
      filter.vendor = req.query.vendorId;
    }
    Object.assign(filter, dateFilter(req.query));
    const earningFilter = req.query.vendorId
      ? { vendor: req.query.vendorId, ...dateFilter(req.query) }
      : dateFilter(req.query);
    const [settlementRows, earningRows] = await Promise.all([
      VendorSettlement.aggregate([
        { $match: filter },
        {
          $group: {
            _id: "$status",
            amount: { $sum: { $toDecimal: "$amountKobo" } },
          },
        },
      ]),
      VendorEarning.aggregate([
        { $match: earningFilter },
        {
          $group: {
            _id: "$kind",
            amount: { $sum: { $toDecimal: "$amountKobo" } },
          },
        },
      ]),
    ]);
    const totals = {
      pending: 0n,
      approved: 0n,
      processing: 0n,
      paid: 0n,
      rejected: 0n,
      failed: 0n,
      cancelled: 0n,
      grossPaidSales: 0n,
      refundReversals: 0n,
    };
    for (const row of settlementRows) {
      if (Object.prototype.hasOwnProperty.call(totals, row._id)) {
        totals[row._id] += decimalIntegerToBigInt(
          row.amount,
          "settlement"
        );
      }
    }
    for (const row of earningRows) {
      const amount = decimalIntegerToBigInt(row.amount, "vendor earning");
      if (row._id === "sale_gross") totals.grossPaidSales += amount;
      if (row._id === "refund_reversal") totals.refundReversals += amount;
    }
    const summary = Object.fromEntries(
      Object.entries(totals).map(([key, value]) => [key, value.toString()])
    );
    summary.reservedKobo = (
      totals.pending +
      totals.approved +
      totals.processing
    ).toString();
    summary.totalPaidSettlementsKobo = totals.paid.toString();
    summary.settlementRequestsEnabled =
      process.env.VENDOR_SETTLEMENTS_ENABLED?.trim().toLowerCase() === "true" &&
      process.env.VENDOR_SETTLEMENT_GROSS_BASIS_CONFIRMED?.trim().toLowerCase() ===
        "true";
    return res.status(200).json({ success: true, data: { summary } });
  } catch (error) {
    return next(error);
  }
};

export const reconcileAdminVendorEarnings = async (req, res, next) => {
  const limit = Math.min(500, Math.max(1, Number.parseInt(req.query.limit, 10) || 100));
  try {
    const result = await reconcileVendorEarnings({
      limit,
      afterId: req.query.after || null,
    });
    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    return handleError(res, next, error);
  }
};
