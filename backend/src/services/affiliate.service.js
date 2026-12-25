import crypto from "node:crypto";
import Affiliate from "../models/affiliate.model.js";

export const generateReferralCode = async (role) => {
  const prefix =
    role === "main_affiliate"
      ? "MAIN"
      : role === "sub_affiliate"
        ? "SUB"
        : "THIRD";

  for (let attempt = 0; attempt < 10; attempt += 1) {
    const suffix = crypto.randomBytes(5).toString("hex").toUpperCase();
    const code = `${prefix}-${suffix}`;
    const existing = await Affiliate.exists({ referralCode: code });
    if (!existing) return code;
  }

  throw new Error("Unable to generate a unique referral code.");
};

export const calculateIndependenceEligibility = (role, successfulSalesCount) => {
  if (!["sub_affiliate", "third_party_affiliate"].includes(role)) {
    return false;
  }
  const threshold =
    role === "sub_affiliate"
      ? 50
      : 40;
  return Number.isInteger(successfulSalesCount) &&
    successfulSalesCount >= threshold;
};
