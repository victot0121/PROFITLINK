import mongoose from "mongoose";

const vendorEarningSchema = new mongoose.Schema(
  {
    vendor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Vendor",
      required: true,
      immutable: true,
      index: true,
    },
    purchase: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Purchase",
      required: true,
      immutable: true,
      index: true,
    },
    transaction: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Transaction",
      required: true,
      immutable: true,
      index: true,
    },
    kind: {
      type: String,
      enum: ["sale_gross", "refund_reversal"],
      required: true,
      immutable: true,
      index: true,
    },
    amountKobo: {
      type: Number,
      required: true,
      min: 1,
      immutable: true,
      validate: {
        validator: Number.isSafeInteger,
        message: "Vendor earning amount must be a safe integer in kobo.",
      },
    },
    currency: {
      type: String,
      required: true,
      enum: ["NGN"],
      immutable: true,
    },
    idempotencyKey: {
      type: String,
      required: true,
      unique: true,
      immutable: true,
      trim: true,
    },
    reverses: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "VendorEarning",
      default: null,
      immutable: true,
    },
    reason: {
      type: String,
      trim: true,
      maxlength: 250,
      default: "",
      immutable: true,
    },
  },
  { timestamps: true }
);

vendorEarningSchema.index({ vendor: 1, kind: 1, createdAt: -1 });
vendorEarningSchema.index(
  { transaction: 1, kind: 1 },
  { unique: true, partialFilterExpression: { kind: "sale_gross" } }
);
vendorEarningSchema.index({ purchase: 1, kind: 1 });

const rejectLedgerMutation = function () {
  throw new Error("Vendor earning ledger entries are immutable.");
};
vendorEarningSchema.pre("save", function () {
  if (!this.isNew && this.isModified()) {
    throw new Error("Vendor earning ledger entries are immutable.");
  }
});
vendorEarningSchema.pre("updateOne", rejectLedgerMutation);
vendorEarningSchema.pre("findOneAndUpdate", rejectLedgerMutation);
vendorEarningSchema.pre("updateMany", rejectLedgerMutation);
vendorEarningSchema.pre("deleteOne", rejectLedgerMutation);
vendorEarningSchema.pre("deleteMany", rejectLedgerMutation);
vendorEarningSchema.pre("findOneAndDelete", rejectLedgerMutation);

const VendorEarning = mongoose.model("VendorEarning", vendorEarningSchema);

export default VendorEarning;
