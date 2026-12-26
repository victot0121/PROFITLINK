import mongoose from "mongoose";

const withdrawalAccountSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },
    lockVersion: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

const WithdrawalAccount = mongoose.model(
  "WithdrawalAccount",
  withdrawalAccountSchema
);

export default WithdrawalAccount;
