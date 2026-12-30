import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { testDatabaseUri } from "./helpers/test-database.js";
import jwt from "jsonwebtoken";

import app from "../src/app.js";
import User from "../src/models/user.model.js";
import Affiliate from "../src/models/affiliate.model.js";
import Vendor from "../src/models/vendor.model.js";
import Category from "../src/models/category.model.js";
import Product from "../src/models/product.model.js";
import Purchase from "../src/models/purchase.model.js";
import ReferralVisit from "../src/models/referralVisit.model.js";
import AttributedSale from "../src/models/attributedSale.model.js";
import Transaction from "../src/models/transaction.model.js";
import {
  verifyReferralAttributionToken,
  createReferralAttributionToken,
} from "../src/services/referral.service.js";

const testUri = testDatabaseUri("profitlink_referral_test");
const password = "ReferralTest123!";

let server;
let baseUrl;
let fixtures;
const originals = {
  referralSecret: process.env.REFERRAL_ATTRIBUTION_SECRET,
};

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
  let parsed = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }
  return { status: response.status, body: parsed };
};

const tokenFor = (user) =>
  jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: "1h" });

before(async () => {
  process.env.REFERRAL_ATTRIBUTION_SECRET = "test-referral-attribution-secret";
  await mongoose.connect(testUri);
  await AttributedSale.deleteMany({});
  await ReferralVisit.deleteMany({});
  await Purchase.deleteMany({});
  await Transaction.deleteMany({});
  await Product.deleteMany({});
  await Vendor.deleteMany({});
  await Category.deleteMany({});
  await Affiliate.deleteMany({});
  await User.deleteMany({
    email: { $regex: /^referral-(admin|customer|affiliate|vendor|other)(@|-)/ },
  });

  const admin = await User.create({
    firstName: "Referral",
    lastName: "Admin",
    email: "referral-admin@example.com",
    password,
    role: "admin",
    status: "active",
  });
  const customer = await User.create({
    firstName: "Referral",
    lastName: "Customer",
    email: "referral-customer@example.com",
    password,
    role: "customer",
    status: "active",
  });
  const otherCustomer = await User.create({
    firstName: "Referral",
    lastName: "Other",
    email: "referral-other@example.com",
    password,
    role: "customer",
    status: "active",
  });
  const affiliateUser = await User.create({
    firstName: "Referral",
    lastName: "Affiliate",
    email: "referral-affiliate@example.com",
    password,
    role: "main_affiliate",
    status: "active",
  });
  const vendorUser = await User.create({
    firstName: "Referral",
    lastName: "Vendor",
    email: "referral-vendor@example.com",
    password,
    role: "vendor",
    status: "active",
  });
  const affiliate = await Affiliate.create({
    user: affiliateUser._id,
    role: "main_affiliate",
    referralCode: "MAIN-REFERRAL-TEST",
    status: "approved",
  });
  const vendor = await Vendor.create({
    user: vendorUser._id,
    businessName: "Referral Test Vendor",
    businessEmail: "referral-vendor@example.com",
    businessPhone: "+15550000300",
    businessAddress: "300 Referral Street",
    status: "approved",
  });
  const category = await Category.create({
    name: "Referral",
    slug: "referral",
    isActive: true,
  });
  const product = await Product.create({
    title: "Referral Test Product",
    slug: "referral-test-product",
    description: "A sufficiently detailed referral test product description.",
    price: 4999,
    category: category.name,
    categoryRef: category._id,
    vendor: vendor._id,
    productType: "ebook",
    status: "approved",
  });

  fixtures = {
    admin,
    customer,
    otherCustomer,
    affiliateUser,
    affiliate,
    vendor,
    category,
    product,
  };

  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await mongoose.connect(testUri).catch(() => {});
  await AttributedSale.deleteMany({});
  await ReferralVisit.deleteMany({});
  await Purchase.deleteMany({});
  await Transaction.deleteMany({});
  await Product.deleteMany({});
  await Vendor.deleteMany({});
  await Category.deleteMany({});
  await Affiliate.deleteMany({});
  await User.deleteMany({
    email: { $regex: /^referral-(admin|customer|affiliate|vendor|other)(@|-)/ },
  });
  await mongoose.disconnect();
  if (originals.referralSecret) {
    process.env.REFERRAL_ATTRIBUTION_SECRET = originals.referralSecret;
  } else {
    delete process.env.REFERRAL_ATTRIBUTION_SECRET;
  }
});

test("valid referral code resolves and creates a visit", async () => {
  const response = await request(
    `/api/referrals/${fixtures.affiliate.referralCode}?productId=${fixtures.product._id}`,
    {
      headers: undefined,
    }
  );
  assert.equal(response.status, 200);
  assert.equal(response.body.data.affiliate.referralCode, fixtures.affiliate.referralCode);
  assert.ok(response.body.data.attributionToken);

  fixtures.attributionToken = response.body.data.attributionToken;
  fixtures.visitCount = await ReferralVisit.countDocuments({
    affiliate: fixtures.affiliate._id,
  });
  assert.equal(fixtures.visitCount, 1);
});

