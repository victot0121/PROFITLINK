import crypto from "node:crypto";
import mongoose from "mongoose";
import CommissionRule from "../models/commissionRule.model.js";
import CommissionLedger from "../models/commissionLedger.model.js";
import Affiliate from "../models/affiliate.model.js";
import User from "../models/user.model.js";
import Purchase from "../models/purchase.model.js";
import Transaction from "../models/transaction.model.js";
import AttributedSale from "../models/attributedSale.model.js";
import Product from "../models/product.model.js";
import Vendor from "../models/vendor.model.js";
import { amountToKobo } from "../utils/financial-amount.js";

export const toBasisPoints = (percentage) => {
  if (!Number.isFinite(percentage) || percentage < 0 || percentage > 100) {
    throw new Error("Invalid commission percentage.");
  }
  const text = percentage.toFixed(2);
  const [whole, fraction = ""] = text.split(".");
  const basisPoints =
    BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0").slice(0, 2));
  return Number(basisPoints);
};

export const calculateCommissionMinorUnits = ({
  saleAmount,
  percentage,
}) => {
  if (!Number.isSafeInteger(saleAmount) || saleAmount < 0) {
    throw new Error("Invalid sale amount.");
  }
  const basisPoints = toBasisPoints(percentage);
  const amount = (BigInt(saleAmount) * BigInt(basisPoints)) / 10000n;
  if (amount > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error("Commission amount exceeds safe integer range.");
  }
  return Number(amount);
};

export const purchaseAmountToMinorUnits = (amount, currency = "NGN") => {
  if (String(currency).trim().toUpperCase() !== "NGN") {
    throw new Error("Unsupported commission currency.");
  }
  const value = amountToKobo(amount);
  if (value <= 0) {
    throw new Error("Invalid sale amount.");
  }
  return value;
};

export const generateCommissionReference = (saleId, beneficiaryId, role) =>
  `COM-${saleId}-${beneficiaryId}-${role}-${crypto.randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`;

