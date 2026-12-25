import mongoose from "mongoose";

const referralVisitSchema = new mongoose.Schema(
  {
    affiliate: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Affiliate",
      required: true,
      index: true,
    },
    referralCode: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      index: true,
    },
    mainAffiliate: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Affiliate",
      default: null,
      index: true,
    },
    visitorId: {
      type: String,
      trim: true,
      maxlength: 128,
      default: null,
      index: true,
    },
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      default: null,
      index: true,
    },
    attributionStatus: {
      type: String,
      enum: ["visited", "attributed", "expired", "converted"],
      default: "visited",
      index: true,
    },
    metadata: {
      landingPath: { type: String, trim: true, maxlength: 500, default: null },
      userAgent: { type: String, trim: true, maxlength: 500, default: null },
    },
  },
  { timestamps: true }
);

referralVisitSchema.index({ affiliate: 1, createdAt: -1 });
referralVisitSchema.index({ visitorId: 1, createdAt: -1 });
referralVisitSchema.index({ referralCode: 1, createdAt: -1 });

const ReferralVisit = mongoose.model("ReferralVisit", referralVisitSchema);

export default ReferralVisit;
