import mongoose from "mongoose";
import CommissionRule from "../models/commissionRule.model.js";
import CommissionLedger from "../models/commissionLedger.model.js";
import Affiliate from "../models/affiliate.model.js";
import User from "../models/user.model.js";
import AttributedSale from "../models/attributedSale.model.js";
import { calculateAttributedSaleCommissions } from "../services/commission.service.js";
import {
  createCommissionRuleSchema,
  updateCommissionRuleSchema,
} from "../validators/commission.validator.js";

const parsePagination = (query) => {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 20));
  return { page, limit, skip: (page - 1) * limit };
};

const safeError = (error) => ({
  field: error.path?.join(".") || "",
  message: error.message,
});

export const createCommissionRule = async (req, res, next) => {
  try {
    const parsed = createCommissionRuleSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid commission rule.",
        errors: parsed.error.issues.map(safeError),
      });
    }

    if (parsed.data.basis === "unconfirmed") {
      return res.status(400).json({
        success: false,
        message: "Commission basis must be gross or net.",
      });
    }

    if (parsed.data.isActive === true) {
      await CommissionRule.updateMany(
        {
          saleAffiliateRole: parsed.data.saleAffiliateRole,
          beneficiaryRole: parsed.data.beneficiaryRole,
          beneficiaryAffiliate: parsed.data.beneficiaryAffiliateId
            ? new mongoose.Types.ObjectId(parsed.data.beneficiaryAffiliateId)
            : null,
          isActive: true,
        },
        { $set: { isActive: false, updatedBy: req.user._id } }
      );
    }

    if (parsed.data.beneficiaryAffiliateId) {
      if (!mongoose.isValidObjectId(parsed.data.beneficiaryAffiliateId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid beneficiary affiliate ID.",
        });
      }
      const affiliate = await Affiliate.findById(
        parsed.data.beneficiaryAffiliateId
      ).populate("user", "_id status");
      if (
        !affiliate ||
        !["main_affiliate", "sub_affiliate", "third_party_affiliate"].includes(
          affiliate.role
        ) ||
        (parsed.data.beneficiaryRole !== affiliate.role)
      ) {
        return res.status(400).json({
          success: false,
          message: "Beneficiary affiliate role is invalid.",
        });
      }
    }
    if (parsed.data.beneficiaryUserId) {
      if (!mongoose.isValidObjectId(parsed.data.beneficiaryUserId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid beneficiary user ID.",
        });
      }
      const beneficiaryUser = await User.findById(
        parsed.data.beneficiaryUserId
      ).select("_id status");
      if (!beneficiaryUser || beneficiaryUser.status !== "active") {
        return res.status(400).json({
          success: false,
          message: "Beneficiary user is missing or inactive.",
        });
      }
    }

    const identity = {
      saleAffiliateRole: parsed.data.saleAffiliateRole,
      beneficiaryRole: parsed.data.beneficiaryRole,
      beneficiaryAffiliate: parsed.data.beneficiaryAffiliateId || null,
      beneficiaryUser: parsed.data.beneficiaryUserId || null,
    };
    const latest = await CommissionRule.findOne(identity).sort({ version: -1 });
    const nextVersion = latest ? latest.version + 1 : 1;

    if (parsed.data.isActive === true) {
      await CommissionRule.updateMany(
        { ...identity, isActive: true },
        { $set: { isActive: false, updatedBy: req.user._id } }
      );
    }

    const rule = await CommissionRule.create({
      saleAffiliateRole: parsed.data.saleAffiliateRole,
      beneficiaryRole: parsed.data.beneficiaryRole,
      beneficiaryAffiliate: parsed.data.beneficiaryAffiliateId || null,
      beneficiaryUser: parsed.data.beneficiaryUserId || null,
      percentage: parsed.data.percentage,
      basis: parsed.data.basis,
      effectiveAt: parsed.data.effectiveAt
        ? new Date(parsed.data.effectiveAt)
        : new Date(),
      isActive: parsed.data.isActive === true,
      version: nextVersion,
      createdBy: req.user._id,
      updatedBy: req.user._id,
    });

    return res.status(201).json({
      success: true,
      data: { rule },
    });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Duplicate commission rule.",
      });
    }
    next(error);
  }
};