export const calculateAttributedSaleCommissions = async ({
  attributedSaleId,
}) => {
  if (!mongoose.isValidObjectId(attributedSaleId)) {
    throw new Error("Invalid attributed sale ID.");
  }

  const sale = await AttributedSale.findById(attributedSaleId);
  if (!sale || sale.status !== "successful") {
    return { created: 0, reason: "Attribution is not successful." };
  }

  const purchase = await Purchase.findById(sale.purchase);
  const transaction = await Transaction.findById(sale.transaction);
  if (
    !purchase ||
    purchase.status !== "verified" ||
    !transaction ||
    transaction.status !== "success" ||
    String(transaction.purchase) !== String(purchase._id)
  ) {
    return { created: 0, reason: "Purchase or transaction is not verified." };
  }

  if (
    String(transaction.customer) !== String(purchase.customer) ||
    String(transaction.product) !== String(purchase.product) ||
    String(transaction.vendor) !== String(purchase.vendor) ||
    String(transaction.currency).toUpperCase() !==
      String(purchase.currency).toUpperCase()
  ) {
    return { created: 0, reason: "Transaction and purchase mismatch." };
  }

  if (
    Number(transaction.amount) !==
    purchaseAmountToMinorUnits(purchase.amount, purchase.currency)
  ) {
    return { created: 0, reason: "Transaction amount mismatch." };
  }

  if (
    String(sale.purchase) !== String(purchase._id) ||
    Number(sale.amount) !== Number(purchase.amount) ||
    String(sale.currency).toUpperCase() !==
      String(purchase.currency).toUpperCase()
  ) {
    return { created: 0, reason: "Attributed sale mismatch." };
  }

  const saleAmount = purchaseAmountToMinorUnits(
    purchase.amount,
    purchase.currency
  );
  const saleVerifiedAt = sale.verifiedAt;
  if (!(saleVerifiedAt instanceof Date) || Number.isNaN(saleVerifiedAt.getTime())) {
    throw new Error("Attributed sale verification timestamp is invalid.");
  }
  const applicableRulePeriod = [
    {
      $or: [
        { effectiveUntil: null },
        { effectiveUntil: { $gt: saleVerifiedAt } },
      ],
    },
    {
      $or: [
        { enabledForPeriod: true },
        {
          enabledForPeriod: { $exists: false },
          isActive: true,
        },
      ],
    },
  ];

  const beneficiaries = [];
  const beneficiaryMap = new Map();
  const addBeneficiary = (role, affiliate, user) => {
    if (!affiliate && role !== "platform" && role !== "vendor") return;
    const key =
      role === "platform"
        ? "platform"
        : role === "vendor"
          ? `vendor:${user?._id || "none"}`
          : `affiliate:${affiliate?._id}:${role}`;
    if (beneficiaryMap.has(key)) return;
    beneficiaryMap.set(key, true);
    beneficiaries.push({ role, affiliate, user });
  };

  const direct = await Affiliate.findById(sale.affiliate)
    .populate("user", "_id status role")
    .select("+successfulSalesCount");
  if (
    direct?.status === "approved" &&
    direct?.user?.status === "active" &&
    direct?.user?.role === sale.directRole &&
    direct.role === sale.directRole
  ) {
    addBeneficiary(sale.directRole, direct, direct.user);
  }
  if (
    sale.directRole === "sub_affiliate" &&
    (!sale.mainAffiliate ||
      String(direct?.sponsor || "") !== String(sale.mainAffiliate))
  ) {
    return { created: 0, reason: "Sub-affiliate hierarchy mismatch." };
  }
  if (
    sale.directRole === "third_party_affiliate" &&
    (
      !sale.mainAffiliate ||
      !sale.subAffiliate ||
      String(direct?.sponsor || "") !== String(sale.subAffiliate) ||
      String(direct?.mainAffiliate || "") !== String(sale.mainAffiliate)
    )
  ) {
    return { created: 0, reason: "Third-party hierarchy mismatch." };
  }
  if (sale.mainAffiliate) {
    const main = await Affiliate.findById(sale.mainAffiliate)
      .populate("user", "_id status role");
    if (
      main?.status === "approved" &&
      main?.user?.status === "active" &&
      main?.user?.role === "main_affiliate" &&
      main.role === "main_affiliate"
    ) {
      addBeneficiary("main_affiliate", main, main.user);
    }
  }
  if (
    sale.subAffiliate &&
    String(sale.subAffiliate) !== String(sale.affiliate)
  ) {
    const sub = await Affiliate.findById(sale.subAffiliate)
      .populate("user", "_id status role");
    if (
      sub?.status === "approved" &&
      sub?.user?.status === "active" &&
      sub?.user?.role === "sub_affiliate" &&
      sub.role === "sub_affiliate"
    ) {
      addBeneficiary("sub_affiliate", sub, sub.user);
    }
  }

  const product = await Product.findById(purchase.product).select("vendor");
  if (product?.vendor) {
    const vendor = await Vendor.findById(product.vendor).populate("user", "_id status role");
    if (
      vendor?.status === "approved" &&
      vendor?.user?.status === "active" &&
      vendor?.user?.role === "vendor"
    ) {
      addBeneficiary("vendor", null, vendor.user);
    }
  }

  const platformRuleHistory = await CommissionRule.find({
    saleAffiliateRole: sale.directRole,
    beneficiaryRole: "platform",
    basis: { $ne: "unconfirmed" },
    effectiveAt: { $lte: saleVerifiedAt },
    $and: applicableRulePeriod,
  }).sort({ effectiveAt: -1, version: -1 });
  const applicablePlatformRules = new Map();
  for (const rule of platformRuleHistory) {
    const identity =
      `${rule.beneficiaryRole}:${rule.beneficiaryAffiliate || ""}:` +
      `${rule.beneficiaryUser || ""}`;
    if (!applicablePlatformRules.has(identity)) {
      applicablePlatformRules.set(identity, rule);
    }
  }

  for (const rule of applicablePlatformRules.values()) {
    if (rule.beneficiaryUser) {
      const platformUser = await User.findById(rule.beneficiaryUser)
        .select("_id status");
      if (platformUser?.status === "active") {
        addBeneficiary("platform", null, platformUser);
      }
    }
  }

  if (beneficiaries.length === 0) {
    return { created: 0, reason: "No eligible beneficiaries." };
  }

  if (
    sale.directRole === "sub_affiliate" &&
    (!sale.mainAffiliate || !sale.subAffiliate)
  ) {
    return { created: 0, reason: "Sub-affiliate hierarchy snapshot is incomplete." };
  }
  if (
    sale.directRole === "third_party_affiliate" &&
    (!sale.mainAffiliate || !sale.subAffiliate)
  ) {
    return {
      created: 0,
      reason: "Third-party hierarchy snapshot is incomplete.",
    };
  }

  const uniqueRoles = [...new Set(beneficiaries.map((item) => item.role))];
  const requiredRoleSet = new Set(["platform", "vendor", ...uniqueRoles]);
  const requiredRoles = [...new Set(requiredRoleSet)];

  const rules = await CommissionRule.find({
    saleAffiliateRole: sale.directRole,
    beneficiaryRole: { $in: requiredRoles },
    basis: { $ne: "unconfirmed" },
    effectiveAt: { $lte: saleVerifiedAt },
    $and: applicableRulePeriod,
  }).sort({ effectiveAt: -1, version: -1 });

  const groupedRules = new Map();
  for (const rule of rules) {
    groupedRules.set(
      `${rule.beneficiaryRole}:${rule.beneficiaryAffiliate || ""}:${rule.beneficiaryUser || ""}`,
      rule
    );
  }

  if (
    requiredRoles.some((role) =>
      ![...groupedRules.values()].some(
        (rule) =>
          rule.beneficiaryRole === role &&
          (role === "platform" || role === "vendor"
            ? !rule.beneficiaryAffiliate
            : true)
      )
    )
  ) {
    return {
      created: 0,
      reason: "Required active commission rules are missing.",
    };
  }

  let totalPercentage = 0;
  const ledgerEntries = [];
  for (const beneficiary of beneficiaries) {
    const ruleKey = `${beneficiary.role}:${beneficiary.affiliate?._id || ""}:${beneficiary.user?._id || ""}`;
    let rule = groupedRules.get(ruleKey);
    if (!rule) {
      rule =
        groupedRules.get(`${beneficiary.role}:::`) ||
        [...groupedRules.values()].find(
          (candidate) =>
            candidate.beneficiaryRole === beneficiary.role &&
            (!candidate.beneficiaryAffiliate ||
              String(candidate.beneficiaryAffiliate) ===
                String(beneficiary.affiliate?._id || "")) &&
            (!candidate.beneficiaryUser ||
              String(candidate.beneficiaryUser) ===
                String(beneficiary.user?._id || ""))
        );
    }
    if (!rule || rule.effectiveAt > saleVerifiedAt) continue;

    totalPercentage += rule.percentage;
    const commissionAmount = calculateCommissionMinorUnits({
      saleAmount,
      percentage: rule.percentage,
    });

    ledgerEntries.push({
      ledgerReference: generateCommissionReference(
        sale._id,
        beneficiary.user._id,
        beneficiary.role
      ),
      attributedSale: sale._id,
      purchase: purchase._id,
      transaction: transaction._id,
      beneficiaryUser: beneficiary.user._id,
      beneficiaryAffiliate: beneficiary.affiliate?._id || null,
      beneficiaryRole: beneficiary.role,
      commissionRule: rule._id,
      ruleVersion: rule.version,
      saleAmount,
      commissionPercentage: rule.percentage,
      commissionAmount,
      currency: purchase.currency,
      status: "pending",
      description: "Commission awaiting approval.",
    });
  }

  if (
    totalPercentage > 100 ||
    ledgerEntries.length !== uniqueRoles.length
  ) {
    return { created: 0, reason: "Commission distribution is invalid." };
  }

  const existingEntries = await CommissionLedger.find({
    attributedSale: sale._id,
  }).select("beneficiaryUser beneficiaryRole commissionRule");
  const existingByBeneficiary = new Map(
    existingEntries.map((entry) => [
      `${entry.beneficiaryUser}:${entry.beneficiaryRole}`,
      entry,
    ])
  );
  const missingEntries = [];
  for (const entry of ledgerEntries) {
    const existingEntry = existingByBeneficiary.get(
      `${entry.beneficiaryUser}:${entry.beneficiaryRole}`
    );
    if (existingEntry) {
      if (String(existingEntry.commissionRule) !== String(entry.commissionRule)) {
        throw new Error(
          "Commission rule history conflicts with an existing ledger entry."
        );
      }
      continue;
    }
    missingEntries.push(entry);
  }

  try {
    if (missingEntries.length) {
      await CommissionLedger.insertMany(missingEntries, { ordered: false });
    }
  } catch (error) {
    if (error?.code !== 11000) throw error;
  }

  const finalEntries = await CommissionLedger.find({
    attributedSale: sale._id,
  }).select("beneficiaryUser beneficiaryRole commissionRule");
  for (const entry of ledgerEntries) {
    const saved = finalEntries.find(
      (candidate) =>
        String(candidate.beneficiaryUser) === String(entry.beneficiaryUser) &&
        candidate.beneficiaryRole === entry.beneficiaryRole
    );
    if (!saved || String(saved.commissionRule) !== String(entry.commissionRule)) {
      throw new Error(
        "Commission ledger is incomplete; retry or investigate the sale."
      );
    }
  }
  return {
    created: missingEntries.length,
    reason: missingEntries.length ? null : "Commission ledger already exists.",
  };
};
