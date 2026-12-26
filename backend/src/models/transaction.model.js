import mongoose from "mongoose";

const transactionSchema = new mongoose.Schema(
  {
    customer: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    purchase: { type: mongoose.Schema.Types.ObjectId, ref: "Purchase", required: true },
    product: { type: mongoose.Schema.Types.ObjectId, ref: "Product", required: true, index: true },
    vendor: { type: mongoose.Schema.Types.ObjectId, ref: "Vendor", required: true, index: true },
    provider: { type: String, enum: ["paystack"], default: "paystack", index: true },
    providerReference: { type: String, required: true, trim: true, unique: true, index: true },
    providerTransactionId: { type: String, trim: true, default: null },
    amount: { type: Number, required: true, min: 1 },
    currency: { type: String, required: true, trim: true, uppercase: true, maxlength: 10 },
    status: { type: String, enum: ["pending", "success", "failed", "abandoned", "refunded"], default: "pending", index: true },
    channel: { type: String, trim: true, maxlength: 50, default: null },
    authorizationUrl: { type: String, trim: true, maxlength: 2048, default: null },
    accessCode: { type: String, trim: true, maxlength: 255, default: null },
    gatewayResponse: { type: String, trim: true, maxlength: 1000, default: null },
    paidAt: { type: Date, default: null },
    verifiedAt: { type: Date, default: null },
    failureReason: { type: String, trim: true, maxlength: 1000, default: null },
    refundedAmount: { type: Number, default: 0, min: 0 },
    processedRefundIds: {
      type: [String],
      default: [],
      select: false,
    },
    refundStatus: {
      type: String,
      enum: ["none", "partial", "full"],
      default: "none",
      index: true,
    },
  },
  { timestamps: true }
);

transactionSchema.index({ customer: 1, createdAt: -1 });
transactionSchema.index({ purchase: 1, status: 1, createdAt: -1 });
transactionSchema.index(
  { purchase: 1 },
  {
    unique: true,
    partialFilterExpression: { status: "pending" },
  }
);

const Transaction = mongoose.model("Transaction", transactionSchema);

export default Transaction;
