import crypto from "node:crypto";
import multer from "multer";
import path from "node:path";
import mongoose from "mongoose";
import Product from "../models/product.model.js";
import Vendor from "../models/vendor.model.js";
import {
  uploadRequestSchema,
  attachStorageSchema,
} from "../validators/storage.validator.js";
import {
  createUploadUrl,
  createDownloadUrl,
  getStorageProvider,
  saveLocalObject,
  getLocalFilePath,
  getLocalObjectMetadata,
} from "../services/storage.service.js";

const SAFE_TYPES = {
  thumbnail: new Set(["image/jpeg", "image/png", "image/webp"]),
  digitalFile: new Set([
    "application/pdf",
    "application/zip",
    "application/x-zip-compressed",
  ]),
  courseMaterial: new Set([
    "application/pdf",
    "application/zip",
    "application/x-zip-compressed",
    "video/mp4",
  ]),
};

const SAFE_EXTENSIONS = {
  "image/jpeg": ["jpg", "jpeg"],
  "image/png": ["png"],
  "image/webp": ["webp"],
  "application/pdf": ["pdf"],
  "application/zip": ["zip"],
  "application/x-zip-compressed": ["zip"],
  "video/mp4": ["mp4"],
};

const maxUploadBytes = () => {
  const configured = Number.parseInt(process.env.MAX_UPLOAD_SIZE_MB, 10);
  const megabytes = Number.isFinite(configured) && configured > 0
    ? configured
    : 50;
  return megabytes * 1024 * 1024;
};

const multipartUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: maxUploadBytes(),
    files: 1,
  },
});

export const receiveLocalUpload = (req, res, next) => {
  multipartUpload.single("file")(req, res, (error) => {
    if (error) {
      return res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({
        success: false,
        message:
          error.code === "LIMIT_FILE_SIZE"
            ? "Uploaded file exceeds the allowed size."
            : "Invalid multipart upload.",
      });
    }
    next();
  });
};

const detectMimeFromBuffer = (buffer) => {
  if (!buffer?.length) return null;
  if (buffer.subarray(0, 4).equals(Buffer.from([0x25, 0x50, 0x44, 0x46]))) {
    return "application/pdf";
  }
  if (
    buffer.subarray(0, 8).equals(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    )
  ) {
    return "image/png";
  }
  if (
    buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))
  ) {
    return "image/jpeg";
  }
  if (
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  if (
    buffer.subarray(0, 2).equals(Buffer.from([0x50, 0x4b]))
  ) {
    return "application/zip";
  }
  if (
    buffer.subarray(4, 8).toString("ascii") === "ftyp"
  ) {
    return "video/mp4";
  }
  return null;
};

export const createProductUploadUrl = async (req, res, next) => {
  try {
    const parsed = uploadRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid upload request.",
        errors: parsed.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    const { purpose, fileName, mimeType, size, productId } = parsed.data;

    if (purpose === "thumbnail" && size > 5 * 1024 * 1024) {
      return res.status(400).json({
        success: false,
        message: "Thumbnail files may not exceed 5 MB.",
      });
    }

    if (!SAFE_TYPES[purpose].has(mimeType)) {
      return res.status(400).json({
        success: false,
        message: "This file type is not allowed.",
      });
    }

    const extension = fileName.split(".").pop()?.toLowerCase();
    if (!extension || !SAFE_EXTENSIONS[mimeType]?.includes(extension)) {
      return res.status(400).json({
        success: false,
        message: "File extension does not match the declared file type.",
      });
    }

    if (productId) {
      if (!mongoose.isValidObjectId(productId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid product ID.",
        });
      }

      const product = await Product.findById(productId).select(
        "vendor status digitalFile thumbnail courseMaterials"
      );
      if (!product || String(product.vendor) !== String(req.vendor._id)) {
        return res.status(404).json({
          success: false,
          message: "Product not found.",
        });
      }
      if (
        product.status === "approved" &&
        ((purpose === "digitalFile" && product.digitalFile?.key) ||
          (purpose === "thumbnail" && product.thumbnail?.key) ||
          (purpose === "courseMaterial" &&
            (product.courseMaterials?.length || 0) > 0))
      ) {
        return res.status(409).json({
          success: false,
          message:
            "Replace this approved product only after the product is submitted for review.",
        });
      }
    }

    const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
    const key = `vendors/${req.vendor._id}/${purpose}/${crypto.randomUUID()}-${safeName}`;

    if (getStorageProvider() === "local") {
      return res.status(200).json({
        success: true,
        data: {
          uploadUrl: "/api/products/uploads/local",
          method: "POST",
          expiresIn: null,
          fields: {
            purpose,
            productId: productId || null,
          },
          metadata: {
            purpose,
            fileName: safeName,
            mimeType,
            size,
          },
        },
      });
    }

    const uploadUrl = await createUploadUrl({
      key,
      contentType: mimeType,
      contentLength: size,
    });

    return res.status(200).json({
      success: true,
      data: {
        uploadUrl,
        key,
        expiresIn: 300,
        metadata: {
          purpose,
          fileName: safeName,
          mimeType,
          size,
        },
      },
    });
  } catch (error) {
    if (error.message === "Secure storage is not configured.") {
      return res.status(503).json({
        success: false,
        message: "Secure storage is not configured.",
      });
    }
    next(error);
  }
};

