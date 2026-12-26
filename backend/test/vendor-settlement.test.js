import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import dotenv from "dotenv";
import dns from "node:dns";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { fileURLToPath } from "node:url";

dotenv.config({
  path: fileURLToPath(new URL("../src/.env", import.meta.url)),
});
dns.setServers(["1.1.1.1", "8.8.8.8"]);

import app from "../src/app.js";
import Purchase from "../src/models/purchase.model.js";
import Transaction from "../src/models/transaction.model.js";
import User from "../src/models/user.model.js";
import Vendor from "../src/models/vendor.model.js";
import VendorEarning from "../src/models/vendorEarning.model.js";
import VendorSettlement from "../src/models/vendorSettlement.model.js";
import VendorSettlementAccount from "../src/models/vendorSettlementAccount.model.js";
import {
  recordVendorRefundReversal,
  recordVendorSaleEarning,
} from "../src/services/vendor-settlement.service.js";

const baseUri = process.env.TEST_MONGODB_URI || process.env.MONGODB_URI;
assert(baseUri, "TEST_MONGODB_URI or MONGODB_URI is required");
assert(process.env.JWT_SECRET, "JWT_SECRET is required");
const testUri = `${baseUri.replace(/\/$/, "")}/profitlink_vendor_settlement_test`;
const password = "VendorSettlement123!";
const originalFlags = {
  enabled: process.env.VENDOR_SETTLEMENTS_ENABLED,
  grossConfirmed: process.env.VENDOR_SETTLEMENT_GROSS_BASIS_CONFIRMED,
};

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

const clearFinancials = async () => {
  await VendorSettlement.collection.deleteMany({});
  await VendorEarning.collection.deleteMany({});
  await VendorSettlementAccount.deleteMany({});
  await Transaction.deleteMany({});
  await Purchase.deleteMany({});
};

const createSale = async ({
  vendor = fixtures.vendor,
  customer = fixtures.customer,
  amountKobo = 1000,
  transactionStatus = "success",
  purchaseStatus = "verified",
}) => {
  const purchase = await Purchase.create({
    customer: customer._id,
    product: new mongoose.Types.ObjectId(),
    vendor: vendor._id,
    amount: amountKobo / 100,
    currency: "NGN",
    status: purchaseStatus,
    refundStatus: "none",
    downloadLimit: 5,
  });
  const transaction = await Transaction.create({
    customer: customer._id,
    purchase: purchase._id,
    product: purchase.product,
    vendor: vendor._id,
    provider: "paystack",
    providerReference: `PFL-VENDOR-${new mongoose.Types.ObjectId()}`,
    amount: amountKobo,
    currency: "NGN",
    status: transactionStatus,
    ...(transactionStatus === "success"
      ? { paidAt: new Date(), verifiedAt: new Date() }
      : {}),
    refundStatus: "none",
  });
  return { purchase, transaction };
};

const addSaleEarning = async (options = {}) => {
  const sale = await createSale(options);
  await recordVendorSaleEarning({
    purchaseId: sale.purchase._id,
    transactionId: sale.transaction._id,
  });
  return sale;
};

const requestSettlement = (amountKobo, idempotencyKey) =>
  request("/api/vendors/me/settlements", {
    method: "POST",
    token: tokenFor(fixtures.vendorUser),
    body: { amountKobo, idempotencyKey },
  });

