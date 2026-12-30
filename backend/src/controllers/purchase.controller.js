import mongoose from "mongoose";
import Purchase from "../models/purchase.model.js";
import Download from "../models/download.model.js";
import Product from "../models/product.model.js";
import {
  createPurchaseSchema,
  refundPurchaseSchema,
} from "../validators/purchase.validator.js";
import {
  getStorageProvider,
  getLocalFilePath,
  getLocalObjectMetadata,
  createDownloadUrl,
  verifyStoredObjectExists,
} from "../services/storage.service.js";
import { verifyReferralAttributionToken } from "../services/referral.service.js";
import ReferralVisit from "../models/referralVisit.model.js";
import { reverseAttributedSale } from "../services/attributed-sale.service.js";
import AttributedSale from "../models/attributedSale.model.js";
import CommissionLedger from "../models/commissionLedger.model.js";
import Vendor from "../models/vendor.model.js";
import {
  lockFinancialAccountsForUser,
  withAdminAuditTransaction,
} from "../services/admin-audit.service.js";
import { getFinancialCurrency } from "../config/financial-currency.js";

const getDownloadLimit = () => {
  const configured = Number.parseInt(
    process.env.PURCHASE_DOWNLOAD_LIMIT,
    10
  );
  if (Number.isInteger(configured) && configured >= 1 && configured <= 100) {
    return configured;
  }
  return 5;
};

const parsePagination = (query) => {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(
    100,
    Math.max(1, Number.parseInt(query.limit, 10) || 20)
  );
  return { page, limit, skip: (page - 1) * limit };
};

const purchaseResponse = (purchase) => ({
  id: purchase._id,
  amount: purchase.amount,
  currency: purchase.currency,
  status: purchase.status,
  downloadCount: purchase.downloadCount,
  downloadLimit: purchase.downloadLimit,
  createdAt: purchase.createdAt,
});

export const createPurchase = async (req, res, next) => {
  try {
    const currency = getFinancialCurrency();
    if (!currency) {
      return res.status(503).json({
        success: false,
        message: "Purchase and payment currency configuration is invalid.",
      });
    }

    const parsed = createPurchaseSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid purchase details.",
        errors: parsed.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    if (!mongoose.isValidObjectId(parsed.data.productId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid product ID.",
      });
    }

    const product = await Product.findOne({
      _id: parsed.data.productId,
      status: "approved",
    }).select("_id price vendor");

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Approved product not found.",
      });
    }
    const vendor = await Vendor.findOne({
      _id: product.vendor,
      status: "approved",
    }).populate("user", "status");
    if (
      !vendor ||
      String(vendor.user?._id || vendor.user) === "" ||
      vendor.user?.status !== "active"
    ) {
      return res.status(409).json({
        success: false,
        message: "This product is unavailable because the vendor is not active.",
      });
    }

    const existing = await Purchase.findOne({
      customer: req.user._id,
      product: product._id,
      status: { $in: ["pending", "verified"] },
    }).select("_id amount currency status");

    if (existing) {
      return res.status(409).json({
        success: false,
        message: "An active purchase already exists for this product.",
        data: { purchase: purchaseResponse(existing) },
      });
    }

    let attribution = null;
    if (parsed.data.referralToken) {
      try {
        const verified = await verifyReferralAttributionToken(
          parsed.data.referralToken
        );
        const affiliate = verified.affiliate;
        if (
          String(affiliate.user?._id || affiliate.user) ===
          String(req.user._id)
        ) {
          return res.status(400).json({
            success: false,
            message: "Self-referrals are not allowed.",
          });
        }

        if (
          affiliate.role === "main_affiliate"
        ) {
          attribution = {
            affiliate: affiliate._id,
            sponsorRoleSnapshot: null,
            mainAffiliate: affiliate._id,
            subAffiliate: null,
            referralVisit: verified.payload.referralVisitId
              ? mongoose.isValidObjectId(verified.payload.referralVisitId)
                ? verified.payload.referralVisitId
                : null
              : null,
            attributionTokenIssuedAt: new Date(verified.payload.iat * 1000),
            attributedAt: new Date(),
            immutable: true,
          };
        } else if (
          affiliate.role === "sub_affiliate"
        ) {
          attribution = {
            affiliate: affiliate._id,
            sponsorRoleSnapshot: "main_affiliate",
            mainAffiliate: affiliate.mainAffiliate || null,
            subAffiliate: affiliate._id,
            referralVisit: verified.payload.referralVisitId
              ? mongoose.isValidObjectId(verified.payload.referralVisitId)
                ? verified.payload.referralVisitId
                : null
              : null,
            attributionTokenIssuedAt: new Date(verified.payload.iat * 1000),
            attributedAt: new Date(),
            immutable: true,
          };
        } else {
          attribution = {
            affiliate: affiliate._id,
            sponsorRoleSnapshot: "sub_affiliate",
            mainAffiliate: affiliate.mainAffiliate || null,
            subAffiliate: affiliate.sponsor || null,
            referralVisit: verified.payload.referralVisitId
              ? mongoose.isValidObjectId(verified.payload.referralVisitId)
                ? verified.payload.referralVisitId
                : null
              : null,
            attributionTokenIssuedAt: new Date(verified.payload.iat * 1000),
            attributedAt: new Date(),
            immutable: true,
          };
        }

        if (
          attribution.referralVisit &&
          !(await ReferralVisit.exists({ _id: attribution.referralVisit }))
        ) {
          attribution.referralVisit = null;
        }
      } catch (error) {
        return res.status(400).json({
          success: false,
          message: error.message || "Invalid referral attribution token.",
        });
      }
    }

    try {
      const purchase = await Purchase.create({
        customer: req.user._id,
        product: product._id,
        vendor: product.vendor,
        amount: product.price,
        currency,
        status: "pending",
        verifiedAt: null,
        refundedAt: null,
        revokedAt: null,
        downloadCount: 0,
        downloadLimit: getDownloadLimit(),
        attribution,
      });

      return res.status(201).json({
        success: true,
        message: "Pending purchase created.",
        data: { purchase: purchaseResponse(purchase) },
      });
    } catch (error) {
      if (error?.code === 11000) {
        return res.status(409).json({
          success: false,
          message: "An active purchase already exists for this product.",
        });
      }
      throw error;
    }
  } catch (error) {
    next(error);
  }
};

