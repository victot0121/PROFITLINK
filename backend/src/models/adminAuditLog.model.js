import mongoose from "mongoose";

const adminAuditLogSchema = new mongoose.Schema(
  {
    adminUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      immutable: true,
    },
    actorUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      immutable: true,
    },
    targetUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    targetAffiliate: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Affiliate",
      default: null,
      immutable: true,
    },
    targetVendor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Vendor",
      default: null,
      immutable: true,
    },
    action: {
      type: String,
      enum: [
        "user.suspended",
        "user.reactivated",
        "affiliate.status_changed",
        "affiliate.independence_changed",
        "vendor.status_changed",
        "auth.email_verified",
        "auth.password_reset",
        "auth.password_changed",
        "auth.sessions_revoked",
      ],
      required: true,
      immutable: true,
    },
    previousValue: {
      type: mongoose.Schema.Types.Mixed,
      required: true,
      immutable: true,
    },
    newValue: {
      type: mongoose.Schema.Types.Mixed,
      required: true,
      immutable: true,
    },
    reason: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
      immutable: true,
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

adminAuditLogSchema.pre("validate", function () {
  if (!this.adminUser && !this.actorUser) {
    this.invalidate("actorUser", "An administrator or user actor is required.");
  }
});

adminAuditLogSchema.index({ targetUser: 1, createdAt: -1 });
adminAuditLogSchema.index({ targetAffiliate: 1, createdAt: -1 });
adminAuditLogSchema.index({ targetVendor: 1, createdAt: -1 });
adminAuditLogSchema.index({ action: 1, createdAt: -1 });

const AdminAuditLog = mongoose.model("AdminAuditLog", adminAuditLogSchema);

export default AdminAuditLog;
