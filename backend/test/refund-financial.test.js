import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { testDatabaseUri } from "./helpers/test-database.js";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";

import app from "../src/app.js";
import User from "../src/models/user.model.js";
import Purchase from "../src/models/purchase.model.js";
import Transaction from "../src/models/transaction.model.js";
import AttributedSale from "../src/models/attributedSale.model.js";
import CommissionLedger from "../src/models/commissionLedger.model.js";
import CommissionRule from "../src/models/commissionRule.model.js";
import Affiliate from "../src/models/affiliate.model.js";
import Vendor from "../src/models/vendor.model.js";
import Product from "../src/models/product.model.js";
import Category from "../src/models/category.model.js";
import RefundRecord from "../src/models/refundRecord.model.js";
import RefundConfirmation from "../src/models/refundConfirmation.model.js";
import RecoveryExposure from "../src/models/recoveryExposure.model.js";
import RecoveryEntry from "../src/models/recoveryEntry.model.js";
import Withdrawal from "../src/models/withdrawal.model.js";
import VendorSettlement from "../src/models/vendorSettlement.model.js";
import VendorEarning from "../src/models/vendorEarning.model.js";

const testUri = testDatabaseUri("profitlink_refund_test");
const password = "RefundTest123!";

let server;
let baseUrl;
let fixtures;

const request = async (urlPath, { method = "GET", token, body } = {}) => {
  const response = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  return {
    status: response.status,
    body: text ? JSON.parse(text) : null,
  };
};

const tokenFor = (user) =>
  jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: "1h" });

