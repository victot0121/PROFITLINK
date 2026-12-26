import mongoose from "mongoose";

const refreshTokenSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    session: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "UserSession",
      required: true,
      immutable: true,
    },
    familyId: { type: String, required: true, immutable: true },
    tokenHash: { type: String, required: true, unique: true, select: false },
    status: {
      type: String,
      enum: ["active", "rotated", "revoked"],
      default: "active",
    },
    expiresAt: { type: Date, required: true, immutable: true },
    usedAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

refreshTokenSchema.index({ session: 1, status: 1 });
refreshTokenSchema.index({ familyId: 1, status: 1 });

const RefreshToken = mongoose.model("RefreshToken", refreshTokenSchema);

export default RefreshToken;