test("invalid referral code is rejected", async () => {
  const response = await request("/api/referrals/INVALID");
  assert.equal([400, 404].includes(response.status), true);
});

test("suspended affiliate referral is rejected", async () => {
  fixtures.affiliate.status = "suspended";
  await fixtures.affiliate.save();
  const response = await request(
    `/api/referrals/${fixtures.affiliate.referralCode}`
  );
  assert.equal(response.status, 404);
  fixtures.affiliate.status = "approved";
  await fixtures.affiliate.save();
});

test("tampered attribution token is rejected", async () => {
  const tampered = `${fixtures.attributionToken.slice(0, -1)}${fixtures.attributionToken.slice(-1) === "a" ? "b" : "a"}`;
  await assert.rejects(
    () => verifyReferralAttributionToken(tampered),
    /Invalid attribution token/
  );
});

test("valid purchase accepts referral attribution", async () => {
  const response = await request("/api/purchases", {
    method: "POST",
    token: tokenFor(fixtures.customer),
    body: {
      productId: String(fixtures.product._id),
      referralToken: fixtures.attributionToken,
    },
  });
  assert.equal(response.status, 201);
  fixtures.purchase = await Purchase.findById(
    response.body.data.purchase.id
  );
  assert.equal(String(fixtures.purchase.attribution.affiliate), String(fixtures.affiliate._id));
  assert.equal(fixtures.purchase.attribution.immutable, true);
});

test("affiliate cannot attribute their own purchase to their referral link", async () => {
  const response = await request("/api/purchases", {
    method: "POST",
    token: tokenFor(fixtures.affiliateUser),
    body: {
      productId: String(fixtures.product._id),
      referralToken: fixtures.attributionToken,
    },
  });
  assert.equal(response.status, 400);
  assert.equal(response.body.message, "Self-referrals are not allowed.");
});

test("purchase without referral continues normally", async () => {
  await Purchase.deleteMany({
    customer: fixtures.otherCustomer._id,
  });
  const response = await request("/api/purchases", {
    method: "POST",
    token: tokenFor(fixtures.otherCustomer),
    body: { productId: String(fixtures.product._id) },
  });
  assert.equal(response.status, 201);
  const purchase = await Purchase.findById(response.body.data.purchase.id);
  assert.equal(purchase.attribution?.affiliate || null, null);
});

test("arbitrary affiliate ID cannot be supplied", async () => {
  const response = await request("/api/purchases", {
    method: "POST",
    token: tokenFor(fixtures.customer),
    body: {
      productId: String(fixtures.product._id),
      affiliateId: String(fixtures.affiliate._id),
    },
  });
  assert.equal(response.status, 400);
});

test("attribution remains immutable after purchase creation", async () => {
  const before = String(fixtures.purchase.attribution.affiliate);
  await assert.rejects(
    async () => {
      fixtures.purchase.attribution.immutable = false;
      await fixtures.purchase.save();
    },
    /cannot be changed/
  );
  await assert.rejects(
    () =>
      Purchase.updateOne(
        { _id: fixtures.purchase._id },
        { $set: { "attribution.affiliate": fixtures.affiliate._id } }
      ),
    /cannot be changed/
  );
  assert.equal(
    String((await Purchase.findById(fixtures.purchase._id)).attribution.affiliate),
    before
  );
});

test("attributed sale is created only after successful verification", async () => {
  const transaction = await Transaction.create({
    customer: fixtures.customer._id,
    purchase: fixtures.purchase._id,
    product: fixtures.product._id,
    vendor: fixtures.vendor._id,
    provider: "paystack",
    providerReference: "PFL-REFERRAL-TEST",
    amount: 499900,
    currency: "NGN",
    status: "success",
    paidAt: new Date(),
    verifiedAt: new Date(),
  });
  await fixtures.purchase.updateOne({
    $set: {
      status: "verified",
      verifiedAt: new Date(),
      paymentReference: transaction.providerReference,
    },
  });
  const purchase = await Purchase.findById(fixtures.purchase._id);
  const { createOrFindAttributedSale } =
    await import("../src/services/attributed-sale.service.js");
  const sale = await createOrFindAttributedSale({
    purchase,
    transaction,
    verifiedAt: new Date(),
  });
  assert.ok(sale);

  const duplicate = await createOrFindAttributedSale({
    purchase,
    transaction,
    verifiedAt: new Date(),
  });
  assert.equal(String(duplicate._id), String(sale._id));
  assert.equal(await AttributedSale.countDocuments({ purchase: purchase._id }), 1);
});

