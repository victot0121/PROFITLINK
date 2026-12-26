import mongoose from "mongoose";

const vendorSettlementAccountSchema = new mongoose.Schema(
  {
    vendor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Vendor",
      required: true,
      unique: true,
      index: true,
    },
    lockVersion: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

const VendorSettlementAccount = mongoose.model(
  "VendorSettlementAccount",
  vendorSettlementAccountSchema
);

export default VendorSettlementAccount;
