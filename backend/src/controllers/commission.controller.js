import mongoose from "mongoose";
import CommissionRule from "../models/commissionRule.model.js";
import { decimalIntegerToBigInt } from "../utils/financial-amount.js";
import CommissionLedger from "../models/commissionLedger.model.js";
import Affiliate from "../models/affiliate.model.js";
import User from "../models/user.model.js";
import AttributedSale from "../models/attributedSale.model.js";
import { calculateAttributedSaleCommissions } from "../services/commission.service.js";
import {
  createCommissionRuleSchema,
  updateCommissionRuleSchema,
} from "../validators/commission.validator.js";
import { withAdminAuditTransaction } from "../services/admin-audit.service.js";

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
      beneficiaryAffiliate: parsed.data.beneficiaryAffiliateId
        ? new mongoose.Types.ObjectId(parsed.data.beneficiaryAffiliateId)
        : null,
      beneficiaryUser: parsed.data.beneficiaryUserId
        ? new mongoose.Types.ObjectId(parsed.data.beneficiaryUserId)
        : null,
    };
    const requestTime = new Date();
    const effectiveAt = parsed.data.effectiveAt
      ? new Date(parsed.data.effectiveAt)
      : requestTime;
    if (parsed.data.effectiveAt && effectiveAt < requestTime) {
      return res.status(400).json({
        success: false,
        message: "Commission rules cannot be made effective retroactively.",
      });
    }

    const isActive = parsed.data.isActive === true;
    const rule = await withAdminAuditTransaction({
      adminUserId: req.user._id,
      action: "commission_rule.created",
      reason: "Commission rule created.",
      mutate: async (session) => {
        const latest = await CommissionRule.findOne(identity)
          .sort({ version: -1 })
          .session(session);
        if (latest && effectiveAt <= latest.effectiveAt) {
          const error = new Error(
            "Commission rule effective dates must follow the existing rule history."
          );
          error.statusCode = 409;
          throw error;
        }
        await CommissionRule.updateMany(
          { ...identity, isActive: true },
          {
            $set: {
              isActive: false,
              enabledForPeriod: true,
              effectiveUntil: effectiveAt,
              updatedBy: req.user._id,
            },
          },
          { session }
        );
        const [created] = await CommissionRule.create(
          [
            {
              ...identity,
              percentage: parsed.data.percentage,
              basis: parsed.data.basis,
              effectiveAt,
              effectiveUntil: null,
              enabledForPeriod: isActive,
              isActive,
              version: latest ? latest.version + 1 : 1,
              createdBy: req.user._id,
              updatedBy: req.user._id,
            },
          ],
          { session }
        );
        return {
          targetResourceType: "commission_rule",
          targetResourceId: created._id,
          previousValue: latest
            ? {
                ruleId: latest._id,
                version: latest.version,
                isActive: latest.isActive,
                effectiveAt: latest.effectiveAt,
                effectiveUntil: latest.effectiveUntil,
              }
            : { exists: false },
          newValue: {
            ruleId: created._id,
            version: created.version,
            saleAffiliateRole: created.saleAffiliateRole,
            beneficiaryRole: created.beneficiaryRole,
            beneficiaryAffiliate: created.beneficiaryAffiliate,
            beneficiaryUser: created.beneficiaryUser,
            percentage: created.percentage,
            basis: created.basis,
            effectiveAt: created.effectiveAt,
            enabledForPeriod: created.enabledForPeriod,
          },
          response: created,
        };
      },
    });
    return res.status(201).json({
      success: true,
      data: { rule },
    });
  } catch (error) {
    if (error.statusCode === 409) {
      return res.status(409).json({ success: false, message: error.message });
    }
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

    const effectiveAt = parsed.data.effectiveAt
      ? new Date(parsed.data.effectiveAt)
      : new Date(Math.max(Date.now(), rule.effectiveAt.getTime() + 1));
    if (
      (parsed.data.effectiveAt && effectiveAt.getTime() < Date.now()) ||
      effectiveAt <= rule.effectiveAt
    ) {
      return res.status(400).json({
        success: false,
        message: "Commission rule versions must have a future effective date.",
      });
    }

    const identity = {
      saleAffiliateRole: rule.saleAffiliateRole,
      beneficiaryRole: rule.beneficiaryRole,
      beneficiaryAffiliate: rule.beneficiaryAffiliate,
      beneficiaryUser: rule.beneficiaryUser,
    };
    const next = await withAdminAuditTransaction({
      adminUserId: req.user._id,
      action: "commission_rule.version_created",
      reason: "Commission rule version created.",
      mutate: async (session) => {
        const current = await CommissionRule.findById(rule._id).session(session);
        const latest = await CommissionRule.findOne(identity)
          .sort({ version: -1 })
          .session(session);
        if (!current || !latest || String(latest._id) !== String(current._id)) {
          const error = new Error("Commission rule changed concurrently.");
          error.statusCode = 409;
          throw error;
        }
        if (effectiveAt <= latest.effectiveAt) {
          const error = new Error(
            "Commission rule effective dates must follow the existing rule history."
          );
          error.statusCode = 409;
          throw error;
        }

        await CommissionRule.updateMany(
          { ...identity, isActive: true },
          {
            $set: {
              isActive: false,
              enabledForPeriod: true,
              effectiveUntil: effectiveAt,
              updatedBy: req.user._id,
            },
          },
          { session }
        );
        const [created] = await CommissionRule.create(
          [
            {
              ...identity,
              percentage: parsed.data.percentage ?? current.percentage,
              basis: parsed.data.basis ?? current.basis,
              effectiveAt,
              effectiveUntil: null,
              enabledForPeriod: nextIsActive,
              isActive: nextIsActive,
              version: latest.version + 1,
              createdBy: current.createdBy,
              updatedBy: req.user._id,
            },
          ],
          { session }
        );
        return {
          targetResourceType: "commission_rule",
          targetResourceId: created._id,
          previousValue: {
            ruleId: current._id,
            version: current.version,
            percentage: current.percentage,
            basis: current.basis,
            effectiveAt: current.effectiveAt,
            effectiveUntil: current.effectiveUntil,
            enabledForPeriod: current.enabledForPeriod,
          },
          newValue: {
            ruleId: created._id,
            version: created.version,
            percentage: created.percentage,
            basis: created.basis,
            effectiveAt: created.effectiveAt,
            enabledForPeriod: created.enabledForPeriod,
          },
          response: created,
        };
      },
    });

    return res.status(200).json({
      success: true,
      data: { rule: next },
    });
  } catch (error) {
    if (error.statusCode === 409) {
      return res.status(409).json({ success: false, message: error.message });
    }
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
    const summary = Object.fromEntries(statuses.map((status) => [status, "0"]));
    const rows = await CommissionLedger.aggregate([
      { $match: { beneficiaryUser: new mongoose.Types.ObjectId(req.user._id) } },
      {
        $group: {
          _id: "$status",
          amount: { $sum: { $toDecimal: "$commissionAmount" } },
        },
      },
    ]);
    for (const row of rows) {
      if (Object.prototype.hasOwnProperty.call(summary, row._id)) {
        summary[row._id] = decimalIntegerToBigInt(
          row.amount,
          "commission"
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
    const rawLimit =
      req.query.limit === undefined
        ? 100
        : /^\d+$/.test(String(req.query.limit))
          ? Number(req.query.limit)
          : Number.NaN;
    if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 500) {
      return res.status(400).json({
        success: false,
        message: "Reconciliation limit must be between 1 and 500.",
      });
    }
    if (
      req.query.after &&
      !mongoose.isValidObjectId(req.query.after)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid reconciliation cursor.",
      });
    }
    const filter = { status: "successful" };
    if (req.query.after) {
      filter._id = { $gt: new mongoose.Types.ObjectId(req.query.after) };
    }
    const sales = await AttributedSale.find(filter)
      .sort({ _id: 1 })
      .limit(rawLimit);
    let reconciled = 0;
    let created = 0;
    const issues = [];
    for (const sale of sales) {
      const result = await calculateAttributedSaleCommissions({
        attributedSaleId: sale._id,
      });
      reconciled += 1;
      created += result.created || 0;
      if (
        result.reason &&
        result.reason !== "Commission ledger already exists."
      ) {
        issues.push({ attributedSaleId: sale._id, reason: result.reason });
      }
    }
    return res.status(200).json({
      success: true,
      data: {
        reconciled,
        created,
        issues,
        nextAfter:
          sales.length === rawLimit ? sales[sales.length - 1]._id : null,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getAdminCommissionSummary = async (req, res, next) => {
  try {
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
    const rows = await CommissionLedger.aggregate([
      {
        $group: {
          _id: { status: "$status", role: "$beneficiaryRole" },
          amount: { $sum: { $toDecimal: "$commissionAmount" } },
        },
      },
    ]);
    for (const row of rows) {
      const status = row._id.status;
      const role = row._id.role;
      const amount = decimalIntegerToBigInt(row.amount, "commission");
      if (Object.prototype.hasOwnProperty.call(summary, status)) {
        summary[status] = (
          BigInt(summary[status]) + amount
        ).toString();
      }
      if (role.endsWith("_affiliate")) {
        summary.byAffiliateRole[role] =
          (
            BigInt(summary.byAffiliateRole[role] || "0") +
            amount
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
