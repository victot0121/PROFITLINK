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
    }).populate("user", "firstName lastName");

    if (!affiliate) {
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
    const { page, limit, skip } = parsePagination(req.query);
    const filter = {};
    if (["main_affiliate", "sub_affiliate", "third_party_affiliate"].includes(req.query.role)) {
      filter.role = req.query.role;
    }
    if (["pending", "approved", "rejected", "suspended"].includes(req.query.status)) {
      filter.status = req.query.status;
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
    return res.status(200).json({ success: true, data: { affiliate } });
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

    const affiliate = await Affiliate.findById(req.params.id);
    if (!affiliate) {
      return res.status(404).json({ success: false, message: "Affiliate not found." });
    }

    affiliate.status = parsed.data.status;
    if (parsed.data.status === "approved") {
      affiliate.approvedAt = new Date();
      affiliate.approvedBy = req.user._id;
    }
    await affiliate.save();

    const user = await User.findById(affiliate.user);
    if (user) {
      if (parsed.data.status === "approved") {
        user.role = affiliate.role;
      } else if (["rejected", "suspended"].includes(parsed.data.status)) {
        user.role = "customer";
      }
      await user.save();
    }

    return res.status(200).json({
      success: true,
      data: { affiliate: publicProfile(affiliate) },
    });
  } catch (error) {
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

    const affiliate = await Affiliate.findById(req.params.id)
      .select("+successfulSalesCount");
    if (!affiliate) {
      return res.status(404).json({ success: false, message: "Affiliate not found." });
    }
    if (affiliate.status !== "approved") {
      return res.status(409).json({
        success: false,
        message: "Only approved affiliates can be considered independent.",
      });
    }

    const successfulSalesCount = await AttributedSale.countDocuments({
      affiliate: affiliate._id,
      status: "successful",
    });
    const eligible = calculateIndependenceEligibility(
      affiliate.role,
      successfulSalesCount
    );
    if (!eligible && parsed.data.status === "approved") {
      return res.status(409).json({
        success: false,
        message: "Affiliate has not reached the data-backed independence threshold.",
      });
    }

    affiliate.independenceStatus = parsed.data.status;
    affiliate.independenceEligible = eligible;
    affiliate.isIndependent = parsed.data.status === "approved";
    affiliate.independenceApprovedAt = new Date();
    affiliate.independenceApprovedBy = req.user._id;
    await affiliate.save();

    return res.status(200).json({
      success: true,
      data: { affiliate: publicProfile(affiliate) },
    });
  } catch (error) {
    next(error);
  }
};
