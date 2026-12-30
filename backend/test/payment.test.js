import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import mongoose from "mongoose";
import { testDatabaseUri } from "./helpers/test-database.js";
import jwt from "jsonwebtoken";

import app from "../src/app.js";
import User from "../src/models/user.model.js";
import Vendor from "../src/models/vendor.model.js";
import Product from "../src/models/product.model.js";
import Category from "../src/models/category.model.js";
import Purchase from "../src/models/purchase.model.js";
import Download from "../src/models/download.model.js";
import Transaction from "../src/models/transaction.model.js";
import WebhookEvent from "../src/models/webhook-event.model.js";
import VendorEarning from "../src/models/vendorEarning.model.js";
import RefundRecord from "../src/models/refundRecord.model.js";
import {
  verifyPaystackWebhookSignature,
  initializePaystackTransaction,
} from "../src/services/paystack.service.js";

const testUri = testDatabaseUri("profitlink_payment_test");
const password = "PaystackTest123!";

let appServer;
let gatewayServer;
let appUrl;
let gatewayUrl;
let fixtures;
const createNewSignatureHeader = (raw, secret, timestamp = Math.floor(Date.now() / 1000)) => {
  const digest = crypto
    .createHmac("sha512", secret)
    .update(Buffer.concat([
      Buffer.from(`${timestamp}.`, "ascii"),
      Buffer.isBuffer(raw) ? raw : Buffer.from(raw),
    ]))
    .digest("hex");
  return `t=${timestamp},v1=${digest}`;
};

const originals = {
  nodeEnv: process.env.NODE_ENV,
  storageProvider: process.env.STORAGE_PROVIDER,
  secret: process.env.PAYSTACK_SECRET_KEY,
  webhookSecret: process.env.PAYSTACK_WEBHOOK_SECRET,
  baseUrl: process.env.PAYSTACK_API_BASE_URL,
  currency: process.env.PAYSTACK_CURRENCY,
  purchaseCurrency: process.env.PURCHASE_CURRENCY,
};

