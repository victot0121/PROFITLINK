import AttributedSale from "../models/attributedSale.model.js";
import Affiliate from "../models/affiliate.model.js";
import CommissionLedger from "../models/commissionLedger.model.js";
import { calculateIndependenceEligibility } from "./affiliate.service.js";
import { calculateAttributedSaleCommissions } from "./commission.service.js";

const recalculateIndependenceEligibility = async (affiliateId, session = null) => {
  let affiliateQuery = Affiliate.findById(affiliateId);
  if (session) affiliateQuery = affiliateQuery.session(session);
  const affiliate = await affiliateQuery;
  if (!affiliate) return null;

  let salesCountQuery = AttributedSale.countDocuments({
    affiliate: affiliateId,
    status: "successful",
  });
  if (session) salesCountQuery = salesCountQuery.session(session);
  const successfulSalesCount = await salesCountQuery;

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
    },
    { session }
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

  const recalculateSale = async (sale) => {
    if (sale?.status === "successful") {
      await calculateAttributedSaleCommissions({
        attributedSaleId: sale._id,
      });
    }
    return sale;
  };

  const existing = await AttributedSale.findOne({ purchase: purchase._id });
  if (existing) return recalculateSale(existing);

  const affiliate = await Affiliate.findById(purchase.attribution.affiliate);
  if (!affiliate || affiliate.status !== "approved") {
    return null;
  }
  const saleVerifiedAt = transaction.verifiedAt || purchase.verifiedAt || verifiedAt;
  if (!(saleVerifiedAt instanceof Date) || Number.isNaN(saleVerifiedAt.getTime())) {
    throw new Error("A successful payment verification timestamp is required.");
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
      verifiedAt: saleVerifiedAt,
    });

    await recalculateIndependenceEligibility(affiliate._id);
    return recalculateSale(sale);
  } catch (error) {
    if (error?.code === 11000) {
      return recalculateSale(
        await AttributedSale.findOne({ purchase: purchase._id })
      );
    }
    throw error;
  }
};

export const reverseAttributedSale = async (
  purchaseId,
  status = "reversed",
  session = null
) => {
  let saleQuery = AttributedSale.findOne({ purchase: purchaseId });
  if (session) saleQuery = saleQuery.session(session);
  let sale = await saleQuery;
  if (!sale) {
    return null;
  }

  if (sale.status === "successful") {
    sale = await AttributedSale.findOneAndUpdate(
      { _id: sale._id, status: "successful" },
      { $set: { status, reversedAt: new Date() } },
      { returnDocument: "after", session }
    );
    if (!sale) {
      let currentSaleQuery = AttributedSale.findOne({ purchase: purchaseId });
      if (session) currentSaleQuery = currentSaleQuery.session(session);
      sale = await currentSaleQuery;
    }
  }

  if (!sale) return null;
  await recalculateIndependenceEligibility(sale.affiliate, session);

  await CommissionLedger.updateMany(
    {
      attributedSale: sale._id,
      status: { $nin: ["reversed", "cancelled", "failed"] },
    },
    {
      $set: {
        status: "reversed",
        reversalReference: `REV-${sale._id}`,
      },
    },
    { session }
  );

  return sale;
};
