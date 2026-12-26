import mongoose from "mongoose";
import Affiliate from "../models/affiliate.model.js";
import User from "../models/user.model.js";
import {
  sponsorRegistrationSchema,
  affiliateStatusSchema,
  independenceStatusSchema,
} from "../validators/affiliate.validator.js";
import {
  generateReferralCode,
  calculateIndependenceEligibility,
} from "../services/affiliate.service.js";
import AttributedSale from "../models/attributedSale.model.js";
import ReferralVisit from "../models/referralVisit.model.js";
import Purchase from "../models/purchase.model.js";
import Vendor from "../models/vendor.model.js";
import {
  AdminAuditError,
  lockFinancialAccountsForUser,
  withAdminAuditTransaction,
} from "../services/admin-audit.service.js";
import { revokeUserSessionsInTransaction } from "../services/session.service.js";

const publicProfile = (affiliate) => ({
  id: affiliate._id,
  role: affiliate.role,
  referralCode: affiliate.referralCode,
  status: affiliate.status,
  registeredAt: affiliate.registeredAt,
  isIndependent: affiliate.isIndependent,
});

const parsePagination = (query) => {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 20));
  return { page, limit, skip: (page - 1) * limit };
};

const createAffiliateProfile = async (req, res, role, sponsor = null) => {
  const existing = await Affiliate.findOne({ user: req.user._id });
  if (existing) {
    return res.status(409).json({
      success: false,
      message: "This user already has an affiliate profile.",
    });
  }

  if (!["customer"].includes(req.user.role)) {
    return res.status(403).json({
      success: false,
      message: "Only customers can register as affiliates.",
    });
  }

  if (req.user.status !== "active") {
    return res.status(403).json({
      success: false,
      message: "Your account is not active.",
    });
  }

  const userId = req.user._id;
  let session;
  try {
    session = await mongoose.startSession();
  } catch {
    session = null;
  }

  if (session) {
    try {
      let affiliate;
      await session.withTransaction(async () => {
        affiliate = await Affiliate.create(
          [{
            user: userId,
            role,
            referralCode: await generateReferralCode(role),
            sponsor: sponsor?._id || null,
            mainAffiliate:
              role === "main_affiliate"
                ? null
                : role === "sub_affiliate"
                  ? sponsor._id
                  : sponsor.mainAffiliate,
            status: "pending",
            registeredAt: new Date(),
          }],
          { session }
        ).then((documents) => documents[0]);

        await User.updateOne(
          { _id: userId, role: "customer", status: "active" },
          { $set: { role } }
        ).session(session);
      });
      session.endSession();

      return res.status(201).json({
        success: true,
        message: "Affiliate application submitted for admin approval.",
        data: {
          affiliate: publicProfile(affiliate),
          joiningFeeRequired:
            role === "main_affiliate"
              ? "not_enforced_pending_payment_workflow"
              : false,
        },
      });
    } catch (error) {
      session.endSession();
      if (error?.code === 11000) {
        return res.status(409).json({
          success: false,
          message: "Duplicate affiliate registration or referral code.",
        });
      }
      throw error;
    }
  }

  const affiliate = await Affiliate.create({
    user: userId,
    role,
    referralCode: await generateReferralCode(role),
    sponsor: sponsor?._id || null,
    mainAffiliate:
      role === "main_affiliate"
        ? null
        : role === "sub_affiliate"
          ? sponsor._id
          : sponsor.mainAffiliate,
    status: "pending",
    registeredAt: new Date(),
  });

  const roleUpdate = await User.updateOne(
    { _id: userId, role: "customer", status: "active" },
    { $set: { role } }
  );
  if (roleUpdate.modifiedCount !== 1) {
    await Affiliate.deleteOne({ _id: affiliate._id });
    return res.status(409).json({
      success: false,
      message: "Affiliate role conversion could not be completed.",
    });
  }

  return res.status(201).json({
    success: true,
    message: "Affiliate application submitted for admin approval.",
    data: {
      affiliate: publicProfile(affiliate),
      joiningFeeRequired:
        role === "main_affiliate"
          ? "not_enforced_pending_payment_workflow"
          : false,
    },
  });
};

export const registerMainAffiliate = async (req, res, next) => {
  try {
    return await createAffiliateProfile(req, res, "main_affiliate");
  } catch (error) {
    next(error);
  }
};