const request = async (urlPath, { method = "GET", token, body } = {}) => {
  const response = await fetch(`${appUrl}${urlPath}`, {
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
  process.env.NODE_ENV = "test";
  process.env.STORAGE_PROVIDER = "local";
  process.env.PAYSTACK_SECRET_KEY = "test-paystack-secret";
  process.env.PAYSTACK_WEBHOOK_SECRET = "test-paystack-webhook-secret";
  process.env.PAYSTACK_CURRENCY = "NGN";
  process.env.PURCHASE_CURRENCY = "NGN";

  gatewayServer = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => {
      res.setHeader("content-type", "application/json");
      if (req.method === "POST" && req.url === "/transaction/initialize") {
        const input = JSON.parse(raw || "{}");
        if (!input.email || !input.amount || input.amount <= 0) {
          res.statusCode = 400;
          res.end(JSON.stringify({ status: false }));
          return;
        }
        res.statusCode = 200;
        res.end(
          JSON.stringify({
            status: true,
            data: {
              authorization_url: "https://checkout.test.local/pay",
              access_code: "test-access-code",
            },
          })
        );
        return;
      }

      if (req.method === "GET" && req.url.startsWith("/transaction/verify/")) {
        const reference = decodeURIComponent(req.url.split("/").pop());
        if (reference.includes("failed")) {
          res.statusCode = 200;
          res.end(JSON.stringify({ status: true, data: { reference, status: "failed", amount: 249900, currency: "NGN" } }));
          return;
        }
        if (reference.includes("wrongamount")) {
          res.statusCode = 200;
          res.end(JSON.stringify({ status: true, data: { reference, status: "success", amount: 1, currency: "NGN", id: 1001 } }));
          return;
        }
        if (reference.includes("wrongcurrency")) {
          res.statusCode = 200;
          res.end(JSON.stringify({ status: true, data: { reference, status: "success", amount: 249900, currency: "USD", id: 1002 } }));
          return;
        }
        if (reference.includes("wrongreference")) {
          res.statusCode = 200;
          res.end(JSON.stringify({ status: true, data: { reference: "different-reference", status: "success", amount: 249900, currency: "NGN", id: 1003 } }));
          return;
        }
        res.statusCode = 200;
        res.end(
          JSON.stringify({
            status: true,
            data: {
              id: 12345,
              reference,
              status: "success",
              amount: 249900,
              currency: "NGN",
              channel: "card",
              gateway_response: "Successful",
              paid_at: new Date().toISOString(),
            },
          })
        );
        return;
      }

      res.statusCode = 404;
      res.end(JSON.stringify({ status: false }));
    });
  });
  await new Promise((resolve) => gatewayServer.listen(0, "127.0.0.1", resolve));
  const gatewayAddress = gatewayServer.address();
  gatewayUrl = `http://127.0.0.1:${gatewayAddress.port}`;
  process.env.PAYSTACK_API_BASE_URL = gatewayUrl;

  await mongoose.connect(testUri);
  await Transaction.deleteMany({});
  await VendorEarning.collection.deleteMany({});
  await RefundRecord.collection.deleteMany({});
  await WebhookEvent.deleteMany({});
  await Download.deleteMany({});
  await Purchase.deleteMany({});
  await Product.deleteMany({});
  await Vendor.deleteMany({});
  await Category.deleteMany({});
  await User.deleteMany({
    email: {
      $regex: /^paystack-(admin|customer|customer2|vendor)(@|-)/,
    },
  });

  const admin = await User.create({
    firstName: "Paystack",
    lastName: "Admin",
    email: "paystack-admin@example.com",
    password,
    role: "admin",
    status: "active",
  });
  const customer = await User.create({
    firstName: "Paystack",
    lastName: "Customer",
    email: "paystack-customer@example.com",
    password,
    role: "customer",
    status: "active",
  });
  const customer2 = await User.create({
    firstName: "Paystack",
    lastName: "CustomerTwo",
    email: "paystack-customer2@example.com",
    password,
    role: "customer",
    status: "active",
  });
  const vendorUser = await User.create({
    firstName: "Paystack",
    lastName: "Vendor",
    email: "paystack-vendor@example.com",
    password,
    role: "vendor",
    status: "active",
  });
  const vendor = await Vendor.create({
    user: vendorUser._id,
    businessName: "Paystack Test Vendor",
    businessEmail: "paystack-vendor@example.com",
    businessPhone: "+15550000200",
    businessAddress: "200 Paystack Street",
    status: "approved",
  });
  const category = await Category.create({
    name: "Paystack",
    slug: "paystack",
    isActive: true,
  });
  const product = await Product.create({
    title: "Paystack Test Ebook",
    slug: "paystack-test-ebook",
    description: "A sufficiently detailed Paystack test ebook description.",
    price: 2499,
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
    amount: 2499,
    currency: "NGN",
    status: "pending",
    downloadLimit: 5,
  });
  const otherPurchase = await Purchase.create({
    customer: customer2._id,
    product: product._id,
    vendor: vendor._id,
    amount: 2499,
    currency: "NGN",
    status: "pending",
    downloadLimit: 5,
  });

  fixtures = {
    admin,
    customer,
    customer2,
    vendorUser,
    vendor,
    category,
    product,
    purchase,
    otherPurchase,
  };

  appServer = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => appServer.once("listening", resolve));
  appUrl = `http://127.0.0.1:${appServer.address().port}`;
});