before(async () => {
  process.env.VENDOR_SETTLEMENTS_ENABLED = "true";
  process.env.VENDOR_SETTLEMENT_GROSS_BASIS_CONFIRMED = "true";
  await mongoose.connect(testUri);
  await clearFinancials();
  await Vendor.deleteMany({});
  await User.deleteMany({
    email: { $regex: /^vendor-settlement-(admin|vendor|other|customer)(@|-)/ },
  });

  const admin = await User.create({
    firstName: "Settlement",
    lastName: "Admin",
    email: "vendor-settlement-admin@example.com",
    password,
    role: "admin",
    status: "active",
  });
  const vendorUser = await User.create({
    firstName: "Settlement",
    lastName: "Vendor",
    email: "vendor-settlement-vendor@example.com",
    password,
    role: "vendor",
    status: "active",
  });
  const otherUser = await User.create({
    firstName: "Other",
    lastName: "Vendor",
    email: "vendor-settlement-other@example.com",
    password,
    role: "vendor",
    status: "active",
  });
  const customer = await User.create({
    firstName: "Settlement",
    lastName: "Customer",
    email: "vendor-settlement-customer@example.com",
    password,
    role: "customer",
    status: "active",
  });
  const vendor = await Vendor.create({
    user: vendorUser._id,
    businessName: "Settlement Test Vendor",
    businessEmail: vendorUser.email,
    businessPhone: "+15550000800",
    businessAddress: "800 Settlement Street",
    status: "approved",
  });
  const otherVendor = await Vendor.create({
    user: otherUser._id,
    businessName: "Other Settlement Vendor",
    businessEmail: otherUser.email,
    businessPhone: "+15550000801",
    businessAddress: "801 Settlement Street",
    status: "approved",
  });
  fixtures = { admin, vendorUser, otherUser, customer, vendor, otherVendor };

  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await clearFinancials();
  await Vendor.deleteMany({});
  await User.deleteMany({
    email: { $regex: /^vendor-settlement-(admin|vendor|other|customer)(@|-)/ },
  });
  await mongoose.disconnect();
  if (originalFlags.enabled === undefined) {
    delete process.env.VENDOR_SETTLEMENTS_ENABLED;
  } else {
    process.env.VENDOR_SETTLEMENTS_ENABLED = originalFlags.enabled;
  }
  if (originalFlags.grossConfirmed === undefined) {
    delete process.env.VENDOR_SETTLEMENT_GROSS_BASIS_CONFIRMED;
  } else {
    process.env.VENDOR_SETTLEMENT_GROSS_BASIS_CONFIRMED =
      originalFlags.grossConfirmed;
  }
});

test("only successful verified NGN payments create immutable idempotent vendor earnings", async () => {
  await clearFinancials();
  const successful = await addSaleEarning({ amountKobo: 1001 });
  await recordVendorSaleEarning({
    purchaseId: successful.purchase._id,
    transactionId: successful.transaction._id,
  });
  const pending = await createSale({
    transactionStatus: "pending",
    purchaseStatus: "pending",
  });
  await recordVendorSaleEarning({
    purchaseId: pending.purchase._id,
    transactionId: pending.transaction._id,
  });
  const failed = await createSale({
    transactionStatus: "failed",
    purchaseStatus: "pending",
  });
  await recordVendorSaleEarning({
    purchaseId: failed.purchase._id,
    transactionId: failed.transaction._id,
  });
  assert.equal(
    await VendorEarning.countDocuments({ kind: "sale_gross" }),
    1
  );
  assert.equal(
    (await VendorEarning.findOne({ kind: "sale_gross" })).amountKobo,
    1001
  );
  const entry = await VendorEarning.findOne({ kind: "sale_gross" });
  await assert.rejects(
    () => VendorEarning.updateOne({ _id: entry._id }, { $set: { amountKobo: 1 } }),
    /immutable/
  );
});

test("vendor earnings endpoint shows gross receipts without using affiliate commission ledger", async () => {
  await clearFinancials();
  await addSaleEarning({ amountKobo: 1234 });
  const response = await request("/api/vendors/me/earnings", {
    token: tokenFor(fixtures.vendorUser),
  });
  assert.equal(response.status, 200);
  assert.equal(response.body.data.summary.grossPaidSalesKobo, "1234");
  assert.equal(response.body.data.summary.availableSettlementBalanceKobo, "1234");
  assert.equal(response.body.data.earnings.length, 1);

  const other = await request("/api/vendors/me/earnings", {
    token: tokenFor(fixtures.otherUser),
  });
  assert.equal(other.status, 200);
  assert.equal(other.body.data.summary.grossPaidSalesKobo, "0");
});

test("partial refunds hold the full sale until settlement allocation policy is defined", async () => {
  await clearFinancials();
  const sale = await addSaleEarning({ amountKobo: 1000 });
  await Transaction.updateOne(
    { _id: sale.transaction._id },
    { $set: { refundStatus: "partial", refundedAmount: 100 } }
  );
  await Purchase.updateOne(
    { _id: sale.purchase._id },
    { $set: { refundStatus: "partial", refundedAmount: 100 } }
  );
  const response = await request("/api/vendors/me/earnings", {
    token: tokenFor(fixtures.vendorUser),
  });
  assert.equal(response.status, 200);
  assert.equal(response.body.data.summary.refundHoldKobo, "1000");
  assert.equal(response.body.data.summary.availableSettlementBalanceKobo, "0");
  assert.equal(response.body.data.summary.unconfiguredGrossBalanceKobo, "0");
});