export const getMyPurchases = async (req, res, next) => {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const filter = { customer: req.user._id };

    if (
      ["pending", "verified", "failed", "refunded", "revoked"].includes(
        req.query.status
      )
    ) {
      filter.status = req.query.status;
    }

    const [purchases, total] = await Promise.all([
      Purchase.find(filter)
        .populate("product", "title slug price status digitalFile")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      Purchase.countDocuments(filter),
    ]);

    const sanitized = purchases.map((purchase) => {
      const item = purchase.toObject();
      if (item.product?.digitalFile) {
        item.product.digitalFile = undefined;
      }
      return {
        id: item._id,
        amount: item.amount,
        currency: item.currency,
        status: item.status,
        downloadCount: item.downloadCount,
        downloadLimit: item.downloadLimit,
        createdAt: item.createdAt,
        verifiedAt: item.verifiedAt,
        refundedAt: item.refundedAt,
        revokedAt: item.revokedAt,
        product: item.product,
      };
    });

    return res.status(200).json({
      success: true,
      data: {
        purchases: sanitized,
        pagination: {
          page,
          limit,
          total,
          pages: Math.ceil(total / limit),
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

export const downloadPurchasedProduct = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid purchase ID.",
      });
    }

    const purchase = await Purchase.findOne({
      _id: req.params.id,
      customer: req.user._id,
    }).select("_id customer product vendor status downloadCount downloadLimit");

    if (!purchase) {
      return res.status(404).json({
        success: false,
        message: "Purchase not found.",
      });
    }

    if (purchase.status !== "verified") {
      return res.status(403).json({
        success: false,
        message: "This purchase is not verified for download.",
      });
    }

    const product = await Product.findOne({
      _id: purchase.product,
      vendor: purchase.vendor,
    }).select("_id vendor status digitalFile");

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Purchased product is unavailable.",
      });
    }
    if (
      product.status === "archived" ||
      product.status === "rejected"
    ) {
      return res.status(404).json({
        success: false,
        message: "Purchased product is unavailable.",
      });
    }

    if (!product.digitalFile?.key) {
      return res.status(404).json({
        success: false,
        message: "Digital file is not available.",
      });
    }

    let signedUrl = null;
    let localPath = null;
    let downloadName =
      product.digitalFile.fileName || "profitlink-product-file";

    if (getStorageProvider() === "local") {
      try {
        await getLocalObjectMetadata({ key: product.digitalFile.key });
        localPath = getLocalFilePath({ key: product.digitalFile.key });
      } catch (error) {
        if (
          error.code === "ENOENT" ||
          error.message?.includes("storage key")
        ) {
          return res.status(404).json({
            success: false,
            message: "Stored file was not found.",
          });
        }
        throw error;
      }
    } else {
      try {
        await verifyStoredObjectExists({ key: product.digitalFile.key });
        signedUrl = await createDownloadUrl({
          key: product.digitalFile.key,
          expiresIn: 60,
        });
      } catch (error) {
        if (error.message === "Secure storage is not configured.") {
          return res.status(503).json({
            success: false,
            message: "Secure storage is not configured.",
          });
        }
        if (
          error.name === "NotFound" ||
          error.$metadata?.httpStatusCode === 404
        ) {
          return res.status(404).json({
            success: false,
            message: "Stored file was not found.",
          });
        }
        throw error;
      }
    }

    const reserved = await Purchase.findOneAndUpdate(
      {
        _id: purchase._id,
        customer: req.user._id,
        status: "verified",
        downloadCount: { $lt: purchase.downloadLimit },
      },
      { $inc: { downloadCount: 1 } },
      { returnDocument: "after" }
    );

    if (!reserved) {
      return res.status(429).json({
        success: false,
        message: "Download limit reached.",
      });
    }

    await Download.create({
      purchase: purchase._id,
      customer: req.user._id,
      product: product._id,
      vendor: purchase.vendor,
      status: "success",
      downloadedAt: new Date(),
      request: {
        userAgent: req.get("user-agent")?.slice(0, 500) || null,
      },
    });

    if (getStorageProvider() === "local") {
      return res.download(localPath, downloadName);
    }

    return res.status(200).json({
      success: true,
      data: {
        downloadUrl: signedUrl,
        expiresIn: 300,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getPurchaseDownloadHistory = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid purchase ID.",
      });
    }

    const purchase = await Purchase.findById(req.params.id).select(
      "_id customer"
    );
    if (!purchase) {
      return res.status(404).json({
        success: false,
        message: "Purchase not found.",
      });
    }

    const isOwner =
      String(purchase.customer) === String(req.user._id);
    if (!isOwner && req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "You cannot access this download history.",
      });
    }

    const { page, limit, skip } = parsePagination(req.query);
    const [downloads, total] = await Promise.all([
      Download.find({ purchase: purchase._id })
        .sort({ downloadedAt: -1 })
        .skip(skip)
        .limit(limit)
        .select("-request -__v"),
      Download.countDocuments({ purchase: purchase._id }),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        downloads,
        pagination: {
          page,
          limit,
          total,
          pages: Math.ceil(total / limit),
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

export const changePurchaseStatus = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid purchase ID.",
      });
    }

    const parsed = refundPurchaseSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid purchase status.",
        errors: parsed.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    const purchase = await Purchase.findById(req.params.id);
    if (!purchase) {
      return res.status(404).json({
        success: false,
        message: "Purchase not found.",
      });
    }

    if (!["pending", "verified"].includes(purchase.status)) {
      return res.status(409).json({
        success: false,
        message: "This purchase status cannot be changed.",
      });
    }

    const purchaseUpdate = await withAdminAuditTransaction({
      adminUserId: req.user._id,
      action: "purchase.revoked",
      reason: "Purchase revoked by an administrator.",
      mutate: async (session) => {
        const currentPurchase = await Purchase.findOne({
          _id: purchase._id,
          status: { $in: ["pending", "verified"] },
        }).session(session);
        if (!currentPurchase) {
          const error = new Error("Purchase status changed concurrently.");
          error.statusCode = 409;
          throw error;
        }
        const sale = await AttributedSale.findOne({
          purchase: currentPurchase._id,
        }).session(session);
        if (sale) {
          const commissions = await CommissionLedger.find({
            attributedSale: sale._id,
          }).select("beneficiaryUser").session(session);
          const vendor = await Vendor.findById(currentPurchase.vendor)
            .select("user")
            .session(session);
          const userIds = [
            ...new Set([
              ...commissions.map((entry) => String(entry.beneficiaryUser)),
              ...(vendor ? [String(vendor.user)] : []),
            ]),
          ].sort();
          for (const userId of userIds) {
            await lockFinancialAccountsForUser(userId, session);
          }
        }

        const previousValue = {
          status: currentPurchase.status,
          refundStatus: currentPurchase.refundStatus,
        };
        currentPurchase.status = "revoked";
        currentPurchase.revokedAt = new Date();
        await currentPurchase.save({ session });
        await reverseAttributedSale(currentPurchase._id, "revoked", session);
        return {
          targetUser: currentPurchase.customer,
          targetVendor: currentPurchase.vendor,
          targetResourceType: "purchase",
          targetResourceId: currentPurchase._id,
          previousValue,
          newValue: {
            status: currentPurchase.status,
            revokedAt: currentPurchase.revokedAt,
          },
          response: currentPurchase,
        };
      },
    });

    return res.status(200).json({
      success: true,
      data: { purchase: purchaseResponse(purchaseUpdate) },
    });
  } catch (error) {
    if (Number.isInteger(error.statusCode) && error.statusCode >= 400) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }
    next(error);
  }
};