const validateSponsor = async (req, res, role, code) => {
  const parsed = sponsorRegistrationSchema.safeParse(req.body);
  if (!parsed.success) {
    return {
      response: res.status(400).json({
        success: false,
        message: "Invalid sponsor referral code.",
      }),
    };
  }

  const sponsor = await Affiliate.findOne({
    referralCode: parsed.data.referralCode,
  }).populate("user", "_id role status");

  if (
    !sponsor ||
    sponsor.status !== "approved" ||
    sponsor.role !== role ||
    !sponsor.user ||
    sponsor.user.status !== "active"
  ) {
    return {
      response: res.status(404).json({
        success: false,
        message: "Eligible sponsor affiliate not found.",
      }),
    };
  }

  if (String(sponsor.user._id) === String(req.user._id)) {
    return {
      response: res.status(403).json({
        success: false,
        message: "Self-referrals are not allowed.",
      }),
    };
  }

  return { sponsor };
};

export const registerSubAffiliate = async (req, res, next) => {
  try {
    const validation = await validateSponsor(
      req,
      res,
      "main_affiliate"
    );
    if (validation.response) return validation.response;
    return await createAffiliateProfile(
      req,
      res,
      "sub_affiliate",
      validation.sponsor
    );
  } catch (error) {
    next(error);
  }
};

export const registerThirdPartyAffiliate = async (req, res, next) => {
  try {
    const validation = await validateSponsor(
      req,
      res,
      "sub_affiliate"
    );
    if (validation.response) return validation.response;

    if (!validation.sponsor.mainAffiliate) {
      return res.status(409).json({
        success: false,
        message: "The Sub Affiliate is missing a valid Main Affiliate relationship.",
      });
    }

    return await createAffiliateProfile(
      req,
      res,
      "third_party_affiliate",
      validation.sponsor
    );
  } catch (error) {
    next(error);
  }
};

