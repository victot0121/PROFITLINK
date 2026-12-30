import mongoose from "mongoose";
import Product from "../models/product.model.js";
import Vendor from "../models/vendor.model.js";
import Category from "../models/category.model.js";
import Purchase from "../models/purchase.model.js";
import { deleteStoredObject } from "../services/storage.service.js";
import { withAdminAuditTransaction } from "../services/admin-audit.service.js";
import {
  createProductSchema,
  updateProductSchema,
  productReviewSchema,
} from "../validators/product.validator.js";

const createSlug = (value) => {
  const base = value
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return `${base}-${Date.now().toString(36)}`;
};

const parsePagination = (query) => {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(
    100,
    Math.max(1, Number.parseInt(query.limit, 10) || 20)
  );

  return { page, limit, skip: (page - 1) * limit };
};

const formatZodErrors = (error) =>
  error.issues.map((issue) => ({
    field: issue.path.join("."),
    message: issue.message,
  }));

const sanitizePublicProduct = (product) => {
  const data = product.toObject ? product.toObject() : { ...product };
  data.digitalFile = undefined;
  data.courseMaterials = undefined;
  data.thumbnail = data.thumbnail
    ? {
        fileName: data.thumbnail.fileName,
        mimeType: data.thumbnail.mimeType,
        size: data.thumbnail.size,
      }
    : null;
  return data;
};

export const createProduct = async (req, res, next) => {
  try {
    const parsed = createProductSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid product details.",
        errors: formatZodErrors(parsed.error),
      });
    }

    let category;
    if (parsed.data.categoryId) {
      if (!mongoose.isValidObjectId(parsed.data.categoryId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid category ID.",
        });
      }
      category = await Category.findOne({
        _id: parsed.data.categoryId,
        isActive: true,
      });
    } else {
      category = await Category.findOne({
        name: parsed.data.category,
        isActive: true,
      }).collation({ locale: "en", strength: 2 });
    }

    if (!category) {
      return res.status(400).json({
        success: false,
        message: "The selected category is invalid or inactive.",
      });
    }

    const product = await Product.create({
      ...parsed.data,
      category: category.name,
      categoryRef: category._id,
      vendor: req.vendor._id,
      slug: createSlug(parsed.data.title),
      status: "pending",
      rejectionReason: "",
      reviewedBy: null,
      reviewedAt: null,
    });

    return res.status(201).json({
      success: true,
      message: "Product submitted for admin approval.",
      data: { product },
    });
  } catch (error) {
    next(error);
  }
};

export const getMyProducts = async (req, res, next) => {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const filter = { vendor: req.vendor._id };

    if (["draft", "pending", "approved", "rejected", "archived"].includes(req.query.status)) {
      filter.status = req.query.status;
    }

    const [products, total] = await Promise.all([
      Product.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
      Product.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        products,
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

export const getProductById = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid product ID.",
      });
    }

    const product = await Product.findById(req.params.id).populate(
      "vendor",
      "businessName status"
    );

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found.",
      });
    }

    const isAdmin = req.user?.role === "admin";
    let isOwner = false;
    if (req.user?.role === "vendor") {
      const vendor = await Vendor.findOne({ user: req.user._id }).select("_id");
      isOwner =
        vendor &&
        product.vendor &&
        String(product.vendor._id || product.vendor) === String(vendor._id);
    }

    if (product.status !== "approved" && !isAdmin && !isOwner) {
      return res.status(404).json({
        success: false,
        message: "Product not found.",
      });
    }

    const data = sanitizePublicProduct(product);

    return res.status(200).json({
      success: true,
      data: { product: data },
    });
  } catch (error) {
    next(error);
  }
};

export const updateProduct = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid product ID.",
      });
    }

    const parsed = updateProductSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid product details.",
        errors: formatZodErrors(parsed.error),
      });
    }

    const product = await Product.findById(req.params.id);

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found.",
      });
    }

    if (String(product.vendor) !== String(req.vendor._id)) {
      return res.status(403).json({
        success: false,
        message: "You do not own this product.",
      });
    }

    const historicalPurchase = await Purchase.exists({
      product: product._id,
      status: { $in: ["pending", "verified", "refunded", "revoked"] },
    });
    if (historicalPurchase) {
      product.status = "archived";
      product.rejectionReason = "";
      product.reviewedBy = null;
      product.reviewedAt = null;
      await product.save();
      return res.status(200).json({
        success: true,
        message: "Product archived to preserve existing purchase records.",
        data: { product },
      });
    }

    if (parsed.data.title) {
      parsed.data.slug = createSlug(parsed.data.title);
    }

    if (parsed.data.categoryId || parsed.data.category) {
      let category;
      if (parsed.data.categoryId) {
        if (!mongoose.isValidObjectId(parsed.data.categoryId)) {
          return res.status(400).json({
            success: false,
            message: "Invalid category ID.",
          });
        }
        category = await Category.findOne({
          _id: parsed.data.categoryId,
          isActive: true,
        });
      } else {
        category = await Category.findOne({
          name: parsed.data.category,
          isActive: true,
        }).collation({ locale: "en", strength: 2 });
      }

      if (!category) {
        return res.status(400).json({
          success: false,
          message: "The selected category is invalid or inactive.",
        });
      }

      parsed.data.category = category.name;
      parsed.data.categoryRef = category._id;
    }

    Object.assign(product, parsed.data);

    if (["approved", "rejected", "archived"].includes(product.status)) {
      product.status = "pending";
      product.rejectionReason = "";
      product.reviewedBy = null;
      product.reviewedAt = null;
    }

    await product.save();

    return res.status(200).json({
      success: true,
      message: "Product updated and submitted for review.",
      data: { product },
    });
  } catch (error) {
    next(error);
  }
};