after(async () => {
  if (appServer) await new Promise((resolve) => appServer.close(resolve));
  if (gatewayServer) await new Promise((resolve) => gatewayServer.close(resolve));
  await mongoose.connect(testUri).catch(() => {});
  await Transaction.deleteMany({});
  await VendorEarning.collection.deleteMany({});
  await RefundRecord.collection.deleteMany({});
  await WebhookEvent.deleteMany({});
  await Download.deleteMany({});
  await Purchase.deleteMany({});
  await Product.deleteMany({});
  await Vendor.deleteMany({});
  await Category.deleteMany({});
  await User.deleteMany({
    email: { $regex: /^paystack-(admin|customer|customer2|vendor)(@|-)/ },
  });
  await mongoose.disconnect();

  if (originals.nodeEnv) process.env.NODE_ENV = originals.nodeEnv;
  else delete process.env.NODE_ENV;
  if (originals.storageProvider) process.env.STORAGE_PROVIDER = originals.storageProvider;
  else delete process.env.STORAGE_PROVIDER;
  if (originals.secret) process.env.PAYSTACK_SECRET_KEY = originals.secret;
  else delete process.env.PAYSTACK_SECRET_KEY;
  if (originals.webhookSecret) process.env.PAYSTACK_WEBHOOK_SECRET = originals.webhookSecret;
  else delete process.env.PAYSTACK_WEBHOOK_SECRET;
  if (originals.baseUrl) process.env.PAYSTACK_API_BASE_URL = originals.baseUrl;
  else delete process.env.PAYSTACK_API_BASE_URL;
  if (originals.currency) process.env.PAYSTACK_CURRENCY = originals.currency;
  else delete process.env.PAYSTACK_CURRENCY;
  if (originals.purchaseCurrency) {
    process.env.PURCHASE_CURRENCY = originals.purchaseCurrency;
  } else {
    delete process.env.PURCHASE_CURRENCY;
  }
});

test("payment initialization requires authentication", async () => {
  const response = await request("/api/payments", {
    method: "POST",
    body: { purchaseId: String(fixtures.purchase._id) },
  });
  assert.equal(response.status, 401);
});

test("customer initializes payment for own pending purchase", async () => {
  const response = await request("/api/payments", {
    method: "POST",
    token: tokenFor(fixtures.customer),
    body: {
      purchaseId: String(fixtures.purchase._id),
      amount: 1,
      email: "fake@example.com",
    },
  });
  assert.equal(response.status, 400);

  const valid = await request("/api/payments", {
    method: "POST",
    token: tokenFor(fixtures.customer),
    body: { purchaseId: String(fixtures.purchase._id) },
  });
  assert.equal(valid.status, 201);
  assert.ok(valid.body.data.authorizationUrl);
  assert.equal(valid.body.data.status, "pending");
  assert.match(valid.body.data.reference, /^PFL-/);

  fixtures.transaction = await Transaction.findOne({
    customer: fixtures.customer._id,
  });
  assert.equal(fixtures.transaction.amount, 249900);
  assert.equal(fixtures.transaction.currency, "NGN");
});

test("payment initialization rejects mismatched configured currencies", async () => {
  process.env.PURCHASE_CURRENCY = "USD";
  try {
    const response = await request("/api/payments", {
      method: "POST",
      token: tokenFor(fixtures.customer2),
      body: { purchaseId: String(fixtures.otherPurchase._id) },
    });
    assert.equal(response.status, 503);
    assert.equal(
      await Transaction.countDocuments({ purchase: fixtures.otherPurchase._id }),
      0
    );
  } finally {
    process.env.PURCHASE_CURRENCY = "NGN";
  }
});

test("customer cannot initialize another customer's purchase", async () => {
  const response = await request("/api/payments", {
    method: "POST",
    token: tokenFor(fixtures.customer),
    body: { purchaseId: String(fixtures.otherPurchase._id) },
  });
  assert.equal(response.status, 404);
});

test("vendor cannot initialize customer payment", async () => {
  const response = await request("/api/payments", {
    method: "POST",
    token: tokenFor(fixtures.vendorUser),
    body: { purchaseId: String(fixtures.purchase._id) },
  });
  assert.equal(response.status, 403);
});

test("invalid purchase ID is rejected", async () => {
  const response = await request("/api/payments", {
    method: "POST",
    token: tokenFor(fixtures.customer),
    body: { purchaseId: "invalid" },
  });
  assert.equal(response.status, 400);
});

test("verified purchase cannot be paid again", async () => {
  await Purchase.updateOne(
    { _id: fixtures.purchase._id },
    { $set: { status: "verified", verifiedAt: new Date() } }
  );
  const response = await request("/api/payments", {
    method: "POST",
    token: tokenFor(fixtures.customer),
    body: { purchaseId: String(fixtures.purchase._id) },
  });
  assert.equal(response.status, 404);
  await Purchase.updateOne(
    { _id: fixtures.purchase._id },
    { $set: { status: "pending", verifiedAt: null } }
  );
});

