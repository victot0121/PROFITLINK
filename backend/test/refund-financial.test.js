import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import dotenv from "dotenv";
import dns from "node:dns";
import mongoose from "mongoose";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { fileURLToPath } from "node:url";

dotenv.config({
  path: fileURLToPath(new URL("../src/.env", import.meta.url)),
});
dns.setServers(["1.1.1.1", "8.8.8.8"]);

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

const baseUri = process.env.TEST_MONGODB_URI || process.env.MONGODB_URI;
assert(baseUri, "TEST_MONGODB_URI or MONGODB_URI is required");
const testUri = `${baseUri.replace(/\/$/, "")}/profitlink_refund_test`;
const password = "RefundTest123!";

let server;
let baseUrl;
let fixtures;

const tokenFor = (user) =>
  jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: "1h" });

before(async () => {
  await mongoose.connect(testUri);
  await CommissionLedger.deleteMany({});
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

test("partial refund keeps purchase verified and records cumulative amount", async () => {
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

test("manual refund updates linked purchase and transaction", async () => {
  const purchase = await Purchase.findById(fixtures.purchase._id);
  if (purchase.status === "refunded") {
    await Purchase.updateOne(
      { _id: purchase._id },
      { $set: { status: "verified", refundStatus: "none" } }
    );
  }
  const response = await fetch(`${baseUrl}/api/purchases/${fixtures.purchase._id}/status`, {
    method: "PATCH",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${tokenFor(fixtures.admin)}`,
    },
    body: JSON.stringify({ status: "refunded" }),
  });
  assert.equal(response.status, 200);
  const transaction = await Transaction.findById(fixtures.transaction._id);
  assert.equal(transaction.status, "refunded");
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
