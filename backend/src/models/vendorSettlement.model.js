import mongoose from "mongoose";

const allocationSchema = new mongoose.Schema(
  {
    vendorEarning: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "VendorEarning",
      required: true,
      immutable: true,
    },
    amountKobo: {
      type: Number,
      required: true,
      min: 1,
      immutable: true,
      validate: {
        validator: Number.isSafeInteger,
        message: "Settlement allocation must be a safe integer in kobo.",
      },
    },
  },
  { _id: false }
);

const vendorSettlementSchema = new mongoose.Schema(
  {
    vendor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Vendor",
      required: true,
      index: true,
    },
    reference: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      maxlength: 100,
    },
    idempotencyKey: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    amountKobo: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: "Settlement amount must be a safe integer in kobo.",
      },
    },
    currency: { type: String, required: true, enum: ["NGN"], default: "NGN" },
    status: {
      type: String,
      enum: [
        "pending",
        "approved",
        "processing",
        "paid",
        "rejected",
        "failed",
        "cancelled",
      ],
      default: "pending",
      index: true,
    },
    allocations: {
      type: [allocationSchema],
      required: true,
      validate: {
        validator: (allocations) => allocations.length > 0,
        message: "A settlement must reserve vendor earnings.",
      },
    },
    reviewer: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    reviewNotes: { type: String, trim: true, maxlength: 1000, default: "" },
    rejectionReason: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: null,
    },
    payoutReference: {
      type: String,
      trim: true,
      maxlength: 150,
      default: undefined,
    },
    paymentDate: { type: Date, default: null },
    evidenceReference: {
      type: String,
      trim: true,
      maxlength: 200,
      default: null,
    },
    paidConfirmedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    approvedAt: { type: Date, default: null },
    processingAt: { type: Date, default: null },
    paidAt: { type: Date, default: null },
    failedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

vendorSettlementSchema.index(
  { vendor: 1, idempotencyKey: 1 },
  { unique: true }
);
vendorSettlementSchema.index({ vendor: 1, createdAt: -1 });
vendorSettlementSchema.index({ status: 1, createdAt: -1 });
vendorSettlementSchema.index(
  { payoutReference: 1 },
  {
    unique: true,
    partialFilterExpression: { payoutReference: { $type: "string" } },
  }
);

const VendorSettlement = mongoose.model(
  "VendorSettlement",
  vendorSettlementSchema
);

export default VendorSettlement;
