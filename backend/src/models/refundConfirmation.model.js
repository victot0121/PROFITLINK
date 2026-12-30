import mongoose from "mongoose";

const refundConfirmationSchema = new mongoose.Schema(
  {
    providerRefundReference: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      maxlength: 200,
      immutable: true,
    },
    refund: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "RefundRecord",
      required: true,
      immutable: true,
      index: true,
    },
    transaction: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Transaction",
      required: true,
      immutable: true,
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
    confirmedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    confirmedAt: { type: Date, required: true, immutable: true },
    evidenceReference: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
      immutable: true,
    },
    reason: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000,
      immutable: true,
    },
  },
  { timestamps: true }
);

const rejectMutation = function () {
  throw new Error("Refund confirmations are immutable.");
};
refundConfirmationSchema.pre("save", function () {
  if (!this.isNew && this.isModified()) {
    throw new Error("Refund confirmations are immutable.");
  }
});
refundConfirmationSchema.pre("updateOne", rejectMutation);
refundConfirmationSchema.pre("updateMany", rejectMutation);
refundConfirmationSchema.pre("findOneAndUpdate", rejectMutation);
refundConfirmationSchema.pre("deleteOne", rejectMutation);
refundConfirmationSchema.pre("deleteMany", rejectMutation);
refundConfirmationSchema.pre("findOneAndDelete", rejectMutation);

const RefundConfirmation = mongoose.model(
  "RefundConfirmation",
  refundConfirmationSchema
);

export default RefundConfirmation;
