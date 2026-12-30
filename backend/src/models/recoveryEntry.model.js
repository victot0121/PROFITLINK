import mongoose from "mongoose";

const recoveryEntrySchema = new mongoose.Schema(
  {
    recoveryReference: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      maxlength: 200,
      immutable: true,
    },
    exposure: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "RecoveryExposure",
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
        message: "Recovery amount must be a safe integer in kobo.",
      },
    },
    currency: { type: String, required: true, enum: ["NGN"], immutable: true },
    evidenceReference: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
      immutable: true,
    },
    recordedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    recordedAt: { type: Date, required: true, immutable: true },
    reason: { type: String, trim: true, maxlength: 1000, immutable: true },
  },
  { timestamps: true }
);

const rejectMutation = function () {
  throw new Error("Recovery entries are immutable.");
};
recoveryEntrySchema.pre("save", function () {
  if (!this.isNew && this.isModified()) {
    throw new Error("Recovery entries are immutable.");
  }
});
recoveryEntrySchema.pre("updateOne", rejectMutation);
recoveryEntrySchema.pre("updateMany", rejectMutation);
recoveryEntrySchema.pre("findOneAndUpdate", rejectMutation);
recoveryEntrySchema.pre("deleteOne", rejectMutation);
recoveryEntrySchema.pre("deleteMany", rejectMutation);
recoveryEntrySchema.pre("findOneAndDelete", rejectMutation);

const RecoveryEntry = mongoose.model("RecoveryEntry", recoveryEntrySchema);

export default RecoveryEntry;
