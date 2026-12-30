import mongoose from "mongoose";

const beneficiarySnapshotSchema = new mongoose.Schema(
  {
    bankName: { type: String, required: true },
    bankCode: { type: String, required: true },
    accountName: { type: String, required: true },
    accountLastFour: { type: String, required: true },
  },
  { _id: false }
);

const allocationSchema = new mongoose.Schema(
  {
    commissionLedger: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CommissionLedger",
      required: true,
    },
    amountKobo: { type: Number, required: true, min: 1 },
  },
  { _id: false }
);

const withdrawalSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    affiliate: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Affiliate",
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
        message: "Withdrawal amount must be a safe integer in kobo.",
      },
    },
    currency: {
      type: String,
      required: true,
      enum: ["NGN"],
      default: "NGN",
    },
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
    bankBeneficiary: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "BankBeneficiary",
      required: true,
    },
    beneficiarySnapshot: {
      type: beneficiarySnapshotSchema,
      required: true,
    },
    allocations: {
      type: [allocationSchema],
      required: true,
      validate: {
        validator: (allocations) => allocations.length > 0,
        message: "A withdrawal must reserve commission ledger entries.",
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

withdrawalSchema.index(
  { user: 1, idempotencyKey: 1 },
  { unique: true }
);
withdrawalSchema.index({ user: 1, createdAt: -1 });
withdrawalSchema.index({ affiliate: 1, createdAt: -1 });
withdrawalSchema.index({ status: 1, createdAt: -1 });
withdrawalSchema.index(
  { payoutReference: 1 },
  { unique: true, partialFilterExpression: { payoutReference: { $type: "string" } } }
);

const Withdrawal = mongoose.model("Withdrawal", withdrawalSchema);

export default Withdrawal;