test("full refund appends one reversal and removes the sale from settlement funds", async () => {
  await clearFinancials();
  const sale = await addSaleEarning({ amountKobo: 2005 });
  await Transaction.updateOne(
    { _id: sale.transaction._id },
    { $set: { status: "refunded", refundStatus: "full", refundedAmount: 2005 } }
  );
  await Purchase.updateOne(
    { _id: sale.purchase._id },
    { $set: { status: "refunded", refundStatus: "full", refundedAmount: 2005 } }
  );
  await recordVendorRefundReversal({ purchaseId: sale.purchase._id });
  await recordVendorRefundReversal({ purchaseId: sale.purchase._id });
  assert.equal(
    await VendorEarning.countDocuments({ kind: "refund_reversal" }),
    1
  );
  const summary = await request("/api/vendors/me/earnings", {
    token: tokenFor(fixtures.vendorUser),
  });
  assert.equal(summary.body.data.summary.grossRefundReversalsKobo, "2005");
  assert.equal(summary.body.data.summary.availableSettlementBalanceKobo, "0");
});

test("settlement gate blocks unconfirmed gross basis and insufficient requests", async () => {
  await clearFinancials();
  await addSaleEarning({ amountKobo: 1000 });
  process.env.VENDOR_SETTLEMENT_GROSS_BASIS_CONFIRMED = "false";
  const disabled = await requestSettlement(100, "vendor-settlement-disabled");
  assert.equal(disabled.status, 503);
  process.env.VENDOR_SETTLEMENT_GROSS_BASIS_CONFIRMED = "true";

  const insufficient = await requestSettlement(1001, "vendor-settlement-short");
  assert.equal(insufficient.status, 409);
  const pending = await requestSettlement(100, "vendor-settlement-gate-002");
  assert.equal(pending.status, 201);
  process.env.VENDOR_SETTLEMENTS_ENABLED = "false";
  const blockedApproval = await request(
    `/api/admin/vendor-settlements/${pending.body.data.settlement.id}/approve`,
    {
      method: "PATCH",
      token: tokenFor(fixtures.admin),
      body: {},
    }
  );
  assert.equal(blockedApproval.status, 503);
  process.env.VENDOR_SETTLEMENTS_ENABLED = "true";
});

test("settlement requests reserve kobo idempotently and concurrent requests cannot overspend", async () => {
  await clearFinancials();
  await addSaleEarning({ amountKobo: 1000 });
  const first = await requestSettlement(700, "vendor-settlement-once-01");
  assert.equal(first.status, 201);
  const duplicate = await requestSettlement(700, "vendor-settlement-once-01");
  assert.equal(duplicate.status, 200);
  assert.equal(
    duplicate.body.data.settlement.id,
    first.body.data.settlement.id
  );
  const changed = await requestSettlement(600, "vendor-settlement-once-01");
  assert.equal(changed.status, 409);

  const concurrent = await Promise.all([
    requestSettlement(200, "vendor-settlement-race-01"),
    requestSettlement(200, "vendor-settlement-race-02"),
  ]);
  assert.deepEqual(
    concurrent.map((response) => response.status).sort(),
    [201, 409]
  );
  const summary = await request("/api/vendors/me/earnings", {
    token: tokenFor(fixtures.vendorUser),
  });
  const accepted = 700 + concurrent.find((response) => response.status === 201)
    .body.data.settlement.amountKobo;
  assert.equal(summary.body.data.summary.availableSettlementBalanceKobo, "100");
  assert.equal(summary.body.data.summary.pendingSettlementKobo, String(accepted));
});

test("rejection and cancellation release reservations; vendors cannot inspect another vendor's records", async () => {
  await clearFinancials();
  await addSaleEarning({ amountKobo: 1000 });
  const first = await requestSettlement(300, "vendor-settlement-reject-01");
  const id = first.body.data.settlement.id;
  const otherAccess = await request(
    `/api/vendors/me/settlements/${id}`,
    { token: tokenFor(fixtures.otherUser) }
  );
  assert.equal(otherAccess.status, 404);

  const rejected = await request(
    `/api/admin/vendor-settlements/${id}/reject`,
    {
      method: "PATCH",
      token: tokenFor(fixtures.admin),
      body: { reason: "Settlement needs review." },
    }
  );
  assert.equal(rejected.status, 200);
  const second = await requestSettlement(200, "vendor-settlement-cancel-01");
  const cancelled = await request(
    `/api/vendors/me/settlements/${second.body.data.settlement.id}/cancel`,
    {
      method: "PATCH",
      token: tokenFor(fixtures.vendorUser),
    }
  );
  assert.equal(cancelled.status, 200);
  const summary = await request("/api/vendors/me/earnings", {
    token: tokenFor(fixtures.vendorUser),
  });
  assert.equal(summary.body.data.summary.availableSettlementBalanceKobo, "1000");
  assert.equal(summary.body.data.summary.pendingSettlementKobo, "0");
});

