import mongoose from "mongoose";

const affiliateSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
      index: true,
    },
    role: {
      type: String,
      enum: ["main_affiliate", "sub_affiliate", "third_party_affiliate"],
      required: true,
      index: true,
    },
    referralCode: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      uppercase: true,
      maxlength: 32,
      index: true,
    },
    sponsor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Affiliate",
      default: null,
      index: true,
    },
    mainAffiliate: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Affiliate",
      default: null,
      index: true,
    },
    status: {
      type: String,
      enum: ["pending", "approved", "rejected", "suspended"],
      default: "pending",
      index: true,
    },
    registeredAt: {
      type: Date,
      default: Date.now,
      immutable: true,
    },
    approvedAt: {
      type: Date,
      default: null,
    },
    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    successfulSalesCount: {
      type: Number,
      default: 0,
      min: 0,
      select: false,
    },
    independenceStatus: {
      type: String,
      enum: ["not_requested", "eligible", "pending", "approved", "rejected"],
      default: "not_requested",
    },
    independenceEligible: {
      type: Boolean,
      default: false,
    },
    isIndependent: {
      type: Boolean,
      default: false,
    },
    independenceApprovedAt: {
      type: Date,
      default: null,
    },
    independenceApprovedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true }
);

affiliateSchema.index({ role: 1, status: 1 });
affiliateSchema.index({ sponsor: 1, status: 1 });
affiliateSchema.index({ mainAffiliate: 1, status: 1 });
affiliateSchema.index({ independenceEligible: 1, role: 1 });

const Affiliate = mongoose.model("Affiliate", affiliateSchema);

export default Affiliate;
