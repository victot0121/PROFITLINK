import mongoose from "mongoose";

const attributedSaleSchema = new mongoose.Schema(
  {
    purchase: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Purchase",
      required: true,
      unique: true,
      index: true,
    },
    transaction: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Transaction",
      required: true,
      index: true,
    },
    affiliate: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Affiliate",
      required: true,
      index: true,
    },
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    directRole: {
      type: String,
      enum: ["main_affiliate", "sub_affiliate", "third_party_affiliate"],
      required: true,
    },
    sponsorRoleSnapshot: {
      type: String,
      enum: ["main_affiliate", "sub_affiliate", "third_party_affiliate", null],
      default: null,
    },
    mainAffiliate: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Affiliate",
      default: null,
      index: true,
    },
    subAffiliate: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Affiliate",
      default: null,
      index: true,
    },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, required: true, trim: true, uppercase: true },
    status: {
      type: String,
      enum: ["successful", "refunded", "revoked", "reversed"],
      default: "successful",
      index: true,
    },
    verifiedAt: { type: Date, required: true, immutable: true },
    reversedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

attributedSaleSchema.index({ affiliate: 1, status: 1, verifiedAt: -1 });
attributedSaleSchema.index({ customer: 1, status: 1, verifiedAt: -1 });

const AttributedSale = mongoose.model("AttributedSale", attributedSaleSchema);

export default AttributedSale;