export const getMyAffiliateProfile = async (req, res, next) => {
  try {
    const affiliate = await Affiliate.findOne({ user: req.user._id })
      .populate("sponsor", "role referralCode status")
      .populate("mainAffiliate", "role referralCode status");

    if (!affiliate) {
      return res.status(404).json({
        success: false,
        message: "Affiliate profile not found.",
      });
    }

    const successfulSalesCount = await AttributedSale.countDocuments({
      affiliate: affiliate._id,
      status: "successful",
    });
    return res.status(200).json({
      success: true,
      data: {
        affiliate: {
          ...publicProfile(affiliate),
          sponsor: affiliate.sponsor,
          mainAffiliate: affiliate.mainAffiliate,
          independenceStatus: affiliate.independenceStatus,
          independenceEligible:
            calculateIndependenceEligibility(
              affiliate.role,
              successfulSalesCount
            ),
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getMyAffiliateNetwork = async (req, res, next) => {
  try {
    const affiliate = await Affiliate.findOne({ user: req.user._id });
    if (!affiliate) {
      return res.status(404).json({
        success: false,
        message: "Affiliate profile not found.",
      });
    }

    let children;
    if (affiliate.role === "main_affiliate") {
      const subAffiliates = await Affiliate.find({
        sponsor: affiliate._id,
        role: "sub_affiliate",
      }).populate("user", "firstName lastName status");
      const subIds = subAffiliates.map((item) => item._id);
      const thirdPartyAffiliates = subIds.length
        ? await Affiliate.find({
            mainAffiliate: affiliate._id,
            role: "third_party_affiliate",
          }).populate("user", "firstName lastName status")
        : [];
      children = { subAffiliates, thirdPartyAffiliates };
    } else if (affiliate.role === "sub_affiliate") {
      children = {
        thirdPartyAffiliates: await Affiliate.find({
          sponsor: affiliate._id,
          role: "third_party_affiliate",
        }).populate("user", "firstName lastName status"),
      };
    } else {
      children = {};
    }

    return res.status(200).json({
      success: true,
      data: {
        affiliate: publicProfile(affiliate),
        network: children,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getAffiliateByReferralCode = async (req, res, next) => {
  try {
    const affiliate = await Affiliate.findOne({
      referralCode: String(req.params.referralCode || "").toUpperCase(),
      status: "approved",
    }).populate("user", "firstName lastName role status");

    if (
      !affiliate ||
      affiliate.user?.status !== "active" ||
      affiliate.user?.role !== affiliate.role
    ) {
      return res.status(404).json({
        success: false,
        message: "Affiliate not found.",
      });
    }

    return res.status(200).json({
      success: true,
      data: {
        affiliate: {
          role: affiliate.role,
          referralCode: affiliate.referralCode,
          name: affiliate.user
            ? `${affiliate.user.firstName} ${affiliate.user.lastName}`.trim()
            : null,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getAdminAffiliates = async (req, res, next) => {
  try {
    if (
      req.query.role &&
      !["main_affiliate", "sub_affiliate", "third_party_affiliate"].includes(
        req.query.role
      )
    ) {
      return res.status(400).json({ success: false, message: "Invalid affiliate role." });
    }
    if (
      req.query.status &&
      !["pending", "approved", "rejected", "suspended"].includes(req.query.status)
    ) {
      return res.status(400).json({ success: false, message: "Invalid affiliate status." });
    }
    if (req.query.q && (typeof req.query.q !== "string" || req.query.q.length > 100)) {
      return res.status(400).json({ success: false, message: "Invalid affiliate search." });
    }
    const { page, limit, skip } = parsePagination(req.query);
    const filter = {};
    if (req.query.role) filter.role = req.query.role;
    if (req.query.status) filter.status = req.query.status;
    if (req.query.q?.trim()) {
      const search = req.query.q.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const users = await User.find({
        $or: [
          { firstName: new RegExp(search, "i") },
          { lastName: new RegExp(search, "i") },
          { email: new RegExp(search, "i") },
        ],
      }).select("_id");
      filter.user = { $in: users.map((user) => user._id) };
    }

    const [affiliates, total] = await Promise.all([
      Affiliate.find(filter)
        .populate("user", "firstName lastName email status role")
        .populate("sponsor", "role referralCode status")
        .populate("mainAffiliate", "role referralCode status")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      Affiliate.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        affiliates,
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getAdminAffiliateById = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid affiliate ID." });
    }
    const affiliate = await Affiliate.findById(req.params.id)
      .select("+successfulSalesCount")
      .populate("user", "firstName lastName email status role")
      .populate("sponsor", "role referralCode status")
      .populate("mainAffiliate", "role referralCode status");
    if (!affiliate) {
      return res.status(404).json({ success: false, message: "Affiliate not found." });
    }
    const [subAffiliates, thirdPartyAffiliates] = await Promise.all([
      affiliate.role === "main_affiliate"
        ? Affiliate.find({ sponsor: affiliate._id, role: "sub_affiliate" })
            .select("user role referralCode status sponsor mainAffiliate independenceStatus registeredAt")
            .populate("user", "firstName lastName email status")
            .sort({ createdAt: -1 })
            .limit(100)
        : [],
      affiliate.role === "main_affiliate"
        ? Affiliate.find({
            mainAffiliate: affiliate._id,
            role: "third_party_affiliate",
          })
            .select("user role referralCode status sponsor mainAffiliate independenceStatus registeredAt")
            .populate("user", "firstName lastName email status")
            .sort({ createdAt: -1 })
            .limit(100)
        : affiliate.role === "sub_affiliate"
          ? Affiliate.find({ sponsor: affiliate._id, role: "third_party_affiliate" })
              .select("user role referralCode status sponsor mainAffiliate independenceStatus registeredAt")
              .populate("user", "firstName lastName email status")
              .sort({ createdAt: -1 })
              .limit(100)
          : [],
    ]);
    return res.status(200).json({
      success: true,
      data: {
        affiliate,
        hierarchy: { subAffiliates, thirdPartyAffiliates },
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getAdminAffiliatePerformance = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid affiliate ID." });
    }
    const affiliate = await Affiliate.findById(req.params.id)
      .populate("user", "firstName lastName email role status")
      .populate("sponsor", "role referralCode status")
      .populate("mainAffiliate", "role referralCode status");
    if (!affiliate) {
      return res.status(404).json({ success: false, message: "Affiliate not found." });
    }
    const [salesByStatus, visitsByStatus, pendingPurchases] = await Promise.all([
      AttributedSale.aggregate([
        { $match: { affiliate: affiliate._id } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]),
      ReferralVisit.aggregate([
        { $match: { affiliate: affiliate._id } },
        { $group: { _id: "$attributionStatus", count: { $sum: 1 } } },
      ]),
      Purchase.countDocuments({
        "attribution.affiliate": affiliate._id,
        status: "pending",
      }),
    ]);
    const attributedSales = Object.fromEntries(
      salesByStatus.map(({ _id, count }) => [_id, count])
    );
    const successfulSalesCount = attributedSales.successful || 0;
    return res.status(200).json({
      success: true,
      data: {
        affiliate: {
          id: affiliate._id,
          role: affiliate.role,
          status: affiliate.status,
          referralCode: affiliate.referralCode,
          user: affiliate.user,
          sponsor: affiliate.sponsor,
          mainAffiliate: affiliate.mainAffiliate,
          independenceStatus: affiliate.independenceStatus,
          independenceEligible: calculateIndependenceEligibility(
            affiliate.role,
            successfulSalesCount
          ),
          isIndependent: affiliate.isIndependent,
        },
        performance: {
          successfulSalesCount,
          attributedSales,
          referralVisits: Object.fromEntries(
            visitsByStatus.map(({ _id, count }) => [_id, count])
          ),
          pendingPurchases,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

export const updateAffiliateStatus = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid affiliate ID." });
    }
    const parsed = affiliateStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid affiliate status.",
      });
    }

    const updatedAffiliate = await withAdminAuditTransaction({
      adminUserId: req.user._id,
      action: "affiliate.status_changed",
      reason: parsed.data.reason,
      mutate: async (session) => {
        const affiliate = await Affiliate.findById(req.params.id).session(session);
        if (!affiliate) {
          throw new AdminAuditError(404, "Affiliate not found.");
        }
        if (affiliate.status === parsed.data.status) {
          throw new AdminAuditError(409, `Affiliate is already ${affiliate.status}.`);
        }
        const user = await User.findById(affiliate.user).session(session);
        if (!user) {
          throw new AdminAuditError(409, "Affiliate account no longer exists.");
        }
        if (user.role === "admin") {
          throw new AdminAuditError(409, "Administrator roles cannot be changed through affiliate review.");
        }
        if (
          user.status === "suspended" &&
          parsed.data.status !== "suspended"
        ) {
          throw new AdminAuditError(
            409,
            "Reactivate the user account before changing affiliate status."
          );
        }
        const vendor = await Vendor.findOne({ user: user._id }).session(session);
        await lockFinancialAccountsForUser(user._id, session);
        const previousValue = {
          userStatus: user.status,
          userRole: user.role,
          vendorStatus: vendor?.status || null,
          affiliateStatus: affiliate.status,
        };
        let revokedSessionCount = 0;

        affiliate.status = parsed.data.status;
        if (parsed.data.status === "approved") {
          affiliate.approvedAt = new Date();
          affiliate.approvedBy = req.user._id;
          user.role = affiliate.role;
          user.status = "active";
        } else if (parsed.data.status === "rejected") {
          user.role = "customer";
          user.status = "active";
        } else if (parsed.data.status === "suspended") {
          ({ revokedSessionCount } = await revokeUserSessionsInTransaction(
            user._id,
            "account_suspended",
            session
          ));
          user.status = "suspended";
          if (vendor) vendor.status = "suspended";
        } else if (parsed.data.status === "pending") {
          user.role = affiliate.role;
          user.status = "active";
        }
        await affiliate.save({ session });
        await user.save({ session });
        if (vendor) await vendor.save({ session });

        const newValue = {
          userStatus: user.status,
          userRole: user.role,
          vendorStatus: vendor?.status || null,
          affiliateStatus: affiliate.status,
          ...(parsed.data.status === "suspended"
            ? { revokedSessionCount }
            : {}),
        };
        return {
          targetUser: user._id,
          targetAffiliate: affiliate._id,
          targetVendor: vendor?._id,
          previousValue,
          newValue,
          response: publicProfile(affiliate),
        };
      },
    });

    return res.status(200).json({
      success: true,
      data: { affiliate: updatedAffiliate },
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

export const updateAffiliateIndependence = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid affiliate ID." });
    }
    const parsed = independenceStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid independence status.",
      });
    }

    const updatedAffiliate = await withAdminAuditTransaction({
      adminUserId: req.user._id,
      action: "affiliate.independence_changed",
      reason: parsed.data.reason,
      mutate: async (session) => {
        const current = await Affiliate.findById(req.params.id)
          .session(session);
        if (!current || current.status !== "approved") {
          throw new AdminAuditError(
            409,
            "Only approved affiliates can be considered independent."
          );
        }
        if (current.independenceStatus === parsed.data.status) {
          throw new AdminAuditError(
            409,
            `Independence status is already ${current.independenceStatus}.`
          );
        }
        const successfulSalesCount = await AttributedSale.countDocuments({
          affiliate: current._id,
          status: "successful",
        }).session(session);
        const eligible = calculateIndependenceEligibility(
          current.role,
          successfulSalesCount
        );
        if (!eligible && parsed.data.status === "approved") {
          throw new AdminAuditError(
            409,
            "Affiliate has not reached the data-backed independence threshold."
          );
        }
        const previousValue = {
          independenceStatus: current.independenceStatus,
          independenceEligible: current.independenceEligible,
          isIndependent: current.isIndependent,
        };
        current.independenceStatus = parsed.data.status;
        current.independenceEligible = eligible;
        current.isIndependent = parsed.data.status === "approved";
        current.independenceApprovedAt =
          parsed.data.status === "approved" ? new Date() : null;
        current.independenceApprovedBy =
          parsed.data.status === "approved" ? req.user._id : null;
        await current.save({ session });
        return {
          targetUser: current.user,
          targetAffiliate: current._id,
          previousValue,
          newValue: {
            independenceStatus: current.independenceStatus,
            independenceEligible: current.independenceEligible,
            isIndependent: current.isIndependent,
            successfulSalesCount,
          },
          response: publicProfile(current),
        };
      },
    });

    return res.status(200).json({
      success: true,
      data: { affiliate: updatedAffiliate },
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