export const listCommissionRules = async (req, res, next) => {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const filter = {};
    if (
      ["main_affiliate", "sub_affiliate", "third_party_affiliate"].includes(
        req.query.saleRole
      )
    ) {
      filter.saleAffiliateRole = req.query.saleRole;
    }
    if (typeof req.query.active === "string") {
      if (req.query.active === "true") filter.isActive = true;
      if (req.query.active === "false") filter.isActive = false;
    }

    const [rules, total] = await Promise.all([
      CommissionRule.find(filter).sort({ effectiveAt: -1, version: -1 }).skip(skip).limit(limit),
      CommissionRule.countDocuments(filter),
    ]);
    return res.status(200).json({
      success: true,
      data: {
        rules,
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      },
    });
  } catch (error) {
    next(error);
  }
};

export const updateCommissionRule = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid commission rule ID.",
      });
    }
    const parsed = updateCommissionRuleSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid commission rule update.",
        errors: parsed.error.issues.map(safeError),
      });
    }

    const rule = await CommissionRule.findById(req.params.id);
    if (!rule) {
      return res.status(404).json({
        success: false,
        message: "Commission rule not found.",
      });
    }

    const newVersion = rule.version + 1;
    const nextIsActive =
      parsed.data.isActive !== undefined
        ? parsed.data.isActive
        : rule.isActive;
    const nextBasis =
      parsed.data.basis !== undefined
        ? parsed.data.basis
        : rule.basis;
    if (nextIsActive && nextBasis === "unconfirmed") {
      return res.status(400).json({
        success: false,
        message: "Commission basis must be confirmed before activation.",
      });
    }

    if (nextIsActive) {
      await CommissionRule.updateMany(
        {
          saleAffiliateRole: rule.saleAffiliateRole,
          beneficiaryRole: rule.beneficiaryRole,
          beneficiaryAffiliate: rule.beneficiaryAffiliate,
          beneficiaryUser: rule.beneficiaryUser,
          isActive: true,
        },
        { $set: { isActive: false, updatedBy: req.user._id } }
      );
    }

    const next = await CommissionRule.create({
        saleAffiliateRole: rule.saleAffiliateRole,
        beneficiaryRole: rule.beneficiaryRole,
        beneficiaryAffiliate: rule.beneficiaryAffiliate,
        beneficiaryUser: rule.beneficiaryUser,
        percentage:
          parsed.data.percentage !== undefined
            ? parsed.data.percentage
            : rule.percentage,
        basis:
          parsed.data.basis !== undefined
            ? parsed.data.basis
            : rule.basis,
        effectiveAt:
          parsed.data.effectiveAt
            ? new Date(parsed.data.effectiveAt)
            : rule.effectiveAt,
        isActive: nextIsActive,
        version: newVersion,
        createdBy: rule.createdBy,
        updatedBy: req.user._id,
    });

    return res.status(200).json({
      success: true,
      data: { rule: next },
    });
  } catch (error) {
    next(error);
  }
};

const ledgerFilter = (query) => {
  const filter = {};
  if (
    ["pending", "approved", "available", "processing", "paid", "reversed", "cancelled", "failed"].includes(
      query.status
    )
  ) {
    filter.status = query.status;
  }
  if (
    ["main_affiliate", "sub_affiliate", "third_party_affiliate", "vendor", "platform"].includes(
      query.beneficiaryRole
    )
  ) {
    filter.beneficiaryRole = query.beneficiaryRole;
  }
  if (query.from || query.to) {
    filter.createdAt = {};
    if (query.from) {
      const from = new Date(query.from);
      if (!Number.isNaN(from.getTime())) filter.createdAt.$gte = from;
    }
    if (query.to) {
      const to = new Date(query.to);
      if (!Number.isNaN(to.getTime())) filter.createdAt.$lte = to;
    }
  }
  return filter;
};

