import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { testDatabaseUri } from "./helpers/test-database.js";
import jwt from "jsonwebtoken";
import { randomUUID } from "node:crypto";

import app from "../src/app.js";
import Product from "../src/models/product.model.js";
import Purchase from "../src/models/purchase.model.js";
import Transaction from "../src/models/transaction.model.js";
import User from "../src/models/user.model.js";
import Vendor from "../src/models/vendor.model.js";
import VendorEarning from "../src/models/vendorEarning.model.js";

const testUri = testDatabaseUri("profitlink_admin_reporting_test");
const runId = randomUUID();
const testEmail = (role) => `${role}-${runId}@admin-report.example.com`;
const password = "AdminReportingTest123!";

let server;
let baseUrl;
let fixtures;

const request = async (urlPath, { token, method = "GET" } = {}) => {
  const response = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
  return { status: response.status, body: await response.json() };
};

const tokenFor = (user) =>
  jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: "1h" });

const cleanReportingFixtures = async () => {
  const users = await User.find({ email: /@admin-report\.example\.com$/ }).select("_id");
  const userIds = users.map((user) => user._id);
  const vendors = await Vendor.find({ user: { $in: userIds } }).select("_id");
  const vendorIds = vendors.map((vendor) => vendor._id);
  const purchases = await Purchase.find({
    $or: [{ customer: { $in: userIds } }, { vendor: { $in: vendorIds } }],
  }).select("_id");
  const purchaseIds = purchases.map((purchase) => purchase._id);

  await Promise.all([
    VendorEarning.collection.deleteMany({
      $or: [
        { vendor: { $in: vendorIds } },
        { purchase: { $in: purchaseIds } },
        { idempotencyKey: /^sale:reporting:/ },
      ],
    }),
    Transaction.deleteMany({
      $or: [{ customer: { $in: userIds } }, { purchase: { $in: purchaseIds } }],
    }),
    Purchase.deleteMany({ _id: { $in: purchaseIds } }),
    Product.deleteMany({ title: /^Reporting Product / }),
    Vendor.deleteMany({ _id: { $in: vendorIds } }),
    User.deleteMany({ _id: { $in: userIds } }),
  ]);
};

