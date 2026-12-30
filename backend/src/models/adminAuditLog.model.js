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
    targetResourceType: {
      type: String,
      enum: [
        "purchase",
        "product",
        "commission_rule",
        "withdrawal",
        "vendor_settlement",
        "recovery_exposure",
        "refund",
      ],
      default: null,
      immutable: true,
    },
    targetResourceId: {
      type: mongoose.Schema.Types.ObjectId,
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
        "purchase.refund_confirmed",
        "purchase.revoked",
        "product.reviewed",
        "commission_rule.created",
        "commission_rule.version_created",
        "withdrawal.status_changed",
        "vendor_settlement.status_changed",
        "recovery.approved",
        "recovery.recorded",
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
  if (!this.targetUser && !(this.targetResourceType && this.targetResourceId)) {
    this.invalidate(
      "targetResourceId",
      "A target user or target resource is required."
    );
  }
});

adminAuditLogSchema.index({ targetUser: 1, createdAt: -1 });
adminAuditLogSchema.index({ targetAffiliate: 1, createdAt: -1 });
adminAuditLogSchema.index({ targetVendor: 1, createdAt: -1 });
adminAuditLogSchema.index({ action: 1, createdAt: -1 });

const AdminAuditLog = mongoose.model("AdminAuditLog", adminAuditLogSchema);

export default AdminAuditLog;