before(async () => {
  await mongoose.connect(testUri);
  await CommissionLedger.deleteMany({});
  await RecoveryExposure.deleteMany({});
  await RecoveryEntry.collection.deleteMany({});
  await RefundConfirmation.collection.deleteMany({});
  await RefundRecord.collection.deleteMany({});
  await Withdrawal.deleteMany({});
  await VendorSettlement.deleteMany({});
  await VendorEarning.collection.deleteMany({});
  await CommissionRule.deleteMany({});
  await AttributedSale.deleteMany({});
  await Transaction.deleteMany({});
  await Purchase.deleteMany({});
  await Product.deleteMany({});
  await Vendor.deleteMany({});
  await Category.deleteMany({});
  await Affiliate.deleteMany({});
  await User.deleteMany({
    email: { $regex: /^refund-(admin|customer|affiliate|vendor)(@|-)/ },
  });

  const admin = await User.create({
    firstName: "Refund",
    lastName: "Admin",
    email: "refund-admin@example.com",
    password,
    role: "admin",
    status: "active",
  });
  const customer = await User.create({
    firstName: "Refund",
    lastName: "Customer",
    email: "refund-customer@example.com",
    password,
    role: "customer",
    status: "active",
  });
  const affiliateUser = await User.create({
    firstName: "Refund",
    lastName: "Affiliate",
    email: "refund-affiliate@example.com",
    password,
    role: "main_affiliate",
    status: "active",
  });
  const vendorUser = await User.create({
    firstName: "Refund",
    lastName: "Vendor",
    email: "refund-vendor@example.com",
    password,
    role: "vendor",
    status: "active",
  });
  const affiliate = await Affiliate.create({
    user: affiliateUser._id,
    role: "main_affiliate",
    referralCode: "REFUND-MAIN-TEST",
    status: "approved",
  });
  const vendor = await Vendor.create({
    user: vendorUser._id,
    businessName: "Refund Test Vendor",
    businessEmail: "refund-vendor@example.com",
    businessPhone: "+15550000500",
    businessAddress: "500 Refund Street",
    status: "approved",
  });
  const category = await Category.create({
    name: "Refund",
    slug: "refund",
    isActive: true,
  });
  const product = await Product.create({
    title: "Refund Test Product",
    slug: "refund-test-product",
    description: "A sufficiently detailed refund test product.",
    price: 10000,
    category: category.name,
    categoryRef: category._id,
    vendor: vendor._id,
    productType: "ebook",
    status: "approved",
  });
  const purchase = await Purchase.create({
    customer: customer._id,
    product: product._id,
    vendor: vendor._id,
    amount: 10000,
    currency: "NGN",
    status: "verified",
    downloadLimit: 5,
  });
  const transaction = await Transaction.create({
    customer: customer._id,
    purchase: purchase._id,
    product: product._id,
    vendor: vendor._id,
    provider: "paystack",
    providerReference: "PFL-REFUND-TEST",
    amount: 1000000,
    currency: "NGN",
    status: "success",
  });
  const sale = await AttributedSale.create({
    purchase: purchase._id,
    transaction: transaction._id,
    affiliate: affiliate._id,
    customer: customer._id,
    directRole: "main_affiliate",
    mainAffiliate: affiliate._id,
    amount: 10000,
    currency: "NGN",
    status: "successful",
    verifiedAt: new Date(),
  });
  const ledger = await CommissionLedger.create({
    ledgerReference: `LED-REFUND-${crypto.randomUUID()}`,
    attributedSale: sale._id,
    purchase: purchase._id,
    transaction: transaction._id,
    beneficiaryUser: affiliateUser._id,
    beneficiaryAffiliate: affiliate._id,
    beneficiaryRole: "main_affiliate",
    commissionRule: (
      await CommissionRule.create({
        saleAffiliateRole: "main_affiliate",
        beneficiaryRole: "main_affiliate",
        beneficiaryAffiliate: affiliate._id,
        beneficiaryUser: affiliateUser._id,
        percentage: 20,
        basis: "gross",
        effectiveAt: new Date(),
        isActive: false,
        version: 1,
        createdBy: admin._id,
        updatedBy: admin._id,
      })
    )._id,
    ruleVersion: 1,
    saleAmount: 1000000,
    commissionPercentage: 20,
    commissionAmount: 200000,
    currency: "NGN",
    status: "available",
  });

  fixtures = {
    admin,
    customer,
    affiliateUser,
    vendorUser,
    affiliate,
    vendor,
    category,
    product,
    purchase,
    transaction,
    sale,
    ledger,
  };

  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await mongoose.connect(testUri).catch(() => {});
  await CommissionLedger.deleteMany({});
  await RecoveryExposure.deleteMany({});
  await RecoveryEntry.collection.deleteMany({});
  await RefundConfirmation.collection.deleteMany({});
  await RefundRecord.collection.deleteMany({});
  await Withdrawal.deleteMany({});
  await VendorSettlement.deleteMany({});
  await VendorEarning.collection.deleteMany({});
  await CommissionRule.deleteMany({});
  await AttributedSale.deleteMany({});
  await Transaction.deleteMany({});
  await Purchase.deleteMany({});
  await Product.deleteMany({});
  await Vendor.deleteMany({});
  await Category.deleteMany({});
  await Affiliate.deleteMany({});
  await User.deleteMany({
    email: { $regex: /^refund-(admin|customer|affiliate|vendor)(@|-)/ },
  });
  await mongoose.disconnect();
});

test("invalid refund webhook signature leaves financial records unchanged", async () => {
  const response = await fetch(`${baseUrl}/api/webhooks/paystack`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-paystack-signature": "000",
    },
    body: JSON.stringify({
      event: "refund.processed",
      data: { reference: fixtures.transaction.providerReference, amount: 100000 },
    }),
  });
  assert.equal(response.status, 401);
  const transaction = await Transaction.findById(fixtures.transaction._id);
  assert.equal(transaction.refundedAmount, 0);
  assert.equal(
    await RefundRecord.countDocuments({ purchase: fixtures.purchase._id }),
    0
  );
});