test("admin controls payouts, duplicate payouts are rejected, and failed payouts release funds", async () => {
  await clearFinancials();
  await addSaleEarning({ amountKobo: 1000 });
  const first = await requestSettlement(400, "vendor-settlement-paid-01");
  const id = first.body.data.settlement.id;
  const denied = await request(`/api/admin/vendor-settlements/${id}/approve`, {
    method: "PATCH",
    token: tokenFor(fixtures.vendorUser),
    body: {},
  });
  assert.equal(denied.status, 403);
  assert.equal(
    (await request("/api/admin/vendor-settlements", {
      token: tokenFor(fixtures.vendorUser),
    })).status,
    403
  );

  assert.equal(
    (await request(`/api/admin/vendor-settlements/${id}/approve`, {
      method: "PATCH",
      token: tokenFor(fixtures.admin),
      body: {},
    })).status,
    200
  );
  assert.equal(
    (await request(`/api/admin/vendor-settlements/${id}/processing`, {
      method: "PATCH",
      token: tokenFor(fixtures.admin),
      body: {},
    })).status,
    200
  );
  assert.equal(
    (await request(`/api/admin/vendor-settlements/${id}/paid`, {
      method: "PATCH",
      token: tokenFor(fixtures.admin),
      body: { payoutReference: "VENDOR-PAYOUT-001" },
    })).status,
    200
  );
  assert.equal(
    (await request(`/api/admin/vendor-settlements/${id}/paid`, {
      method: "PATCH",
      token: tokenFor(fixtures.admin),
      body: { payoutReference: "VENDOR-PAYOUT-001" },
    })).status,
    409
  );
  const paidSummary = await request("/api/vendors/me/earnings", {
    token: tokenFor(fixtures.vendorUser),
  });
  assert.equal(paidSummary.body.data.summary.totalPaidSettlementsKobo, "400");
  assert.equal(paidSummary.body.data.summary.availableSettlementBalanceKobo, "600");

  const failedRequest = await requestSettlement(200, "vendor-settlement-failed-01");
  const failedId = failedRequest.body.data.settlement.id;
  await request(`/api/admin/vendor-settlements/${failedId}/approve`, {
    method: "PATCH",
    token: tokenFor(fixtures.admin),
    body: {},
  });
  await request(`/api/admin/vendor-settlements/${failedId}/processing`, {
    method: "PATCH",
    token: tokenFor(fixtures.admin),
    body: {},
  });
  const failed = await request(`/api/admin/vendor-settlements/${failedId}/failed`, {
    method: "PATCH",
    token: tokenFor(fixtures.admin),
    body: { reason: "Payout was not completed." },
  });
  assert.equal(failed.status, 200);
  const afterFailure = await request("/api/vendors/me/earnings", {
    token: tokenFor(fixtures.vendorUser),
  });
  assert.equal(afterFailure.body.data.summary.availableSettlementBalanceKobo, "600");
});

test("refund after a pending settlement blocks payout until admin releases it", async () => {
  await clearFinancials();
  const sale = await addSaleEarning({ amountKobo: 800 });
  const settlement = await requestSettlement(500, "vendor-settlement-refund-01");
  const id = settlement.body.data.settlement.id;
  await Transaction.updateOne(
    { _id: sale.transaction._id },
    { $set: { status: "refunded", refundStatus: "full", refundedAmount: 800 } }
  );
  await Purchase.updateOne(
    { _id: sale.purchase._id },
    { $set: { status: "refunded", refundStatus: "full", refundedAmount: 800 } }
  );
  await recordVendorRefundReversal({ purchaseId: sale.purchase._id });
  const approval = await request(`/api/admin/vendor-settlements/${id}/approve`, {
    method: "PATCH",
    token: tokenFor(fixtures.admin),
    body: {},
  });
  assert.equal(approval.status, 409);
  const rejected = await request(`/api/admin/vendor-settlements/${id}/reject`, {
    method: "PATCH",
    token: tokenFor(fixtures.admin),
    body: { reason: "Sale was refunded." },
  });
  assert.equal(rejected.status, 200);
});