test("customer cannot verify another customer's transaction", async () => {
  const response = await request(
    `/api/payments/verify/${fixtures.transaction.providerReference}`,
    { token: tokenFor(fixtures.customer2) }
  );
  assert.equal(response.status, 404);
});

test("concurrent purchase revocation prevents an orphan vendor earning", async () => {
  await Purchase.updateOne(
    { _id: fixtures.otherPurchase._id },
    { $set: { status: "pending", refundStatus: "none" } }
  );
  const initialized = await request("/api/payments", {
    method: "POST",
    token: tokenFor(fixtures.customer2),
    body: { purchaseId: String(fixtures.otherPurchase._id) },
  });
  assert.equal(initialized.status, 201);
  const transaction = await Transaction.findOne({
    purchase: fixtures.otherPurchase._id,
  });

  const [verification, revocation] = await Promise.all([
    request(`/api/payments/verify/${transaction.providerReference}`, {
      token: tokenFor(fixtures.customer2),
    }),
    request(`/api/purchases/${fixtures.otherPurchase._id}/status`, {
      method: "PATCH",
      token: tokenFor(fixtures.admin),
      body: { status: "revoked" },
    }),
  ]);
  assert.ok([200, 409].includes(verification.status));
  assert.ok([200, 409].includes(revocation.status));
  const earningCount = await VendorEarning.countDocuments({
    transaction: transaction._id,
    kind: "sale_gross",
  });
  const purchase = await Purchase.findById(fixtures.otherPurchase._id);
  if (purchase.status === "revoked") assert.equal(earningCount, 0);
});

test("successful Paystack verification marks transaction and purchase successful", async () => {
  const response = await request(
    `/api/payments/verify/${fixtures.transaction.providerReference}`,
    { token: tokenFor(fixtures.customer) }
  );
  assert.equal(response.status, 200, JSON.stringify(response.body));
  const transaction = await Transaction.findById(fixtures.transaction._id);
  const purchase = await Purchase.findById(fixtures.purchase._id);
  assert.equal(transaction.status, "success");
  assert.equal(purchase.status, "verified");
  assert.ok(transaction.paidAt);
  assert.ok(transaction.verifiedAt);
  const earning = await VendorEarning.findOne({
    transaction: transaction._id,
    kind: "sale_gross",
  });
  assert.equal(earning.amountKobo, transaction.amount);
  assert.equal(String(earning.vendor), String(fixtures.vendor._id));
});

test("vendor earning creation can be retried after a temporary ledger failure", async () => {
  await Purchase.updateOne(
    { _id: fixtures.purchase._id },
    { $set: { status: "pending", verifiedAt: null, paymentReference: null } }
  );
  await VendorEarning.deleteMany({
    transaction: fixtures.transaction._id,
    kind: "sale_gross",
  });

  const originalCreate = VendorEarning.create;
  let failOnce = true;
  VendorEarning.create = async function (...args) {
    if (failOnce) {
      failOnce = false;
      throw new Error("Simulated transient ledger write failure.");
    }
    return originalCreate.apply(this, args);
  };

  try {
    const first = await request(
      `/api/payments/verify/${fixtures.transaction.providerReference}`,
      { token: tokenFor(fixtures.customer) }
    );
    assert.equal(first.status, 500);
    assert.equal(
      await VendorEarning.countDocuments({
        transaction: fixtures.transaction._id,
        kind: "sale_gross",
      }),
      0
    );

    const retry = await request(
      `/api/payments/verify/${fixtures.transaction.providerReference}`,
      { token: tokenFor(fixtures.customer) }
    );
    assert.equal(retry.status, 200);
    const earning = await VendorEarning.findOne({
      transaction: fixtures.transaction._id,
      kind: "sale_gross",
    });
    assert.equal(earning.amountKobo, 249900);
    assert.equal(earning.currency, "NGN");
  } finally {
    VendorEarning.create = originalCreate;
  }
});

