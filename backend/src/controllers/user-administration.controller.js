import mongoose from "mongoose";
import AdminAuditLog from "../models/adminAuditLog.model.js";
import Affiliate from "../models/affiliate.model.js";
import AttributedSale from "../models/attributedSale.model.js";
import Download from "../models/download.model.js";
import Product from "../models/product.model.js";
import Purchase from "../models/purchase.model.js";
import ReferralVisit from "../models/referralVisit.model.js";
import User from "../models/user.model.js";
import Vendor from "../models/vendor.model.js";
import {
  AdminAuditError,
  lockFinancialAccountsForUser,
  withAdminAuditTransaction,
} from "../services/admin-audit.service.js";
import { revokeUserSessionsInTransaction } from "../services/session.service.js";
import {
  auditListQuerySchema,
  userListQuerySchema,
  userStatusSchema,
} from "../validators/user-administration.validator.js";

const userFields =
  "_id firstName lastName email phone role status emailVerified lastLoginAt createdAt updatedAt";

const parsePage = (query) => {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 20));
  return { page, limit, skip: (page - 1) * limit };
};

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const invalidQueryResponse = (res, message) =>
  res.status(400).json({ success: false, message });

const snapshot = (user, vendor, affiliate) => ({
  userStatus: user.status,
  userRole: user.role,
  vendorStatus: vendor?.status || null,
  affiliateStatus: affiliate?.status || null,
});

const userSummary = (user) => ({
  id: user._id,
  firstName: user.firstName,
  lastName: user.lastName,
  email: user.email,
  phone: user.phone,
  role: user.role,
  status: user.status,
  emailVerified: user.emailVerified,
  lastLoginAt: user.lastLoginAt,
  createdAt: user.createdAt,
});