test("full refund reverses unpaid commission once", async () => {
  await Purchase.updateOne(
    { _id: fixtures.purchase._id },
    { $set: { status: "verified", refundStatus: "none", refundedAmount: 0 } }
  );
  await Transaction.updateOne(
    { _id: fixtures.transaction._id },
    { $set: { status: "success", refundStatus: "none", refundedAmount: 0 } }
  );
  await AttributedSale.updateOne(
    { _id: fixtures.sale._id },
    { $set: { status: "successful", reversedAt: null } }
  );
  await CommissionLedger.updateOne(
    { _id: fixtures.ledger._id },
    { $set: { status: "available", reversalReference: null } }
  );

  const { reverseAttributedSale } =
    await import("../src/services/attributed-sale.service.js");
  await reverseAttributedSale(fixtures.purchase._id, "refunded");
  await reverseAttributedSale(fixtures.purchase._id, "refunded");

  const saved = await CommissionLedger.findById(fixtures.ledger._id);
  assert.equal(saved.status, "reversed");
  assert.ok(saved.reversalReference);
});

test("manual refund requires dashboard evidence and updates linked records", async () => {
  const purchase = await Purchase.findById(fixtures.purchase._id);
  if (purchase.status === "refunded") {
    await Purchase.updateOne(
      { _id: purchase._id },
      { $set: { status: "verified", refundStatus: "none", refundedAmount: 0 } }
    );
  }
  await Transaction.updateOne(
    { _id: fixtures.transaction._id },
    {
      $set: {
        status: "success",
        refundStatus: "none",
        refundedAmount: 0,
        processedRefundIds: [],
      },
    }
  );
  await AttributedSale.updateOne(
    { _id: fixtures.sale._id },
    { $set: { status: "successful", reversedAt: null } }
  );
  await CommissionLedger.updateOne(
    { _id: fixtures.ledger._id },
    { $set: { status: "available", reversalReference: null } }
  );
  const vendorEarning = await VendorEarning.create({
    vendor: fixtures.vendor._id,
    purchase: purchase._id,
    transaction: fixtures.transaction._id,
    kind: "sale_gross",
    amountKobo: 1000000,
    currency: "NGN",
    idempotencyKey: `sale:${fixtures.transaction._id}`,
  });
  await Withdrawal.create({
    user: fixtures.affiliateUser._id,
    affiliate: fixtures.affiliate._id,
    reference: "REFUND-PAID-WITHDRAWAL",
    idempotencyKey: "REFUND-PAID-WITHDRAWAL",
    amountKobo: 200000,
    currency: "NGN",
    status: "paid",
    bankBeneficiary: new mongoose.Types.ObjectId(),
    beneficiarySnapshot: {
      bankName: "Test Bank",
      bankCode: "000",
      accountName: "Test Beneficiary",
      accountLastFour: "0000",
    },
    allocations: [{
      commissionLedger: fixtures.ledger._id,
      amountKobo: 200000,
    }],
  });
  await VendorSettlement.create({
    vendor: fixtures.vendor._id,
    reference: "REFUND-PAID-SETTLEMENT",
    idempotencyKey: "REFUND-PAID-SETTLEMENT",
    amountKobo: 1000000,
    currency: "NGN",
    status: "paid",
    allocations: [{
      vendorEarning: vendorEarning._id,
      amountKobo: 1000000,
    }],
  });
  const confirmation = {
    providerRefundReference: "PAYSTACK-REFUND-001",
    amountKobo: 1000000,
    currency: "NGN",
    processedAt: new Date(Date.now() - 1000).toISOString(),
    evidenceReference: "DASHBOARD-REFUND-001",
    reason: "Confirmed against the Paystack Dashboard.",
  };
  const denied = await request(
    `/api/admin/purchases/${purchase._id}/refunds/confirm`,
    { method: "POST", token: tokenFor(fixtures.customer), body: confirmation }
  );
  assert.equal(denied.status, 403);
  const missingEvidence = await request(
    `/api/admin/purchases/${purchase._id}/refunds/confirm`,
    {
      method: "POST",
      token: tokenFor(fixtures.admin),
      body: { ...confirmation, evidenceReference: undefined },
    }
  );
  assert.equal(missingEvidence.status, 400);
  const response = await request(
    `/api/admin/purchases/${purchase._id}/refunds/confirm`,
    { method: "POST", token: tokenFor(fixtures.admin), body: confirmation }
  );
  assert.equal(response.status, 201);
  const transaction = await Transaction.findById(fixtures.transaction._id);
  assert.equal(transaction.status, "refunded");
  assert.equal(transaction.refundedAmount, 1000000);
  assert.equal(await RefundRecord.countDocuments({ purchase: purchase._id }), 1);
  assert.equal(
    await RefundConfirmation.countDocuments({ purchase: purchase._id }),
    1
  );
  assert.equal(
    await RecoveryExposure.countDocuments({ purchase: purchase._id }),
    2
  );
  const duplicateManual = await request(
    `/api/admin/purchases/${purchase._id}/refunds/confirm`,
    { method: "POST", token: tokenFor(fixtures.admin), body: confirmation }
  );
  assert.equal(duplicateManual.status, 200);
  assert.equal(
    await RefundConfirmation.countDocuments({ purchase: purchase._id }),
    1
  );

  const duplicateWebhook = await (
    await import("../src/services/refund.service.js")
  ).processPaystackRefund({
    providerReference: fixtures.transaction.providerReference,
    providerRefundReference: "PAYSTACK-REFUND-001",
    amountKobo: 1000000,
    currency: "NGN",
    processedAt: new Date(Date.now() - 1000),
  });
  assert.equal(duplicateWebhook.duplicate, true);
  assert.equal(
    (await Transaction.findById(fixtures.transaction._id)).refundedAmount,
    1000000
  );

  const exposures = await RecoveryExposure.find({ purchase: purchase._id });
  const approval = await request(
    `/api/admin/recovery-exposures/${exposures[0]._id}/approve`,
    {
      method: "PATCH",
      token: tokenFor(fixtures.admin),
      body: { reason: "Approved for evidence-based reconciliation." },
    }
  );
  assert.equal(approval.status, 200);
  const recovery = await request(
    `/api/admin/recovery-exposures/${exposures[0]._id}/entries`,
    {
      method: "POST",
      token: tokenFor(fixtures.admin),
      body: {
        recoveryReference: "RECOVERY-REFUND-001",
        amountKobo: exposures[0].exposureKobo,
        currency: "NGN",
        evidenceReference: "RECOVERY-EVIDENCE-001",
        reason: "Manually reconciled against the external record.",
      },
    }
  );
  assert.equal(recovery.status, 201);
  assert.equal(
    (await RecoveryExposure.findById(exposures[0]._id)).status,
    "closed"
  );
});

test("status-only purchase endpoint rejects refund completion", async () => {
  const response = await fetch(`${baseUrl}/api/purchases/${fixtures.purchase._id}/status`, {
    method: "PATCH",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${tokenFor(fixtures.admin)}`,
    },
    body: JSON.stringify({ status: "refunded" }),
  });
  assert.equal(response.status, 400);
});

test("paid commission remains reversed after full refund", async () => {
  await AttributedSale.updateOne(
    { _id: fixtures.sale._id },
    { $set: { status: "successful", reversedAt: null } }
  );
  await CommissionLedger.updateOne(
    { _id: fixtures.ledger._id },
    { $set: { status: "paid", reversalReference: null } }
  );
  const { reverseAttributedSale } =
    await import("../src/services/attributed-sale.service.js");
  await reverseAttributedSale(fixtures.purchase._id, "refunded");
  const saved = await CommissionLedger.findById(fixtures.ledger._id);
  assert.equal(saved.status, "reversed");
});