before(async () => {
  await mongoose.connect(testUri);
  await cleanReportingFixtures();
  const [admin, customer, vendorUser] = await Promise.all([
    User.create({
      firstName: "Reporting",
      lastName: "Admin",
      email: testEmail("admin"),
      password,
      role: "admin",
      status: "active",
    }),
    User.create({
      firstName: "Reporting",
      lastName: "Customer",
      email: testEmail("customer"),
      password,
      role: "customer",
      status: "active",
    }),
    User.create({
      firstName: "Reporting",
      lastName: "Vendor",
      email: testEmail("vendor"),
      password,
      role: "vendor",
      status: "active",
    }),
  ]);
  const vendor = await Vendor.create({
    user: vendorUser._id,
    businessName: `Reporting Vendor ${runId}`,
    businessEmail: testEmail("business"),
    businessPhone: "+2348000000000",
    businessAddress: "1 Test Street",
    status: "approved",
  });
  const product = await Product.create({
    title: `Reporting Product ${runId}`,
    slug: `reporting-${runId}`,
    description: "A reporting test product with sufficient description length.",
    price: 200,
    category: "Testing",
    vendor: vendor._id,
    productType: "ebook",
    status: "approved",
  });

  const now = new Date();
  const purchases = await Purchase.create([
    {
      customer: customer._id,
      product: product._id,
      vendor: vendor._id,
      amount: 200,
      currency: "NGN",
      status: "refunded",
      downloadLimit: 5,
      verifiedAt: now,
      refundedAt: now,
      refundedAmount: 50,
      refundStatus: "partial",
    },
    {
      customer: customer._id,
      product: product._id,
      vendor: vendor._id,
      amount: 70,
      currency: "NGN",
      status: "verified",
      downloadLimit: 5,
      verifiedAt: now,
    },
    {
      customer: vendorUser._id,
      product: product._id,
      vendor: vendor._id,
      amount: 20,
      currency: "NGN",
      status: "pending",
      downloadLimit: 5,
    },
    {
      customer: customer._id,
      product: product._id,
      vendor: vendor._id,
      amount: 30,
      currency: "NGN",
      status: "failed",
      downloadLimit: 5,
    },
  ]);
  const transactions = await Transaction.create([
    {
      customer: customer._id,
      purchase: purchases[0]._id,
      product: product._id,
      vendor: vendor._id,
      providerReference: `report-old-${runId}`,
      amount: 20000,
      currency: "NGN",
      status: "success",
      paidAt: new Date(now.getTime() - 1000),
      verifiedAt: new Date(now.getTime() - 1000),
    },
    {
      customer: customer._id,
      purchase: purchases[0]._id,
      product: product._id,
      vendor: vendor._id,
      providerReference: `report-refunded-${runId}`,
      amount: 20000,
      currency: "NGN",
      status: "refunded",
      refundedAmount: 5000,
      refundStatus: "partial",
      paidAt: now,
      verifiedAt: now,
    },
    {
      customer: customer._id,
      purchase: purchases[1]._id,
      product: product._id,
      vendor: vendor._id,
      providerReference: `report-no-earning-${runId}`,
      amount: 7000,
      currency: "NGN",
      status: "success",
      paidAt: now,
      verifiedAt: now,
    },
    {
      customer: vendorUser._id,
      purchase: purchases[2]._id,
      product: product._id,
      vendor: vendor._id,
      providerReference: `report-pending-${runId}`,
      amount: 2000,
      currency: "NGN",
      status: "pending",
    },
    {
      customer: customer._id,
      purchase: purchases[3]._id,
      product: product._id,
      vendor: vendor._id,
      providerReference: `report-failed-${runId}`,
      amount: 3000,
      currency: "NGN",
      status: "failed",
    },
  ]);
  const earning = await VendorEarning.create({
    vendor: vendor._id,
    purchase: purchases[0]._id,
    transaction: transactions[1]._id,
    kind: "sale_gross",
    amountKobo: 20000,
    currency: "NGN",
    idempotencyKey: `sale:reporting:${runId}`,
  });

  fixtures = { admin, customer, vendor, vendorUser, product, purchases, transactions, earning };
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  try {
    if (fixtures) {
      await Promise.all([
        VendorEarning.collection.deleteMany({ _id: fixtures.earning._id }),
        Transaction.deleteMany({ _id: { $in: fixtures.transactions.map((item) => item._id) } }),
        Purchase.deleteMany({ _id: { $in: fixtures.purchases.map((item) => item._id) } }),
        Product.deleteMany({ _id: fixtures.product._id }),
        Vendor.deleteMany({ _id: fixtures.vendor._id }),
        User.deleteMany({ _id: { $in: [fixtures.admin._id, fixtures.customer._id, fixtures.vendorUser._id] } }),
      ]);
    }
  } finally {
    await mongoose.disconnect();
  }
});

test("report endpoints require administrator authorization", async () => {
  assert.equal((await request("/api/admin/reports/financial-summary")).status, 401);
  assert.equal(
    (await request("/api/admin/reports/financial-summary", { token: tokenFor(fixtures.customer) })).status,
    403
  );
});

test("dashboard reports platform counts while retaining its compatibility profile", async () => {
  const response = await request("/api/admin/dashboard", {
    token: tokenFor(fixtures.admin),
  });
  assert.equal(response.status, 200);
  assert.equal(response.body.user.role, "admin");
  assert.ok(response.body.data.users.byRole.admin >= 1);
  assert.equal(response.body.data.products.suspendedStatusSupported, false);
  assert.equal(response.body.data.attributedSales.total, 0);
});