test("fractional-kobo purchase mismatch cannot verify payment or create earnings", async () => {
  const initialized = await request("/api/payments", {
    method: "POST",
    token: tokenFor(fixtures.customer2),
    body: { purchaseId: String(fixtures.otherPurchase._id) },
  });
  assert.equal(initialized.status, 201);
  const transaction = await Transaction.findOne({
    purchase: fixtures.otherPurchase._id,
  });
  await Purchase.updateOne(
    { _id: fixtures.otherPurchase._id },
    { $set: { amount: 2499.001 } }
  );

  try {
    const verify = await request(
      `/api/payments/verify/${transaction.providerReference}`,
      { token: tokenFor(fixtures.customer2) }
    );
    assert.equal(verify.status, 409);
    assert.equal(
      await VendorEarning.countDocuments({
        transaction: transaction._id,
        kind: "sale_gross",
      }),
      0
    );
    assert.equal((await Transaction.findById(transaction._id)).status, "pending");
    assert.equal((await Purchase.findById(fixtures.otherPurchase._id)).status, "pending");
  } finally {
    await Purchase.updateOne(
      { _id: fixtures.otherPurchase._id },
      { $set: { amount: 2499 } }
    );
    await Transaction.deleteOne({ _id: transaction._id });
  }
});

test("failed Paystack verification does not verify purchase", async () => {
  const failedPurchase = fixtures.otherPurchase;
  const initialize = await request("/api/payments", {
    method: "POST",
    token: tokenFor(fixtures.customer2),
    body: { purchaseId: String(failedPurchase._id) },
  });
  assert.equal(initialize.status, 201);
  const failedTransaction = await Transaction.findOne({
    purchase: failedPurchase._id,
  });
  await Transaction.updateOne(
    { _id: failedTransaction._id },
    { $set: { providerReference: `${failedTransaction.providerReference}-failed` } }
  );
  const verify = await request(
    `/api/payments/verify/${failedTransaction.providerReference}-failed`,
    { token: tokenFor(fixtures.customer2) }
  );
  assert.equal([400, 502].includes(verify.status), true);
  const purchase = await Purchase.findById(failedPurchase._id);
  assert.notEqual(purchase.status, "verified");
});

test("wrong amount is rejected", async () => {
  const purchase = fixtures.otherPurchase;
  await Purchase.updateOne(
    { _id: purchase._id },
    { $set: { status: "pending" } }
  );
  const transaction = await Transaction.findOne({ purchase: purchase._id });
  if (!transaction) {
    await request("/api/payments", {
      method: "POST",
      token: tokenFor(fixtures.customer2),
      body: { purchaseId: String(purchase._id) },
    });
  }
  const current = await Transaction.findOne({ purchase: purchase._id });
  await Transaction.updateOne(
    { _id: current._id },
    {
      $set: {
        status: "pending",
        providerReference: `${current.providerReference}-wrongamount`,
      },
    }
  );
  const verify = await request(
    `/api/payments/verify/${transaction.providerReference}-wrongamount`,
    { token: tokenFor(fixtures.customer2) }
  );
  assert.equal(verify.status, 400);
});

test("wrong currency is rejected", async () => {
  const purchase = fixtures.otherPurchase;
  await Purchase.updateOne(
    { _id: purchase._id },
    { $set: { status: "pending" } }
  );
  const transaction = await Transaction.findOne({ purchase: purchase._id });
  await Transaction.updateOne(
    { _id: transaction._id },
    {
      $set: {
        status: "pending",
        providerReference: `${transaction.providerReference}-wrongcurrency`,
      },
    }
  );
  const verify = await request(
    `/api/payments/verify/${transaction.providerReference}-wrongcurrency`,
    { token: tokenFor(fixtures.customer2) }
  );
  assert.equal(verify.status, 400);
});

test("wrong Paystack reference is rejected", async () => {
  const purchase = fixtures.otherPurchase;
  await Purchase.updateOne(
    { _id: purchase._id },
    { $set: { status: "pending" } }
  );
  const transaction = await Transaction.findOne({ purchase: purchase._id });
  await Transaction.updateOne(
    { _id: transaction._id },
    {
      $set: {
        status: "pending",
        providerReference: `${transaction.providerReference}-wrongreference`,
      },
    }
  );
  const verify = await request(
    `/api/payments/verify/${transaction.providerReference}-wrongreference`,
    { token: tokenFor(fixtures.customer2) }
  );
  assert.equal(verify.status, 400);
});

