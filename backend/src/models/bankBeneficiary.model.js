import mongoose from "mongoose";

const bankBeneficiarySchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
      index: true,
    },
    bankName: { type: String, required: true, trim: true, maxlength: 100 },
    bankCode: { type: String, required: true, trim: true, maxlength: 20 },
    accountName: { type: String, required: true, trim: true, maxlength: 150 },
    accountNumberEncrypted: { type: String, required: true, select: false },
    encryptionIV: { type: String, required: true, select: false },
    encryptionAuthTag: { type: String, required: true, select: false },
    encryptionVersion: { type: Number, required: true, default: 1, select: false },
    accountLastFour: { type: String, required: true, minlength: 4, maxlength: 4 },
    paystackRecipientCode: {
      type: String,
      default: null,
      select: false,
      trim: true,
    },
    verifiedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

const BankBeneficiary = mongoose.model(
  "BankBeneficiary",
  bankBeneficiarySchema
);

export default BankBeneficiary;
