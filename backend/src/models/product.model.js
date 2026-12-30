import mongoose from "mongoose";
import { isRepresentableKoboAmount } from "../utils/financial-amount.js";

const storageReferenceSchema = new mongoose.Schema(
  {
    provider: { type: String, trim: true, maxlength: 50, default: "" },
    key: { type: String, trim: true, maxlength: 500, required: true },
    fileName: { type: String, trim: true, maxlength: 255, default: "" },
    mimeType: { type: String, trim: true, maxlength: 100, default: "" },
    size: { type: Number, min: 0, default: null },
  },
  { _id: false }
);

const productSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, "Product title is required"],
      trim: true,
      minlength: 3,
      maxlength: 150,
    },
    slug: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 180,
      unique: true,
      index: true,
    },
    description: {
      type: String,
      required: [true, "Product description is required"],
      trim: true,
      minlength: 20,
      maxlength: 10000,
    },
    shortDescription: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },
    price: {
      type: Number,
      required: [true, "Product price is required"],
      min: [0, "Product price cannot be negative"],
      validate: {
        validator: isRepresentableKoboAmount,
        message: "Product price must be representable as integer kobo.",
      },
    },
    category: {
      type: String,
      required: [true, "Product category is required"],
      trim: true,
      maxlength: 100,
      index: true,
    },
    categoryRef: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Category",
      default: null,
      index: true,
    },
    vendor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Vendor",
      required: true,
      index: true,
    },
    productType: {
      type: String,
      enum: ["ebook", "course", "video", "software", "template", "other"],
      required: true,
      index: true,
    },
    thumbnail: {
      type: storageReferenceSchema,
      default: null,
    },
    digitalFile: {
      type: storageReferenceSchema,
      default: null,
    },
    courseMaterials: {
      type: [storageReferenceSchema],
      default: [],
    },
    videoUrl: {
      type: String,
      trim: true,
      maxlength: 2048,
      default: "",
    },
    status: {
      type: String,
      enum: ["draft", "pending", "approved", "rejected", "archived"],
      default: "pending",
      index: true,
    },
    rejectionReason: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

productSchema.index({ status: 1, createdAt: -1 });
productSchema.index({ vendor: 1, status: 1, createdAt: -1 });

const Product = mongoose.model("Product", productSchema);

export default Product;
