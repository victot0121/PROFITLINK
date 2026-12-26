import mongoose from "mongoose";

const userSessionSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    familyId: {
      type: String,
      required: true,
      unique: true,
      immutable: true,
    },
    currentRefreshToken: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "RefreshToken",
      default: null,
      select: false,
    },
    expiresAt: { type: Date, required: true, immutable: true },
    lastUsedAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    revocationReason: {
      type: String,
      enum: [
        "logout",
        "logout_all",
        "password_reset",
        "password_change",
        "account_suspended",
        "admin_revocation",
        "refresh_reuse",
        "expired",
      ],
      default: null,
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

userSessionSchema.index({ user: 1, revokedAt: 1, expiresAt: 1 });

const UserSession = mongoose.model("UserSession", userSessionSchema);

export default UserSession;
