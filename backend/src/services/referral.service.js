import crypto from "node:crypto";
import Affiliate from "../models/affiliate.model.js";

const getSecret = () => {
  const secret = process.env.REFERRAL_ATTRIBUTION_SECRET?.trim();
  if (!secret) {
    throw new Error("Referral attribution secret is not configured.");
  }
  return secret;
};

const base64UrlEncode = (value) =>
  Buffer.from(value).toString("base64url");

const base64UrlDecode = (value) => {
  try {
    return Buffer.from(value, "base64url").toString("utf8");
  } catch {
    return "";
  }
};

const timingSafeHexEqual = (left, right) => {
  const leftBuffer = Buffer.from(left, "hex");
  const rightBuffer = Buffer.from(right, "hex");
  return (
    leftBuffer.length === rightBuffer.length &&
    crypto.timingSafeEqual(leftBuffer, rightBuffer)
  );
};

export const createReferralAttributionToken = async ({
  affiliate,
  referralVisit,
  expiresInSeconds = 60 * 60 * 24 * 30,
}) => {
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    affiliateId: String(affiliate._id),
    role: affiliate.role,
    sponsorRoleSnapshot:
      affiliate.role === "third_party_affiliate"
        ? "sub_affiliate"
        : affiliate.role === "sub_affiliate"
          ? "main_affiliate"
          : null,
    mainAffiliateId: affiliate.mainAffiliate
      ? String(affiliate.mainAffiliate)
      : affiliate.role === "main_affiliate"
        ? String(affiliate._id)
        : null,
    subAffiliateId:
      affiliate.role === "third_party_affiliate"
        ? String(affiliate._id)
        : null,
    referralVisitId: referralVisit ? String(referralVisit._id) : null,
    iat: now,
    exp: now + expiresInSeconds,
  };

  const encoded = base64UrlEncode(JSON.stringify(payload));
  const signature = crypto
    .createHmac("sha256", getSecret())
    .update(encoded)
    .digest("hex");
  return `${encoded}.${signature}`;
};

export const verifyReferralAttributionToken = async (token) => {
  if (typeof token !== "string" || token.length > 4096) {
    throw new Error("Invalid attribution token.");
  }

  const parts = token.split(".");
  if (parts.length !== 2) {
    throw new Error("Invalid attribution token.");
  }

  const [encoded, suppliedSignature] = parts;
  const expectedSignature = crypto
    .createHmac("sha256", getSecret())
    .update(encoded)
    .digest("hex");

  if (!timingSafeHexEqual(suppliedSignature, expectedSignature)) {
    throw new Error("Invalid attribution token.");
  }

  let payload;
  try {
    payload = JSON.parse(base64UrlDecode(encoded));
  } catch {
    throw new Error("Invalid attribution token.");
  }

  const now = Math.floor(Date.now() / 1000);
  if (
    !Number.isInteger(payload.iat) ||
    !Number.isInteger(payload.exp) ||
    payload.exp <= now ||
    payload.iat > now
  ) {
    throw new Error("Referral attribution token expired or invalid.");
  }

  if (!payload.affiliateId) {
    throw new Error("Invalid attribution token.");
  }

  const affiliate = await Affiliate.findOne({
    _id: payload.affiliateId,
    status: "approved",
  }).populate("user", "status");

  if (
    !affiliate ||
    !affiliate.user ||
    affiliate.user.status !== "active"
  ) {
    throw new Error("Referral affiliate is no longer eligible.");
  }

  return { payload, affiliate };
};