test("admin transaction list is protected and paginated", async () => {
  const adminResponse = await request("/api/admin/transactions", {
    token: tokenFor(fixtures.admin),
  });
  assert.equal(adminResponse.status, 200);
  assert.equal(Array.isArray(adminResponse.body.data.transactions), true);

  const customerResponse = await request("/api/admin/transactions", {
    token: tokenFor(fixtures.customer),
  });
  assert.equal(customerResponse.status, 403);
});

test("transaction history is restricted to owner", async () => {
  const owner = await request("/api/payments/my", {
    token: tokenFor(fixtures.customer),
  });
  assert.equal(owner.status, 200);

  const other = await request(`/api/payments/${fixtures.transaction._id}`, {
    token: tokenFor(fixtures.customer2),
  });
  assert.equal(other.status, 403);
});

test("invalid webhook signature is rejected", async () => {
  const raw = JSON.stringify({
    event: "charge.success",
    data: { reference: fixtures.transaction.providerReference, id: 12345 },
  });
  const response = await fetch(`${appUrl}/api/webhooks/paystack`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "paystack-signature": "invalid",
    },
    body: raw,
  });
  assert.equal(response.status, 401);
});

test("valid webhook signature verifies and duplicate is idempotent", async () => {
  const raw = JSON.stringify({
    event: "charge.success",
    data: { reference: fixtures.transaction.providerReference, id: 12345 },
  });
  const signature = createNewSignatureHeader(
    raw,
    "test-paystack-webhook-secret"
  );

  const first = await fetch(`${appUrl}/api/webhooks/paystack`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "paystack-signature": signature,
    },
    body: raw,
  });
  assert.equal([200, 409].includes(first.status), true);

  const second = await fetch(`${appUrl}/api/payments/verify/${fixtures.transaction.providerReference}`, {
    method: "GET",
    headers: {
      authorization: `Bearer ${tokenFor(fixtures.customer)}`,
    },
  });
  assert.equal(second.status, 200);
});

test("duplicate webhook events are processed once", async () => {
  const raw = JSON.stringify({
    event: "charge.success",
    data: { reference: fixtures.transaction.providerReference, id: 99001 },
  });
  const signature = createNewSignatureHeader(
    raw,
    "test-paystack-webhook-secret"
  );

  const first = await fetch(`${appUrl}/api/webhooks/paystack`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "paystack-signature": signature,
    },
    body: raw,
  });
  const second = await fetch(`${appUrl}/api/webhooks/paystack`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "paystack-signature": signature,
    },
    body: raw,
  });
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);

  const events = await WebhookEvent.countDocuments({
    eventId: `charge.success:${fixtures.transaction.providerReference}`,
  });
  assert.equal(events, 1);
  assert.equal(
    await VendorEarning.countDocuments({
      transaction: fixtures.transaction._id,
      kind: "sale_gross",
    }),
    1
  );
});

