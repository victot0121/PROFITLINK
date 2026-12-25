import mongoose from "mongoose";

const purchaseSchema = new mongoose.Schema(
  {
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      required: true,
      index: true,
    },
    vendor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Vendor",
      required: true,
      index: true,
    },
    amount: {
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
      default: "NGN",
    },
    status: {
      type: String,
      enum: ["pending", "verified", "failed", "refunded", "revoked"],
      default: "pending",
      index: true,
    },
    paymentReference: {
      type: String,
      trim: true,
      maxlength: 255,
      default: null,
    },
    verifiedAt: {
      type: Date,
      default: null,
    },
    refundedAt: {
      type: Date,
      default: null,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
    refundedAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    refundStatus: {
      type: String,
      enum: ["none", "partial", "full"],
      default: "none",
      index: true,
    },
    downloadCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    downloadLimit: {
      type: Number,
      required: true,
      min: 1,
      max: 100,
      default: 5,
    },
    attribution: {
      affiliate: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Affiliate",
        default: null,
        index: true,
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
      },
      subAffiliate: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Affiliate",
        default: null,
      },
      referralVisit: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "ReferralVisit",
        default: null,
      },
      attributionTokenIssuedAt: {
        type: Date,
        default: null,
      },
      attributedAt: {
        type: Date,
        default: null,
      },
      immutable: {
        type: Boolean,
        default: false,
      },
    },
  },
  { timestamps: true }
);

purchaseSchema.index(
  { customer: 1, product: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: ["pending", "verified"] },
    },
  }
);
purchaseSchema.index({ customer: 1, createdAt: -1 });
purchaseSchema.index({ status: 1, createdAt: -1 });
purchaseSchema.index({ "attribution.affiliate": 1, status: 1, createdAt: -1 });
purchaseSchema.pre("save", function () {
  if (!this.isNew && this.isModified("attribution")) {
    throw new mongoose.Error.ValidationError(
      "Purchase referral attribution cannot be changed after creation."
    );
  }
});

const blockAttributionUpdate = function () {
  const update = this.getUpdate() || {};
  const paths = [
    "attribution",
    "attribution.affiliate",
    "attribution.sponsorRoleSnapshot",
    "attribution.mainAffiliate",
    "attribution.subAffiliate",
    "attribution.referralVisit",
    "attribution.attributionTokenIssuedAt",
    "attribution.attributedAt",
    "attribution.immutable",
  ];

  const keys = {
    ...update.$set,
    ...update.$unset,
  };
  if (paths.some((path) => Object.prototype.hasOwnProperty.call(keys, path))) {
    throw new mongoose.Error.ValidationError(
      "Purchase referral attribution cannot be changed after creation."
    );
  }
};

purchaseSchema.pre("updateOne", blockAttributionUpdate);
purchaseSchema.pre("findOneAndUpdate", blockAttributionUpdate);
purchaseSchema.pre("updateMany", blockAttributionUpdate);

const Purchase = mongoose.model("Purchase", purchaseSchema);

export default Purchase;