export const deleteProduct = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid product ID.",
      });
    }

    const product = await Product.findById(req.params.id);

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found.",
      });
    }

    if (String(product.vendor) !== String(req.vendor._id)) {
      return res.status(403).json({
        success: false,
        message: "You do not own this product.",
      });
    }

    const storageObjects = [
      product.thumbnail,
      product.digitalFile,
      ...(product.courseMaterials || []),
    ].filter((item) => item?.key);

    for (const object of storageObjects) {
      await deleteStoredObject({
        key: object.key,
        provider: object.provider,
      }).catch(() => {});
    }

    await product.deleteOne();

    return res.status(200).json({
      success: true,
      message: "Product deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
};

export const getAllProducts = async (req, res, next) => {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const filter = { status: "approved" };

    if (req.query.category) {
      filter.category = req.query.category.trim();
    }

    if (req.query.productType) {
      if (
        ["ebook", "course", "video", "software", "template", "other"].includes(
          req.query.productType
        )
      ) {
        filter.productType = req.query.productType;
      } else {
        return res.status(400).json({
          success: false,
          message: "Invalid product type.",
        });
      }
    }

    const activeVendors = await Vendor.find({
      status: "approved",
    }).populate("user", "status");
    const activeVendorIds = activeVendors
      .filter((vendor) => vendor.user?.status === "active")
      .map((vendor) => vendor._id);
    filter.vendor = { $in: activeVendorIds };

    const [products, total] = await Promise.all([
      Product.find(filter)
        .populate("vendor", "businessName status")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      Product.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        products: products.map(sanitizePublicProduct),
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

export const getApprovedProducts = getAllProducts;

export const getAdminAllProducts = async (req, res, next) => {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const filter = {};

    if (
      ["draft", "pending", "approved", "rejected", "archived"].includes(
        req.query.status
      )
    ) {
      filter.status = req.query.status;
    }

    if (req.query.category) {
      filter.category = req.query.category.trim();
    }

    const [products, total] = await Promise.all([
      Product.find(filter)
        .populate("vendor", "businessName status")
        .populate("reviewedBy", "firstName lastName email")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      Product.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        products,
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

export const reviewProduct = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid product ID.",
      });
    }

    const parsed = productReviewSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid product review details.",
        errors: formatZodErrors(parsed.error),
      });
    }

    const product = await withAdminAuditTransaction({
      adminUserId: req.user._id,
      action: "product.reviewed",
      reason:
        parsed.data.rejectionReason ||
        `Product ${parsed.data.status} by administrator.`,
      mutate: async (session) => {
        const product = await Product.findById(req.params.id).session(session);
        if (!product) {
          const error = new Error("Product not found.");
          error.statusCode = 404;
          throw error;
        }
        if (product.status === "archived") {
          const error = new Error("Archived products cannot be reviewed.");
          error.statusCode = 409;
          throw error;
        }

        const previousValue = {
          status: product.status,
          rejectionReason: product.rejectionReason,
          reviewedBy: product.reviewedBy,
          reviewedAt: product.reviewedAt,
        };
        product.status = parsed.data.status;
        product.rejectionReason =
          parsed.data.status === "rejected"
            ? parsed.data.rejectionReason
            : "";
        product.reviewedBy = req.user._id;
        product.reviewedAt = new Date();
        await product.save({ session });
        return {
          targetVendor: product.vendor,
          targetResourceType: "product",
          targetResourceId: product._id,
          previousValue,
          newValue: {
            status: product.status,
            rejectionReason: product.rejectionReason,
            reviewedBy: product.reviewedBy,
            reviewedAt: product.reviewedAt,
          },
          response: product,
        };
      },
    });

    return res.status(200).json({
      success: true,
      message: `Product ${product.status} successfully.`,
      data: { product },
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
