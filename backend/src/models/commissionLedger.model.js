import mongoose from "mongoose";

const commissionLedgerSchema = new mongoose.Schema(
  {
    ledgerReference: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    attributedSale: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AttributedSale",
      required: true,
      index: true,
    },
    purchase: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Purchase",
      required: true,
      index: true,
    },
    transaction: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Transaction",
      required: true,
      index: true,
    },
    beneficiaryUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    beneficiaryAffiliate: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Affiliate",
      default: null,
      index: true,
    },
    beneficiaryRole: {
      type: String,
      enum: ["main_affiliate", "sub_affiliate", "third_party_affiliate", "vendor", "platform"],
      required: true,
      index: true,
    },
    commissionRule: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CommissionRule",
      required: true,
      index: true,
    },
    ruleVersion: {
      type: Number,
      required: true,
      min: 1,
    },
    saleAmount: {
      type: Number,
      required: true,
      min: 0,
    },
    commissionPercentage: {
      type: Number,
      required: true,
      min: 0,
      max: 100,
    },
    commissionAmount: {
      type: Number,
      required: true,
      min: 0,
    },
    currency: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      maxlength: 10,
    },
    status: {
      type: String,
      enum: ["pending", "approved", "available", "processing", "paid", "reversed", "cancelled", "failed"],
      default: "pending",
      index: true,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },
    reversalReference: {
      type: String,
      trim: true,
      maxlength: 100,
      default: null,
    },
    withdrawalLockVersion: {
      type: Number,
      default: 0,
      min: 0,
      select: false,
    },
  },
  { timestamps: true }
);

commissionLedgerSchema.index(
  {
    attributedSale: 1,
    beneficiaryUser: 1,
    beneficiaryRole: 1,
    commissionRule: 1,
  },
  { unique: true }
);
commissionLedgerSchema.index({ beneficiaryUser: 1, status: 1, createdAt: -1 });
commissionLedgerSchema.index({ attributedSale: 1, status: 1 });

const CommissionLedger = mongoose.model("CommissionLedger", commissionLedgerSchema);

export default CommissionLedger;