test("refund webhook revokes purchase download", async () => {
  const postRefund = async (id, amount) => {
    const raw = JSON.stringify({
      event: "refund.processed",
      data: {
        reference: fixtures.transaction.providerReference,
        id,
        amount,
        currency: "NGN",
        created_at: new Date(Date.now() - 1000).toISOString(),
      },
    });
    return fetch(`${appUrl}/api/webhooks/paystack`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "paystack-signature": createNewSignatureHeader(
          raw,
          "test-paystack-webhook-secret"
        ),
      },
      body: raw,
    });
  };
  const partialAmount = 100000;
  const partial = await postRefund(9000, partialAmount);
  assert.equal(partial.status, 200);
  let transaction = await Transaction.findById(fixtures.transaction._id);
  let purchase = await Purchase.findById(fixtures.purchase._id);
  assert.equal(transaction.refundedAmount, partialAmount);
  assert.equal(transaction.refundStatus, "partial");
  assert.equal(purchase.status, "verified");

  const duplicatePartial = await postRefund(9000, partialAmount);
  assert.equal(duplicatePartial.status, 200);
  transaction = await Transaction.findById(fixtures.transaction._id);
  assert.equal(transaction.refundedAmount, partialAmount);

  const full = await postRefund(9001, fixtures.transaction.amount - partialAmount);
  assert.equal(full.status, 200);
  transaction = await Transaction.findById(fixtures.transaction._id);
  purchase = await Purchase.findById(fixtures.purchase._id);
  assert.equal(transaction.refundedAmount, fixtures.transaction.amount);
  assert.equal(transaction.refundStatus, "full");
  assert.equal(purchase.status, "refunded");
  assert.equal(
    await RefundRecord.countDocuments({ purchase: fixtures.purchase._id }),
    2
  );
  assert.equal(
    await WebhookEvent.countDocuments({
      eventId: `refund.processed:${fixtures.transaction.providerReference}:9000`,
    }),
    1
  );
  assert.equal((await postRefund(
    9001,
    fixtures.transaction.amount - partialAmount
  )).status, 200);
  assert.equal(
    await VendorEarning.countDocuments({
      transaction: fixtures.transaction._id,
      kind: "refund_reversal",
    }),
    1
  );
});

test("legacy Paystack signature succeeds with exact raw body", () => {
  delete process.env.PAYSTACK_WEBHOOK_SECRET;
  process.env.PAYSTACK_SECRET_KEY = "test-paystack-secret";
  const raw = Buffer.from('{"event":"charge.success","data":{"reference":"legacy-ref"}}');
  const signature = crypto
    .createHmac("sha512", "test-paystack-secret")
    .update(raw)
    .digest("hex");

  assert.equal(
    verifyPaystackWebhookSignature({
      rawBody: raw,
      legacySignatureHeader: signature,
    }),
    true
  );
});

test("legacy Paystack signature rejects invalid and unsigned requests", () => {
  delete process.env.PAYSTACK_WEBHOOK_SECRET;
  process.env.PAYSTACK_SECRET_KEY = "test-paystack-secret";
  const raw = Buffer.from('{"event":"charge.success","data":{"reference":"legacy-ref"}}');

  assert.equal(
    verifyPaystackWebhookSignature({
      rawBody: raw,
      legacySignatureHeader: "0".repeat(128),
    }),
    false
  );
  assert.equal(
    verifyPaystackWebhookSignature({
      rawBody: raw,
    }),
    false
  );
});

test("new signing-secret verification succeeds and rejects stale timestamps", () => {
  process.env.PAYSTACK_WEBHOOK_SECRET = "test-new-webhook-secret";
  process.env.PAYSTACK_SECRET_KEY = "test-paystack-secret";
  const raw = Buffer.from('{"event":"charge.success","data":{"reference":"new-ref"}}');
  const timestamp = Math.floor(Date.now() / 1000);
  const signed = `${timestamp}.${raw.toString("utf8")}`;
  const digest = crypto
    .createHmac("sha512", "test-new-webhook-secret")
    .update(signed)
    .digest("hex");

  assert.equal(
    verifyPaystackWebhookSignature({
      rawBody: raw,
      signatureHeader: `t=${timestamp},v1=${digest}`,
    }),
    true
  );
  assert.equal(
    verifyPaystackWebhookSignature({
      rawBody: raw,
      signatureHeader: `t=${timestamp - 600},v1=${digest}`,
    }),
    false
  );

  delete process.env.PAYSTACK_WEBHOOK_SECRET;
});

test("new signing-secret accepts one matching v1 during signature rotation", () => {
  process.env.PAYSTACK_WEBHOOK_SECRET = "test-new-webhook-secret";
  process.env.PAYSTACK_SECRET_KEY = "test-paystack-secret";
  const raw = Buffer.from('{"event":"charge.success","data":{"reference":"rotation-ref"}}');
  const timestamp = Math.floor(Date.now() / 1000);
  const signed = `${timestamp}.${raw.toString("utf8")}`;
  const matching = crypto
    .createHmac("sha512", "test-new-webhook-secret")
    .update(Buffer.concat([
      Buffer.from(`${timestamp}.`, "ascii"),
      raw,
    ]))
    .digest("hex");

  assert.equal(
    verifyPaystackWebhookSignature({
      rawBody: raw,
      signatureHeader: `t=${timestamp},v1=${"0".repeat(128)},v1=${matching}`,
    }),
    true
  );

  delete process.env.PAYSTACK_WEBHOOK_SECRET;
});

