import mongoose from "mongoose";

const commissionRuleSchema = new mongoose.Schema(
  {
    saleAffiliateRole: {
      type: String,
      enum: ["main_affiliate", "sub_affiliate", "third_party_affiliate"],
      required: true,
      index: true,
    },
    beneficiaryRole: {
      type: String,
      enum: ["main_affiliate", "sub_affiliate", "third_party_affiliate", "vendor", "platform"],
      required: true,
      index: true,
    },
    beneficiaryUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    beneficiaryAffiliate: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Affiliate",
      default: null,
    },
    percentage: {
      type: Number,
      required: true,
      min: 0,
      max: 100,
    },
    basis: {
      type: String,
      enum: ["unconfirmed", "gross", "net"],
      default: "unconfirmed",
      index: true,
    },
    effectiveAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    effectiveUntil: {
      type: Date,
      default: null,
    },
    enabledForPeriod: {
      type: Boolean,
    },
    isActive: {
      type: Boolean,
      default: false,
      index: true,
    },
    version: {
      type: Number,
      required: true,
      min: 1,
      default: 1,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true }
);

commissionRuleSchema.index(
  {
    saleAffiliateRole: 1,
    beneficiaryRole: 1,
    beneficiaryAffiliate: 1,
    beneficiaryUser: 1,
  },
  {
    unique: true,
    partialFilterExpression: { isActive: true },
  }
);
commissionRuleSchema.index(
  {
    saleAffiliateRole: 1,
    beneficiaryRole: 1,
    beneficiaryAffiliate: 1,
    beneficiaryUser: 1,
    version: 1,
  },
  { unique: true }
);
commissionRuleSchema.index({ isActive: 1, basis: 1, effectiveAt: -1 });

commissionRuleSchema.pre("save", function () {
  const percentageText = this.percentage.toFixed(2);
  if (Math.abs(this.percentage - Number(percentageText)) > 0.0001) {
    throw new mongoose.Error.ValidationError(
      "Commission percentage may use at most two decimal places."
    );
  }
  if (this.isActive && this.basis === "unconfirmed") {
    throw new mongoose.Error.ValidationError(
      "Commission basis must be confirmed before activating a rule."
    );
  }
  if (this.effectiveUntil && this.effectiveUntil <= this.effectiveAt) {
    throw new mongoose.Error.ValidationError(
      "Commission rule end date must follow its effective date."
    );
  }
});

const CommissionRule = mongoose.model("CommissionRule", commissionRuleSchema);

export default CommissionRule;