export const uploadLocalProductFile = async (req, res, next) => {
  try {
    if (getStorageProvider() !== "local") {
      return res.status(409).json({
        success: false,
        message: "Local upload endpoint is disabled while R2 is selected.",
      });
    }

    const purpose = req.body.purpose;
    const productId = req.body.productId;

    if (!["thumbnail", "digitalFile", "courseMaterial"].includes(purpose)) {
      return res.status(400).json({
        success: false,
        message: "Invalid upload purpose.",
      });
    }

    if (!mongoose.isValidObjectId(productId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid product ID.",
      });
    }

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "A file is required.",
      });
    }

    if (!SAFE_TYPES[purpose].has(req.file.mimetype)) {
      return res.status(400).json({
        success: false,
        message: "This file type is not allowed.",
      });
    }

    const detectedMime = detectMimeFromBuffer(req.file.buffer);
    if (!detectedMime || detectedMime !== req.file.mimetype) {
      return res.status(400).json({
        success: false,
        message: "File content does not match the declared MIME type.",
      });
    }

    const extension = path.extname(req.file.originalname).toLowerCase();
    if (!SAFE_EXTENSIONS[req.file.mimetype]?.includes(extension.replace(".", ""))) {
      return res.status(400).json({
        success: false,
        message: "File extension does not match the declared file type.",
      });
    }

    if (purpose === "thumbnail" && req.file.size > 5 * 1024 * 1024) {
      return res.status(400).json({
        success: false,
        message: "Thumbnail files may not exceed 5 MB.",
      });
    }

    const product = await Product.findById(productId);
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
    if (
      product.status === "approved" &&
      ((purpose === "digitalFile" && product.digitalFile?.key) ||
        (purpose === "thumbnail" && product.thumbnail?.key) ||
        (purpose === "courseMaterial" &&
          (product.courseMaterials?.length || 0) > 0))
    ) {
      return res.status(409).json({
        success: false,
        message:
          "Replace this approved product only after the product is submitted for review.",
      });
    }

    const saved = await saveLocalObject({
      vendorId: req.vendor._id,
      purpose,
      fileName: req.file.originalname,
      mimeType: req.file.mimetype,
      buffer: req.file.buffer,
    });

    if (purpose === "thumbnail" || purpose === "digitalFile") {
      product[purpose] = {
        provider: "local",
        ...saved,
      };
    } else if (purpose === "courseMaterial") {
      product.courseMaterials.push({
        provider: "local",
        ...saved,
      });
    }
    await product.save();

    return res.status(201).json({
      success: true,
      message: "File uploaded successfully.",
      data: {
        purpose,
        fileName: saved.fileName,
        mimeType: saved.mimeType,
        size: saved.size,
        key: saved.key,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const attachProductStorage = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid product ID.",
      });
    }

    const parsed = attachStorageSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid storage metadata.",
        errors: parsed.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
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
    if (
      product.status === "approved" &&
      ((parsed.data.purpose === "digitalFile" && product.digitalFile?.key) ||
        (parsed.data.purpose === "thumbnail" && product.thumbnail?.key) ||
        (parsed.data.purpose === "courseMaterial" &&
          (product.courseMaterials?.length || 0) > 0))
    ) {
      return res.status(409).json({
        success: false,
        message:
          "Replace this approved product only after the product is submitted for review.",
      });
    }

    const keyPrefix = `vendors/${req.vendor._id}/${parsed.data.purpose}/`;
    if (!parsed.data.key.startsWith(keyPrefix)) {
      return res.status(400).json({
        success: false,
        message: "The storage key is not authorized for this vendor and purpose.",
      });
    }

    if (parsed.data.purpose === "courseMaterial") {
      product.courseMaterials.push({
        provider: process.env.STORAGE_PROVIDER || "local",
        key: parsed.data.key,
        fileName: parsed.data.fileName,
        mimeType: parsed.data.mimeType,
        size: parsed.data.size,
      });
    } else {
      product[parsed.data.purpose] = {
        provider: process.env.STORAGE_PROVIDER || "local",
        key: parsed.data.key,
        fileName: parsed.data.fileName,
        mimeType: parsed.data.mimeType,
        size: parsed.data.size,
      };
    }
    await product.save();

    return res.status(200).json({
      success: true,
      message: "Product storage metadata saved.",
      data: {
        [parsed.data.purpose]: {
          fileName: parsed.data.fileName,
          mimeType: parsed.data.mimeType,
          size: parsed.data.size,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

export const createProductDownloadUrl = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid product ID.",
      });
    }

    const product = await Product.findById(req.params.id).select(
      "vendor digitalFile status"
    );

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found.",
      });
    }

    if (req.user.role === "vendor") {
      const vendor = await Vendor.findOne({ user: req.user._id }).select("_id");
      if (!vendor || String(product.vendor) !== String(vendor._id)) {
        return res.status(403).json({
          success: false,
          message: "You do not own this product.",
        });
      }
    } else if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "You are not allowed to download this product.",
      });
    }

    if (!product.digitalFile?.key) {
      return res.status(404).json({
        success: false,
        message: "Digital file is not available.",
      });
    }

    if (getStorageProvider() === "local") {
      try {
        await getLocalObjectMetadata({ key: product.digitalFile.key });
        const fullPath = getLocalFilePath({ key: product.digitalFile.key });
        const downloadName =
          product.digitalFile.fileName || "profitlink-product-file";
        return res.download(fullPath, downloadName);
      } catch (error) {
        if (error.code === "ENOENT" || error.message.includes("storage key")) {
          return res.status(404).json({
            success: false,
            message: "Stored file was not found.",
          });
        }
        throw error;
      }
    }

    const downloadUrl = await createDownloadUrl({
      key: product.digitalFile.key,
      expiresIn: 300,
    });

    return res.status(200).json({
      success: true,
      data: { downloadUrl, expiresIn: 300 },
    });
  } catch (error) {
    if (error.message === "Secure storage is not configured.") {
      return res.status(503).json({
        success: false,
        message: "Secure storage is not configured.",
      });
    }
    next(error);
  }
};
