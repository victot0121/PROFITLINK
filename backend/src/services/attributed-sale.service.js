import AttributedSale from "../models/attributedSale.model.js";
import Affiliate from "../models/affiliate.model.js";
import CommissionLedger from "../models/commissionLedger.model.js";
import crypto from "node:crypto";
import { calculateIndependenceEligibility } from "./affiliate.service.js";
import { calculateAttributedSaleCommissions } from "./commission.service.js";

const recalculateIndependenceEligibility = async (affiliateId) => {
  const affiliate = await Affiliate.findById(affiliateId);
  if (!affiliate) return null;

  const successfulSalesCount = await AttributedSale.countDocuments({
    affiliate: affiliateId,
    status: "successful",
  });

  const eligible = calculateIndependenceEligibility(
    affiliate.role,
    successfulSalesCount
  );

  await Affiliate.updateOne(
    { _id: affiliateId },
    {
      $set: {
        successfulSalesCount,
        independenceEligible: eligible,
        independenceStatus:
          affiliate.independenceStatus === "approved"
            ? "approved"
            : eligible
              ? "eligible"
              : "not_requested",
      },
    }
  );

  return { successfulSalesCount, eligible };
};

export const createOrFindAttributedSale = async ({
  purchase,
  transaction,
  verifiedAt,
}) => {
  if (
    transaction.status !== "success" ||
    purchase.status !== "verified"
  ) {
    return null;
  }

  if (
    String(transaction.purchase) !== String(purchase._id) ||
    String(transaction.customer) !== String(purchase.customer)
  ) {
    return null;
  }

  if (!purchase.attribution?.affiliate) {
    return null;
  }

  const existing = await AttributedSale.findOne({ purchase: purchase._id });
  if (existing) return existing;

  const affiliate = await Affiliate.findById(purchase.attribution.affiliate);
  if (!affiliate || affiliate.status !== "approved") {
    return null;
  }

  try {
    const sale = await AttributedSale.create({
      purchase: purchase._id,
      transaction: transaction._id,
      affiliate: affiliate._id,
      customer: purchase.customer,
      directRole: affiliate.role,
      sponsorRoleSnapshot:
        purchase.attribution.sponsorRoleSnapshot || null,
      mainAffiliate: purchase.attribution.mainAffiliate || null,
      subAffiliate: purchase.attribution.subAffiliate || null,
      amount: purchase.amount,
      currency: purchase.currency,
      status: "successful",
      verifiedAt,
    });

    await recalculateIndependenceEligibility(affiliate._id);
    await calculateAttributedSaleCommissions({
      attributedSaleId: sale._id,
    }).catch(() => {});

    return sale;
  } catch (error) {
    if (error?.code === 11000) {
      return AttributedSale.findOne({ purchase: purchase._id });
    }
    throw error;
  }
};

export const reverseAttributedSale = async (purchaseId, status = "reversed") => {
  const sale = await AttributedSale.findOneAndUpdate(
    { purchase: purchaseId, status: "successful" },
    {
      $set: {
        status,
        reversedAt: new Date(),
      },
    },
    { returnDocument: "after" }
  );
  if (!sale) {
    return AttributedSale.findOne({ purchase: purchaseId });
  }

  await recalculateIndependenceEligibility(sale.affiliate);

  await CommissionLedger.updateMany(
    {
      attributedSale: sale._id,
      status: { $nin: ["reversed", "cancelled", "failed"] },
    },
    {
      $set: {
        status: "reversed",
        reversalReference: `REV-${crypto.randomUUID().replace(/-/g, "").slice(0, 16).toUpperCase()}`,
      },
    }
  );

  return sale;
};