test("refund after payout preserves history and reports recovery exposure without clawback", async () => {
  await clearFinancials();
  const sale = await addSaleEarning({ amountKobo: 800 });
  const settlement = await requestSettlement(500, "vendor-settlement-paid-refund");
  const id = settlement.body.data.settlement.id;
  await request(`/api/admin/vendor-settlements/${id}/approve`, {
    method: "PATCH",
    token: tokenFor(fixtures.admin),
    body: {},
  });
  await request(`/api/admin/vendor-settlements/${id}/processing`, {
    method: "PATCH",
    token: tokenFor(fixtures.admin),
    body: {},
  });
  assert.equal(
    (await request(`/api/admin/vendor-settlements/${id}/paid`, {
      method: "PATCH",
      token: tokenFor(fixtures.admin),
      body: { payoutReference: "VENDOR-PAYOUT-REFUND-001" },
    })).status,
    200
  );

  await Transaction.updateOne(
    { _id: sale.transaction._id },
    { $set: { status: "refunded", refundStatus: "full", refundedAmount: 800 } }
  );
  await Purchase.updateOne(
    { _id: sale.purchase._id },
    { $set: { status: "refunded", refundStatus: "full", refundedAmount: 800 } }
  );
  await recordVendorRefundReversal({ purchaseId: sale.purchase._id });
  const summary = await request("/api/vendors/me/earnings", {
    token: tokenFor(fixtures.vendorUser),
  });
  assert.equal(summary.body.data.summary.totalPaidSettlementsKobo, "500");
  assert.equal(summary.body.data.summary.grossRefundReversalsKobo, "800");
  assert.equal(summary.body.data.summary.availableSettlementBalanceKobo, "0");
  assert.equal(summary.body.data.summary.recoveryExposureKobo, "500");
  assert.equal(summary.body.data.summary.requiresReview, true);
});

test("vendor settlement history is paginated and admin reconciliation is idempotent", async () => {
  await clearFinancials();
  const sale = await addSaleEarning({ amountKobo: 1001 });
  await VendorEarning.collection.deleteOne({
    transaction: sale.transaction._id,
    kind: "sale_gross",
  });
  const vendor = await request("/api/vendors/me/settlements", {
    token: tokenFor(fixtures.vendorUser),
  });
  assert.equal(vendor.status, 200);
  assert.equal(vendor.body.data.pagination.total, 0);
  const unauthorized = await request(
    "/api/admin/vendor-settlements/reconcile-earnings",
    { method: "POST", token: tokenFor(fixtures.vendorUser) }
  );
  assert.equal(unauthorized.status, 403);
  const first = await request(
    "/api/admin/vendor-settlements/reconcile-earnings?limit=10",
    { method: "POST", token: tokenFor(fixtures.admin) }
  );
  assert.equal(first.status, 200);
  assert.equal(first.body.data.salesCreated, 1);
  const earnings = await request(
    `/api/admin/vendor-settlements/earnings?vendorId=${fixtures.vendor._id}`,
    { token: tokenFor(fixtures.admin) }
  );
  assert.equal(earnings.status, 200);
  assert.equal(earnings.body.data.earnings.length, 1);
  const second = await request(
    "/api/admin/vendor-settlements/reconcile-earnings?limit=10",
    { method: "POST", token: tokenFor(fixtures.admin) }
  );
  assert.equal(second.status, 200);
  assert.equal(second.body.data.salesCreated, 0);
});

test("vendors cannot settle another vendor's receipts and requests remain gated", async () => {
  await clearFinancials();
  await addSaleEarning({ vendor: fixtures.otherVendor, amountKobo: 400 });
  const own = await request("/api/vendors/me/earnings", {
    token: tokenFor(fixtures.vendorUser),
  });
  assert.equal(own.body.data.summary.grossPaidSalesKobo, "0");

  process.env.VENDOR_SETTLEMENTS_ENABLED = "false";
  const disabled = await requestSettlement(1, "vendor-settlement-gate-001");
  assert.equal(disabled.status, 503);
  process.env.VENDOR_SETTLEMENTS_ENABLED = "true";
});
