import mongoose from "mongoose";

const refundRecordSchema = new mongoose.Schema(
  {
    providerRefundReference: {
      type: String,
      required: true,
      trim: true,
      immutable: true,
      maxlength: 200,
      unique: true,
    },
    providerReference: {
      type: String,
      required: true,
      trim: true,
      immutable: true,
      maxlength: 255,
      index: true,
    },
    transaction: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Transaction",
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
    amountKobo: {
      type: Number,
      required: true,
      min: 1,
      immutable: true,
      validate: {
        validator: Number.isSafeInteger,
        message: "Refund amount must be a safe integer in kobo.",
      },
    },
    currency: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      maxlength: 10,
      immutable: true,
    },
    processedAt: { type: Date, required: true, immutable: true },
    source: {
      type: String,
      required: true,
      enum: ["paystack_webhook", "admin_confirmation"],
      immutable: true,
    },
    confirmedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      immutable: true,
    },
    confirmedAt: { type: Date, default: null, immutable: true },
    evidenceReference: {
      type: String,
      trim: true,
      maxlength: 200,
      default: null,
      immutable: true,
    },
  },
  { timestamps: true }
);

const rejectMutation = function () {
  throw new Error("Refund records are immutable.");
};
refundRecordSchema.pre("save", function () {
  if (!this.isNew && this.isModified()) {
    throw new Error("Refund records are immutable.");
  }
});
refundRecordSchema.pre("updateOne", rejectMutation);
refundRecordSchema.pre("updateMany", rejectMutation);
refundRecordSchema.pre("findOneAndUpdate", rejectMutation);
refundRecordSchema.pre("deleteOne", rejectMutation);
refundRecordSchema.pre("deleteMany", rejectMutation);
refundRecordSchema.pre("findOneAndDelete", rejectMutation);

const RefundRecord = mongoose.model("RefundRecord", refundRecordSchema);

export default RefundRecord;
