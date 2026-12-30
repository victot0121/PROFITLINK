import mongoose from "mongoose";

const recoveryExposureSchema = new mongoose.Schema(
  {
    idempotencyKey: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      immutable: true,
      maxlength: 200,
    },
    purchase: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Purchase",
      required: true,
      immutable: true,
      index: true,
    },
    refund: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "RefundRecord",
      required: true,
      immutable: true,
      index: true,
    },
    attributedSale: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AttributedSale",
      default: null,
      immutable: true,
      index: true,
    },
    payoutType: {
      type: String,
      enum: ["withdrawal", "vendor_settlement"],
      required: true,
      immutable: true,
    },
    payout: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      immutable: true,
      index: true,
    },
    beneficiaryUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
      index: true,
    },
    vendor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Vendor",
      default: null,
      immutable: true,
      index: true,
    },
    exposureKobo: {
      type: Number,
      required: true,
      min: 1,
      immutable: true,
      validate: {
        validator: Number.isSafeInteger,
        message: "Recovery exposure must be a safe integer in kobo.",
      },
    },
    recoveredKobo: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: "Recovered amount must be a safe integer in kobo.",
      },
    },
    currency: {
      type: String,
      required: true,
      enum: ["NGN"],
      immutable: true,
    },
    status: {
      type: String,
      enum: ["pending_review", "approved", "closed"],
      default: "pending_review",
      index: true,
    },
    reviewer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    reviewedAt: { type: Date, default: null },
    reviewReason: { type: String, trim: true, maxlength: 1000, default: "" },
    lockVersion: { type: Number, default: 0, min: 0, select: false },
  },
  { timestamps: true }
);

recoveryExposureSchema.index({ status: 1, createdAt: -1 });
recoveryExposureSchema.index({ beneficiaryUser: 1, status: 1, createdAt: -1 });

const RecoveryExposure = mongoose.model(
  "RecoveryExposure",
  recoveryExposureSchema
);

export default RecoveryExposure;