export const getMyCommissions = async (req, res, next) => {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const filter = { beneficiaryUser: req.user._id, ...ledgerFilter(req.query) };
    const [entries, total] = await Promise.all([
      CommissionLedger.find(filter)
        .populate("attributedSale", "status verifiedAt")
        .populate("purchase", "status amount currency")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .select("-__v"),
      CommissionLedger.countDocuments(filter),
    ]);
    return res.status(200).json({
      success: true,
      data: {
        commissions: entries,
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getMyCommissionSummary = async (req, res, next) => {
  try {
    const statuses = [
      "pending",
      "approved",
      "available",
      "processing",
      "paid",
      "reversed",
      "cancelled",
      "failed",
    ];
    const entries = await CommissionLedger.find({
      beneficiaryUser: req.user._id,
    }).select("status commissionAmount");

    const summary = Object.fromEntries(statuses.map((status) => [status, "0"]));
    for (const entry of entries) {
      if (Object.prototype.hasOwnProperty.call(summary, entry.status)) {
        summary[entry.status] = (
          BigInt(summary[entry.status]) +
          BigInt(entry.commissionAmount)
        ).toString();
      }
    }
    summary.totalEarned = (
      BigInt(summary.pending) +
      BigInt(summary.approved) +
      BigInt(summary.available) +
      BigInt(summary.processing) +
      BigInt(summary.paid)
    ).toString();
    return res.status(200).json({
      success: true,
      data: { summary },
    });
  } catch (error) {
    next(error);
  }
};

export const getAdminCommissions = async (req, res, next) => {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const filter = ledgerFilter(req.query);
    if (req.query.beneficiaryAffiliateId) {
      if (!mongoose.isValidObjectId(req.query.beneficiaryAffiliateId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid beneficiary affiliate ID.",
        });
      }
      filter.beneficiaryAffiliate = req.query.beneficiaryAffiliateId;
    }
    const [entries, total] = await Promise.all([
      CommissionLedger.find(filter)
        .populate("beneficiaryUser", "firstName lastName email")
        .populate("beneficiaryAffiliate", "role referralCode")
        .populate("attributedSale", "status verifiedAt")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      CommissionLedger.countDocuments(filter),
    ]);
    return res.status(200).json({
      success: true,
      data: {
        commissions: entries,
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getAdminCommissionById = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid commission ledger ID.",
      });
    }
    const entry = await CommissionLedger.findById(req.params.id)
      .populate("beneficiaryUser", "firstName lastName email")
      .populate("beneficiaryAffiliate", "role referralCode")
      .populate("attributedSale", "status verifiedAt");
    if (!entry) {
      return res.status(404).json({
        success: false,
        message: "Commission ledger entry not found.",
      });
    }
    return res.status(200).json({
      success: true,
      data: { commission: entry },
    });
  } catch (error) {
    next(error);
  }
};

export const reconcileAttributedSales = async (req, res, next) => {
  try {
    const sales = await AttributedSale.find({ status: "successful" })
      .sort({ createdAt: -1 })
      .limit(500);
    let reconciled = 0;
    let created = 0;
    for (const sale of sales) {
      const result = await calculateAttributedSaleCommissions({
        attributedSaleId: sale._id,
      });
      reconciled += 1;
      created += result.created || 0;
    }
    return res.status(200).json({
      success: true,
      data: { reconciled, created },
    });
  } catch (error) {
    next(error);
  }
};

export const getAdminCommissionSummary = async (req, res, next) => {
  try {
    const entries = await CommissionLedger.find({}).select(
      "status commissionAmount beneficiaryRole"
    );
    const summary = {
      pending: "0",
      approved: "0",
      available: "0",
      processing: "0",
      paid: "0",
      reversed: "0",
      cancelled: "0",
      failed: "0",
      byAffiliateRole: {},
    };
    for (const entry of entries) {
      if (Object.prototype.hasOwnProperty.call(summary, entry.status)) {
        summary[entry.status] = (
          BigInt(summary[entry.status]) +
          BigInt(entry.commissionAmount)
        ).toString();
      }
      if (entry.beneficiaryRole.endsWith("_affiliate")) {
        summary.byAffiliateRole[entry.beneficiaryRole] =
          (
            BigInt(summary.byAffiliateRole[entry.beneficiaryRole] || "0") +
            BigInt(entry.commissionAmount)
          ).toString();
      }
    }
    summary.totalLiabilities = (
      BigInt(summary.pending) +
      BigInt(summary.approved) +
      BigInt(summary.available) +
      BigInt(summary.processing)
    ).toString();
    return res.status(200).json({
      success: true,
      data: { summary },
    });
  } catch (error) {
    next(error);
  }
};
