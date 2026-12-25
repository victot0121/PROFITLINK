import mongoose from "mongoose";
import crypto from "node:crypto";
import Affiliate from "../models/affiliate.model.js";
import Product from "../models/product.model.js";
import ReferralVisit from "../models/referralVisit.model.js";
import {
  createReferralAttributionToken,
} from "../services/referral.service.js";

export const resolveReferralLink = async (req, res, next) => {
  try {
    const referralCode = String(req.params.referralCode || "")
      .trim()
      .toUpperCase();

    if (!/^[A-Z0-9-]{6,32}$/.test(referralCode)) {
      return res.status(400).json({
        success: false,
        message: "Invalid referral code.",
      });
    }

    const affiliate = await Affiliate.findOne({
      referralCode,
      status: "approved",
    }).populate("user", "status");

    if (
      !affiliate ||
      !affiliate.user ||
      affiliate.user.status !== "active"
    ) {
      return res.status(404).json({
        success: false,
        message: "Eligible affiliate not found.",
      });
    }

    let product = null;
    if (req.query.productId) {
      if (!mongoose.isValidObjectId(req.query.productId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid product ID.",
        });
      }
      product = await Product.findOne({
        _id: req.query.productId,
        status: "approved",
      }).select("_id");
      if (!product) {
        return res.status(404).json({
          success: false,
          message: "Approved product not found.",
        });
      }
    }

    const visitorId =
      req.get("x-referral-visitor-id")?.trim().slice(0, 128) ||
      crypto.randomUUID();

    const visit = await ReferralVisit.create({
      affiliate: affiliate._id,
      referralCode,
      mainAffiliate: affiliate.mainAffiliate || null,
      visitorId,
      product: product?._id || null,
      attributionStatus: "visited",
      metadata: {
        landingPath: req.query.landingPath?.slice(0, 500) || null,
        userAgent: req.get("user-agent")?.slice(0, 500) || null,
      },
    });

    let attributionToken;
    try {
      attributionToken = await createReferralAttributionToken({
        affiliate,
        referralVisit: visit,
      });
    } catch (error) {
      if (error.message === "Referral attribution secret is not configured.") {
        return res.status(503).json({
          success: false,
          message: "Referral attribution is not configured.",
        });
      }
      throw error;
    }

    return res.status(200).json({
      success: true,
      data: {
        affiliate: {
          role: affiliate.role,
          referralCode: affiliate.referralCode,
        },
        visitorId,
        attributionToken,
        expiresIn: 60 * 60 * 24 * 30,
        productId: product?._id || null,
      },
    });
  } catch (error) {
    next(error);
  }
};