test("new signing-secret rejects timestamps more than 300 seconds in either direction", () => {
  process.env.PAYSTACK_WEBHOOK_SECRET = "test-new-webhook-secret";
  const raw = Buffer.from('{"event":"charge.success","data":{"reference":"tolerance-ref"}}');
  const pastTimestamp = Math.floor(Date.now() / 1000) - 301;
  const futureTimestamp = Math.floor(Date.now() / 1000) + 301;

  for (const timestamp of [pastTimestamp, futureTimestamp]) {
    const signed = Buffer.concat([
      Buffer.from(`${timestamp}.`, "ascii"),
      raw,
    ]);
    const digest = crypto
      .createHmac("sha512", "test-new-webhook-secret")
      .update(signed)
      .digest("hex");
    assert.equal(
      verifyPaystackWebhookSignature({
        rawBody: raw,
        signatureHeader: `t=${timestamp},v1=${digest}`,
      }),
      false
    );
  }

  delete process.env.PAYSTACK_WEBHOOK_SECRET;
});

test("invalid Paystack-Signature cannot fall back to legacy verification", () => {
  process.env.PAYSTACK_WEBHOOK_SECRET = "test-new-webhook-secret";
  process.env.PAYSTACK_SECRET_KEY = "test-paystack-secret";
  const raw = Buffer.from('{"event":"charge.success","data":{"reference":"no-fallback-ref"}}');
  const legacyDigest = crypto
    .createHmac("sha512", "test-paystack-secret")
    .update(raw)
    .digest("hex");

  assert.equal(
    verifyPaystackWebhookSignature({
      rawBody: raw,
      signatureHeader: legacyDigest,
      legacySignatureHeader: legacyDigest,
    }),
    false
  );

  delete process.env.PAYSTACK_WEBHOOK_SECRET;
});

test("missing webhook signing secret still uses legacy secret securely", () => {
  delete process.env.PAYSTACK_WEBHOOK_SECRET;
  process.env.PAYSTACK_SECRET_KEY = "test-paystack-secret";
  const raw = Buffer.from('{"event":"refund.processed","data":{"reference":"refund-ref"}}');
  const signature = crypto
    .createHmac("sha512", "test-paystack-secret")
    .update(raw)
    .digest("hex");

  assert.equal(
    verifyPaystackWebhookSignature({
      rawBody: raw,
      legacySignatureHeader: signature,
    }),
    true
  );
  assert.equal(
    verifyPaystackWebhookSignature({
      rawBody: raw,
      signatureHeader: signature,
      legacySignatureHeader: null,
    }),
    false
  );
});

test("missing callback URL is omitted from Paystack initialization payload", async () => {
  delete process.env.PAYSTACK_CALLBACK_URL;
  process.env.PAYSTACK_SECRET_KEY = "test-paystack-secret";
  process.env.PAYSTACK_API_BASE_URL = gatewayUrl;

  const result = await initializePaystackTransaction({
    email: "paystack-callback-test@example.com",
    amount: 249900,
    currency: "NGN",
    reference: "PFL-CALLBACK-TEST",
    callbackUrl: null,
  });
  assert.ok(result.authorizationUrl);
});

test("Paystack API override rejects an untrusted host before sending credentials", async () => {
  const previousBaseUrl = process.env.PAYSTACK_API_BASE_URL;
  process.env.PAYSTACK_API_BASE_URL = "https://untrusted.example";
  try {
    await assert.rejects(
      initializePaystackTransaction({
        email: "customer@example.test",
        amount: 1000,
        currency: "NGN",
        reference: "PAYSTACK-HOST-TEST",
      }),
      /Paystack API base URL is not permitted/
    );
  } finally {
    process.env.PAYSTACK_API_BASE_URL = previousBaseUrl || gatewayUrl;
  }
});