export const getAdminUsers = async (req, res, next) => {
  try {
    const parsed = userListQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return invalidQueryResponse(res, "Invalid user search or filter.");
    }
    const { page, limit, skip } = parsePage(parsed.data);
    const filter = {};
    if (parsed.data.role) filter.role = parsed.data.role;
    if (parsed.data.status) filter.status = parsed.data.status;
    if (parsed.data.q) {
      const pattern = new RegExp(escapeRegex(parsed.data.q), "i");
      filter.$or = [
        { firstName: pattern },
        { lastName: pattern },
        { email: pattern },
      ];
    }

    const [users, total] = await Promise.all([
      User.find(filter).select(userFields).sort({ createdAt: -1 }).skip(skip).limit(limit),
      User.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        users: users.map(userSummary),
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getAdminUserById = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return invalidQueryResponse(res, "Invalid user ID.");
    }
    const user = await User.findById(req.params.id).select(userFields);
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found." });
    }

    const [vendor, affiliate] = await Promise.all([
      Vendor.findOne({ user: user._id }).select("businessName status createdAt reviewedAt"),
      Affiliate.findOne({ user: user._id })
        .select("role referralCode status sponsor mainAffiliate independenceStatus independenceEligible isIndependent createdAt")
        .populate("sponsor", "role referralCode status")
        .populate("mainAffiliate", "role referralCode status"),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        user: userSummary(user),
        vendor,
        affiliate,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getAdminUserActivity = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return invalidQueryResponse(res, "Invalid user ID.");
    }
    const user = await User.findById(req.params.id).select(userFields);
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found." });
    }

    const [vendor, affiliate] = await Promise.all([
      Vendor.findOne({ user: user._id }).select("_id"),
      Affiliate.findOne({ user: user._id }).select("_id"),
    ]);
    const [
      purchaseCount,
      downloadCount,
      productCount,
      referralVisitCount,
      attributedSales,
      recentPurchases,
      recentDownloads,
      recentProducts,
      auditEvents,
    ] = await Promise.all([
      Purchase.countDocuments({ customer: user._id }),
      Download.countDocuments({ customer: user._id }),
      vendor ? Product.countDocuments({ vendor: vendor._id }) : 0,
      affiliate ? ReferralVisit.countDocuments({ affiliate: affiliate._id }) : 0,
      affiliate
        ? AttributedSale.aggregate([
            { $match: { affiliate: affiliate._id } },
            { $group: { _id: "$status", count: { $sum: 1 } } },
          ])
        : [],
      Purchase.find({ customer: user._id })
        .select("status createdAt product")
        .populate("product", "title")
        .sort({ createdAt: -1 })
        .limit(10)
        .lean(),
      Download.find({ customer: user._id })
        .select("status downloadedAt product")
        .populate("product", "title")
        .sort({ downloadedAt: -1 })
        .limit(10)
        .lean(),
      vendor
        ? Product.find({ vendor: vendor._id })
            .select("title status createdAt")
            .sort({ createdAt: -1 })
            .limit(10)
            .lean()
        : [],
      AdminAuditLog.find({ targetUser: user._id })
        .select("adminUser actorUser action previousValue newValue reason createdAt")
        .populate("adminUser", "firstName lastName email")
        .populate("actorUser", "firstName lastName email")
        .sort({ createdAt: -1 })
        .limit(20)
        .lean(),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        user: userSummary(user),
        counts: {
          purchases: purchaseCount,
          downloads: downloadCount,
          products: productCount,
          referralVisits: referralVisitCount,
          attributedSales: Object.fromEntries(
            attributedSales.map(({ _id, count }) => [_id, count])
          ),
        },
        recentPurchases: recentPurchases.map((purchase) => ({
          id: purchase._id,
          status: purchase.status,
          product: purchase.product
            ? { id: purchase.product._id, title: purchase.product.title }
            : null,
          createdAt: purchase.createdAt,
        })),
        recentDownloads: recentDownloads.map((download) => ({
          status: download.status,
          product: download.product
            ? { id: download.product._id, title: download.product.title }
            : null,
          downloadedAt: download.downloadedAt,
        })),
        recentProducts,
        administrativeEvents: auditEvents,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const updateAdminUserStatus = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return invalidQueryResponse(res, "Invalid user ID.");
    }
    const parsed = userStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      return invalidQueryResponse(
        res,
        "Status must be active or suspended, and a reason is required."
      );
    }
    if (
      parsed.data.status === "suspended" &&
      String(req.params.id) === String(req.user._id)
    ) {
      return res.status(409).json({
        success: false,
        message: "Administrators cannot suspend their own account.",
      });
    }

    const action =
      parsed.data.status === "suspended"
        ? "user.suspended"
        : "user.reactivated";
    const updatedUser = await withAdminAuditTransaction({
      adminUserId: req.user._id,
      action,
      reason: parsed.data.reason,
      mutate: async (session) => {
        const user = await User.findById(req.params.id).session(session);
        if (!user) {
          throw new AdminAuditError(404, "User not found.");
        }
        if (user.status === parsed.data.status) {
          throw new AdminAuditError(409, `User is already ${user.status}.`);
        }
        if (parsed.data.status === "suspended") {
          if (user.status !== "active") {
            throw new AdminAuditError(409, "Only active accounts can be suspended.");
          }
          if (user.role === "admin") {
            throw new AdminAuditError(409, "Administrator accounts cannot be suspended here.");
          }
        } else if (user.status !== "suspended") {
          throw new AdminAuditError(409, "Only suspended accounts can be reactivated.");
        }

        const [vendor, affiliate] = await Promise.all([
          Vendor.findOne({ user: user._id }).session(session),
          Affiliate.findOne({ user: user._id }).session(session),
        ]);
        await lockFinancialAccountsForUser(user._id, session);
        const previousValue = snapshot(user, vendor, affiliate);
        let revokedSessionCount = 0;

        if (parsed.data.status === "suspended") {
          ({ revokedSessionCount } = await revokeUserSessionsInTransaction(
            user._id,
            "account_suspended",
            session
          ));
          user.status = "suspended";
          if (vendor) vendor.status = "suspended";
          if (affiliate) affiliate.status = "suspended";
        } else {
          const suspension = await AdminAuditLog.findOne({
            targetUser: user._id,
            "newValue.userStatus": "suspended",
          })
            .sort({ createdAt: -1 })
            .session(session)
            .lean();
          const prior = suspension?.previousValue;
          if (
            (vendor?.status === "suspended" && !prior) ||
            (affiliate?.status === "suspended" && !prior)
          ) {
            throw new AdminAuditError(
              409,
              "The previous profile status is unavailable; review the vendor or affiliate profile before reactivation."
            );
          }
          user.status = "active";
          if (prior?.userRole) user.role = prior.userRole;
          if (vendor && prior?.vendorStatus) vendor.status = prior.vendorStatus;
          if (affiliate && prior?.affiliateStatus) {
            affiliate.status = prior.affiliateStatus;
          }
        }

        await user.save({ session });
        if (vendor) await vendor.save({ session });
        if (affiliate) await affiliate.save({ session });

        const newValue = {
          ...snapshot(user, vendor, affiliate),
          ...(parsed.data.status === "suspended" ? { revokedSessionCount } : {}),
        };
        return {
          targetUser: user._id,
          targetAffiliate: affiliate?._id,
          targetVendor: vendor?._id,
          previousValue,
          newValue,
          response: userSummary(user),
        };
      },
    });

    return res.status(200).json({
      success: true,
      message: `User account ${parsed.data.status === "active" ? "reactivated" : "suspended"} successfully.`,
      data: { user: updatedUser },
    });
  } catch (error) {
    if (error instanceof AdminAuditError) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }
    next(error);
  }
};

export const getAdminAuditLogs = async (req, res, next) => {
  try {
    const parsed = auditListQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return invalidQueryResponse(res, "Invalid audit log filter.");
    }
    if (
      parsed.data.targetUserId &&
      !mongoose.isValidObjectId(parsed.data.targetUserId)
    ) {
      return invalidQueryResponse(res, "Invalid target user ID.");
    }
    const { page, limit, skip } = parsePage(parsed.data);
    const filter = {};
    if (parsed.data.action) filter.action = parsed.data.action;
    if (parsed.data.targetUserId) filter.targetUser = parsed.data.targetUserId;
    const [logs, total] = await Promise.all([
      AdminAuditLog.find(filter)
        .populate("adminUser", "firstName lastName email")
        .populate("actorUser", "firstName lastName email")
        .populate("targetUser", "firstName lastName email role status")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      AdminAuditLog.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        auditLogs: logs,
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      },
    });
  } catch (error) {
    next(error);
  }
};