test("financial summary counts paid purchases once and separates refunds and vendor ledger", async () => {
  const response = await request("/api/admin/reports/financial-summary", {
    token: tokenFor(fixtures.admin),
  });
  assert.equal(response.status, 200);
  assert.equal(response.body.data.grossTransactionVolumeByCurrency.NGN.count, 2);
  assert.equal(response.body.data.grossTransactionVolumeByCurrency.NGN.amountMinor, "27000");
  assert.equal(response.body.data.cumulativeRefundsByCurrency.NGN.amountMinor, "5000");
  assert.ok(
    BigInt(response.body.data.vendorEarningsLedger.saleGross.amountKobo) >= 20000n
  );
  assert.equal(response.body.data.platformRevenue.recognizedAmount, null);
  const vendorReport = await request(
    `/api/admin/reports/vendors?vendorId=${fixtures.vendor._id}`,
    { token: tokenFor(fixtures.admin) }
  );
  assert.equal(vendorReport.status, 200);
  assert.equal(
    vendorReport.body.data.rows[0]?.saleGrossKobo,
    "20000",
    JSON.stringify(vendorReport.body)
  );

  const emptyPeriod = await request(
    "/api/admin/reports/financial-summary?period=custom&startDate=2099-01-01&endDate=2099-01-02",
    { token: tokenFor(fixtures.admin) }
  );
  assert.equal(emptyPeriod.status, 200);
  assert.deepEqual(emptyPeriod.body.data.grossTransactionVolumeByCurrency, {});
  assert.equal(emptyPeriod.body.data.vendorEarningsLedger.saleGross.amountKobo, "0");
});

test("sales pagination, date validation, and read-only reconciliation work", async () => {
  const sales = await request(
    "/api/admin/reports/sales?period=last_30_days&groupBy=product&page=1&limit=1&sortBy=count",
    { token: tokenFor(fixtures.admin) }
  );
  assert.equal(sales.status, 200);
  assert.equal(sales.body.data.pagination.limit, 1);
  assert.equal(sales.body.data.pagination.total, 1);
  assert.equal(sales.body.data.rows[0].saleCount, 2);

  const invalidRange = await request(
    "/api/admin/reports/sales?period=custom&startDate=2026-02-31&endDate=2026-03-01",
    { token: tokenFor(fixtures.admin) }
  );
  assert.equal(invalidRange.status, 400);
  const unsupportedStatus = await request(
    "/api/admin/reports/payments-refunds?status=approved",
    { token: tokenFor(fixtures.admin) }
  );
  assert.equal(unsupportedStatus.status, 400);
  const unsupportedFilter = await request(
    "/api/admin/reports/financial-summary?page=1",
    { token: tokenFor(fixtures.admin) }
  );
  assert.equal(unsupportedFilter.status, 400);

  const reconciliation = await request("/api/admin/reports/reconciliation", {
    token: tokenFor(fixtures.admin),
  });
  assert.equal(reconciliation.status, 200);
  assert.equal(
    reconciliation.body.data.checks.duplicateSuccessfulPaymentAttempts.groups,
    1
  );
  assert.equal(
    reconciliation.body.data.checks.vendorEarningLedgerMismatches.rows.length,
    1
  );
  assert.ok(
    reconciliation.body.data.checks.missingCommissionLedgerRecords
  );
  assert.ok(
    reconciliation.body.data.checks.fullRefundCommissionReversalMismatches
  );
  assert.ok(
    reconciliation.body.data.checks.withdrawalReservationMismatches
  );
  assert.ok(
    reconciliation.body.data.checks.vendorSettlementReservationMismatches
  );
  assert.ok(
    reconciliation.body.data.checks.payoutRecoveryMismatches
  );
  assert.match(reconciliation.body.data.scope, /Read-only/);
});

test("payment report excludes payment credentials and sensitive customer fields", async () => {
  const response = await request("/api/admin/reports/payments-refunds", {
    token: tokenFor(fixtures.admin),
  });
  assert.equal(response.status, 200);
  const serialized = JSON.stringify(response.body);
  assert.equal(serialized.includes("providerReference"), false);
  assert.equal(serialized.includes(fixtures.customer.email), false);
  const statuses = response.body.data.attemptsByStatusAndCurrency.map((item) => item.status);
  assert.ok(statuses.includes("pending"));
  assert.ok(statuses.includes("failed"));
});