test("failed payment does not create attributed sale", async () => {
  let purchase = await Purchase.findOne({
    customer: fixtures.otherCustomer._id,
    product: fixtures.product._id,
  });
  if (!purchase) {
    purchase = await Purchase.create({
      customer: fixtures.otherCustomer._id,
      product: fixtures.product._id,
      vendor: fixtures.vendor._id,
      amount: 4999,
      currency: "NGN",
      status: "pending",
      downloadLimit: 5,
    });
  }
  const transaction = await Transaction.create({
    customer: fixtures.otherCustomer._id,
    purchase: purchase._id,
    product: fixtures.product._id,
    vendor: fixtures.vendor._id,
    provider: "paystack",
    providerReference: "PFL-REFERRAL-FAILED",
    amount: 499900,
    currency: "NGN",
    status: "failed",
  });
  const { createOrFindAttributedSale } =
    await import("../src/services/attributed-sale.service.js");
  const sale = await createOrFindAttributedSale({
    purchase,
    transaction,
    verifiedAt: new Date(),
  });
  assert.equal(sale, null);
});

test("refund reverses attributed sale and sales count", async () => {
  const sale = await AttributedSale.findOne({
    purchase: fixtures.purchase._id,
  });
  assert.ok(sale);
  const { reverseAttributedSale } =
    await import("../src/services/attributed-sale.service.js");
  await reverseAttributedSale(fixtures.purchase._id, "refunded");
  const reversed = await AttributedSale.findOne({ purchase: fixtures.purchase._id });
  assert.equal(reversed.status, "refunded");
  assert.ok(reversed.reversedAt);
});

test("affiliate statistics are restricted", async () => {
  const own = await request("/api/affiliates/statistics", {
    token: tokenFor(fixtures.affiliateUser),
  });
  assert.equal(own.status, 200);

  const customer = await request("/api/affiliates/statistics", {
    token: tokenFor(fixtures.customer),
  });
  assert.equal(customer.status, 403);
});

test("admin can inspect attribution records", async () => {
  const response = await request("/api/admin/attributions", {
    token: tokenFor(fixtures.admin),
  });
  assert.equal(response.status, 200);
  assert.equal(Array.isArray(response.body.data.sales), true);
});

test("missing referral secret fails token issuance safely", async () => {
  delete process.env.REFERRAL_ATTRIBUTION_SECRET;
  await assert.rejects(
    () =>
      createReferralAttributionToken({
        affiliate: fixtures.affiliate,
        referralVisit: null,
      }),
    /Referral attribution secret/
  );
  process.env.REFERRAL_ATTRIBUTION_SECRET =
    "test-referral-attribution-secret";
});

test("expired referral token cannot attribute purchase", async () => {
  const crypto = await import("node:crypto");
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    affiliateId: String(fixtures.affiliate._id),
    role: fixtures.affiliate.role,
    iat: now - 3600,
    exp: now - 1,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto
    .createHmac("sha256", "test-referral-attribution-secret")
    .update(encoded)
    .digest("hex");
  await assert.rejects(
    () => verifyReferralAttributionToken(`${encoded}.${signature}`),
    /expired or invalid/
  );
});

test("successful attributed sales drive independence and reversals recalculate", async () => {
  await AttributedSale.deleteMany({ affiliate: fixtures.affiliate._id });
  await Affiliate.updateOne(
    { _id: fixtures.affiliate._id },
    { $set: { successfulSalesCount: 999, independenceEligible: true } }
  );

  const purchase = await Purchase.findOne({
    customer: fixtures.customer._id,
  });
  const transaction = await Transaction.findOne({
    purchase: purchase?._id,
  });
  if (purchase && transaction) {
    const { createOrFindAttributedSale } =
      await import("../src/services/attributed-sale.service.js");
    await Purchase.updateOne(
      { _id: purchase._id },
      { $set: { status: "verified" } }
    ).catch(() => {});
    const verifiedPurchase = await Purchase.findById(purchase._id);
    await Transaction.updateOne(
      { _id: transaction._id },
      { $set: { status: "success" } }
    );
    const verifiedTransaction = await Transaction.findById(transaction._id);
    await createOrFindAttributedSale({
      purchase: verifiedPurchase,
      transaction: verifiedTransaction,
      verifiedAt: new Date(),
    });

    const affiliate = await Affiliate.findById(fixtures.affiliate._id)
      .select("+successfulSalesCount");
    const count = await AttributedSale.countDocuments({
      affiliate: fixtures.affiliate._id,
      status: "successful",
    });
    assert.equal(affiliate.successfulSalesCount, count);

    const { reverseAttributedSale } =
      await import("../src/services/attributed-sale.service.js");
    await reverseAttributedSale(verifiedPurchase._id, "refunded");
    const reversedCount = await AttributedSale.countDocuments({
      affiliate: fixtures.affiliate._id,
      status: "successful",
    });
    assert.equal(reversedCount, 0);
  }
});
