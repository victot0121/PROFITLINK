import mongoose from "mongoose";
import Affiliate from "../models/affiliate.model.js";
import ReferralVisit from "../models/referralVisit.model.js";
import AttributedSale from "../models/attributedSale.model.js";
import Purchase from "../models/purchase.model.js";

const parsePagination = (query) => {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 20));
  return { page, limit, skip: (page - 1) * limit };
};

const dateFilter = (query) => {
  const filter = {};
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

export const getMyReferralStatistics = async (req, res, next) => {
  try {
    const affiliate = await Affiliate.findOne({ user: req.user._id })
      .select("+successfulSalesCount");
    if (!affiliate) {
      return res.status(404).json({
        success: false,
        message: "Affiliate profile not found.",
      });
    }

    const dateFilterValue = dateFilter(req.query);
    const { page, limit, skip } = parsePagination(req.query);

    const visitFilter = {
      affiliate: affiliate._id,
      ...dateFilterValue,
    };
    const saleFilter = {
      affiliate: affiliate._id,
      ...dateFilterValue,
    };

    if (req.query.status) {
      if (
        ["successful", "refunded", "revoked", "reversed"].includes(
          req.query.status
        )
      ) {
        saleFilter.status = req.query.status;
      } else {
        return res.status(400).json({
          success: false,
          message: "Invalid attributed-sale status.",
        });
      }
    }

    const [
      visits,
      visitTotal,
      sales,
      saleTotal,
      pendingPurchaseTotal,
      successfulSalesCount,
    ] =
      await Promise.all([
        ReferralVisit.find(visitFilter)
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limit)
          .select("referralCode product attributionStatus createdAt"),
        ReferralVisit.countDocuments(visitFilter),
        AttributedSale.find(saleFilter)
          .populate("purchase", "amount currency status")
          .populate("customer", "firstName lastName")
          .sort({ verifiedAt: -1 })
          .skip(skip)
          .limit(limit)
          .select("-__v"),
        AttributedSale.countDocuments(saleFilter),
        Purchase.countDocuments({
          "attribution.affiliate": affiliate._id,
          status: "pending",
        }),
        AttributedSale.countDocuments({
          affiliate: affiliate._id,
          status: "successful",
        }),
      ]);

    return res.status(200).json({
      success: true,
      data: {
        successfulSalesCount,
        referralVisits: {
          items: visits,
          total: visitTotal,
        },
        attributedSales: {
          items: sales,
          total: saleTotal,
        },
        pendingPurchases: pendingPurchaseTotal,
        pagination: { page, limit, pages: Math.ceil(saleTotal / limit) },
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getAdminAttributedSales = async (req, res, next) => {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const filter = dateFilter(req.query);
    if (
      ["successful", "refunded", "revoked", "reversed"].includes(
        req.query.status
      )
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

    const [sales, total] = await Promise.all([
      AttributedSale.find(filter)
        .populate("affiliate", "role referralCode status")
        .populate("customer", "firstName lastName email")
        .populate("purchase", "amount currency status")
        .populate("transaction", "providerReference status")
        .sort({ verifiedAt: -1 })
        .skip(skip)
        .limit(limit),
      AttributedSale.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        sales,
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      },
    });
  } catch (error) {
    next(error);
  }
};
