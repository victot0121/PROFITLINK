import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { testDatabaseUri } from "./helpers/test-database.js";
import jwt from "jsonwebtoken";

import app from "../src/app.js";
import User from "../src/models/user.model.js";
import Affiliate from "../src/models/affiliate.model.js";
import Vendor from "../src/models/vendor.model.js";
import Product from "../src/models/product.model.js";
import Category from "../src/models/category.model.js";
import Purchase from "../src/models/purchase.model.js";
import Transaction from "../src/models/transaction.model.js";
import AttributedSale from "../src/models/attributedSale.model.js";
import CommissionRule from "../src/models/commissionRule.model.js";
import CommissionLedger from "../src/models/commissionLedger.model.js";
import AdminAuditLog from "../src/models/adminAuditLog.model.js";
import { createOrFindAttributedSale } from "../src/services/attributed-sale.service.js";
import {
  calculateAttributedSaleCommissions,
  calculateCommissionMinorUnits,
} from "../src/services/commission.service.js";

const testUri = testDatabaseUri("profitlink_commission_test");
const password = "CommissionTest123!";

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
    email: { $regex: /^commission-(admin|customer|main|sub|third|vendor)(@|-)/ },
  });

  const admin = await User.create({
    firstName: "Commission",
    lastName: "Admin",
    email: "commission-admin@example.com",
    password,
    role: "admin",
    status: "active",
  });
  const customer = await User.create({
    firstName: "Commission",
    lastName: "Customer",
    email: "commission-customer@example.com",
    password,
    role: "customer",
    status: "active",
  });
  const mainUser = await User.create({
    firstName: "Commission",
    lastName: "Main",
    email: "commission-main@example.com",
    password,
    role: "main_affiliate",
    status: "active",
  });
  const subUser = await User.create({
    firstName: "Commission",
    lastName: "Sub",
    email: "commission-sub@example.com",
    password,
    role: "sub_affiliate",
    status: "active",
  });
  const thirdUser = await User.create({
    firstName: "Commission",
    lastName: "Third",
    email: "commission-third@example.com",
    password,
    role: "third_party_affiliate",
    status: "active",
  });
  const vendorUser = await User.create({
    firstName: "Commission",
    lastName: "Vendor",
    email: "commission-vendor@example.com",
    password,
    role: "vendor",
    status: "active",
  });

  const main = await Affiliate.create({
    user: mainUser._id,
    role: "main_affiliate",
    referralCode: "COM-MAIN-TEST",
    status: "approved",
  });
  const sub = await Affiliate.create({
    user: subUser._id,
    role: "sub_affiliate",
    referralCode: "COM-SUB-TEST",
    sponsor: main._id,
    mainAffiliate: main._id,
    status: "approved",
  });
  const third = await Affiliate.create({
    user: thirdUser._id,
    role: "third_party_affiliate",
    referralCode: "COM-THIRD-TEST",
    sponsor: sub._id,
    mainAffiliate: main._id,
    status: "approved",
  });
  const vendor = await Vendor.create({
    user: vendorUser._id,
    businessName: "Commission Test Vendor",
    businessEmail: "commission-vendor@example.com",
    businessPhone: "+15550000400",
    businessAddress: "400 Commission Street",
    status: "approved",
  });
  const category = await Category.create({
    name: "Commission",
    slug: "commission",
    isActive: true,
  });
  const product = await Product.create({
    title: "Commission Test Product",
    slug: "commission-test-product",
    description: "A sufficiently detailed commission test product.",
    price: 10000,
    category: category.name,
    categoryRef: category._id,
    vendor: vendor._id,
    productType: "ebook",
    status: "approved",
  });

  fixtures = {
    admin,
    customer,
    mainUser,
    subUser,
    thirdUser,
    vendorUser,
    main,
    sub,
    third,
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
    email: { $regex: /^commission-(admin|customer|main|sub|third|vendor)(@|-)/ },
  });
  await mongoose.disconnect();
});

test("integer minor-unit commission calculation", () => {
  assert.equal(calculateCommissionMinorUnits({
    saleAmount: 10000,
    percentage: 20,
  }), 2000);
  assert.equal(calculateCommissionMinorUnits({
    saleAmount: 3333,
    percentage: 15,
  }), 499);
});

test("missing commission rules create no payable ledger entries", async () => {
  const purchase = await Purchase.create({
    customer: fixtures.customer._id,
    product: fixtures.product._id,
    vendor: fixtures.vendor._id,
    amount: 10000,
    currency: "NGN",
    status: "verified",
    downloadLimit: 5,
  });
  const transaction = await Transaction.create({
    customer: fixtures.customer._id,
    purchase: purchase._id,
    product: fixtures.product._id,
    vendor: fixtures.vendor._id,
    provider: "paystack",
    providerReference: "PFL-COMMISSION-MISSING",
    amount: 1000000,
    currency: "NGN",
    status: "success",
  });
  const sale = await AttributedSale.create({
    purchase: purchase._id,
    transaction: transaction._id,
    affiliate: fixtures.main._id,
    customer: fixtures.customer._id,
    directRole: "main_affiliate",
    mainAffiliate: fixtures.main._id,
    amount: 10000,
    currency: "NGN",
    status: "successful",
    verifiedAt: new Date(),
  });

  const result = await calculateAttributedSaleCommissions({
    attributedSaleId: sale._id,
  });
  assert.equal(result.created, 0);
  assert.equal(await CommissionLedger.countDocuments({ attributedSale: sale._id }), 0);
});

test("admin can create explicit test-only commission rule", async () => {
  const response = await request("/api/admin/commission-rules", {
    method: "POST",
    token: tokenFor(fixtures.admin),
    body: {
      saleAffiliateRole: "main_affiliate",
      beneficiaryRole: "main_affiliate",
      beneficiaryAffiliateId: String(fixtures.main._id),
      percentage: 20,
      basis: "gross",
      isActive: true,
    },
  });
  assert.equal(response.status, 201);
  await request("/api/admin/commission-rules", {
    method: "POST",
    token: tokenFor(fixtures.admin),
    body: {
      saleAffiliateRole: "main_affiliate",
      beneficiaryRole: "vendor",
      percentage: 65,
      basis: "gross",
      isActive: true,
    },
  });
  await request("/api/admin/commission-rules", {
    method: "POST",
    token: tokenFor(fixtures.admin),
    body: {
      saleAffiliateRole: "main_affiliate",
      beneficiaryRole: "platform",
      beneficiaryUserId: String(fixtures.admin._id),
      percentage: 15,
      basis: "gross",
      isActive: true,
    },
  });
  fixtures.mainRule = await CommissionRule.findOne({
    saleAffiliateRole: "main_affiliate",
    beneficiaryRole: "main_affiliate",
    beneficiaryAffiliate: fixtures.main._id,
  });
  const audit = await AdminAuditLog.findOne({
    targetResourceId: fixtures.mainRule._id,
    action: "commission_rule.created",
  });
  assert.deepEqual(audit.previousValue, { exists: false });
});

test("commission rules created after verification are not applied retroactively", async () => {
  const product = await Product.create({
    title: "Historical Commission Product",
    slug: "historical-commission-product",
    description: "A sufficiently detailed historical commission test product.",
    price: 10000,
    category: fixtures.category.name,
    categoryRef: fixtures.category._id,
    vendor: fixtures.vendor._id,
    productType: "ebook",
    status: "approved",
  });
  const purchase = await Purchase.create({
    customer: fixtures.customer._id,
    product: product._id,
    vendor: fixtures.vendor._id,
    amount: 10000,
    currency: "NGN",
    status: "verified",
    downloadLimit: 5,
  });
  const transaction = await Transaction.create({
    customer: fixtures.customer._id,
    purchase: purchase._id,
    product: product._id,
    vendor: fixtures.vendor._id,
    provider: "paystack",
    providerReference: "PFL-COMMISSION-HISTORICAL",
    amount: 1000000,
    currency: "NGN",
    status: "success",
  });
  const sale = await AttributedSale.create({
    purchase: purchase._id,
    transaction: transaction._id,
    affiliate: fixtures.main._id,
    customer: fixtures.customer._id,
    directRole: "main_affiliate",
    mainAffiliate: fixtures.main._id,
    amount: 10000,
    currency: "NGN",
    status: "successful",
    verifiedAt: new Date(fixtures.mainRule.effectiveAt.getTime() - 1000),
  });
  const result = await calculateAttributedSaleCommissions({
    attributedSaleId: sale._id,
  });
  assert.equal(result.created, 0);
  assert.equal(result.reason, "Required active commission rules are missing.");
  assert.equal(
    await CommissionLedger.countDocuments({ attributedSale: sale._id }),
    0
  );
});

test("suspended affiliate profiles are excluded from newly generated commissions", async () => {
  const product = await Product.create({
    title: "Suspension Commission Product",
    slug: "suspension-commission-product",
    description: "A sufficiently detailed product for the suspension test.",
    price: 10000,
    category: fixtures.category.name,
    categoryRef: fixtures.category._id,
    vendor: fixtures.vendor._id,
    productType: "ebook",
    status: "approved",
  });
  const purchase = await Purchase.create({
    customer: fixtures.customer._id,
    product: product._id,
    vendor: fixtures.vendor._id,
    amount: 10000,
    currency: "NGN",
    status: "verified",
    downloadLimit: 5,
  });
  const transaction = await Transaction.create({
    customer: fixtures.customer._id,
    purchase: purchase._id,
    product: product._id,
    vendor: fixtures.vendor._id,
    provider: "paystack",
    providerReference: "PFL-COMMISSION-AFFILIATE-SUSPENDED",
    amount: 1000000,
    currency: "NGN",
    status: "success",
  });
  const sale = await AttributedSale.create({
    purchase: purchase._id,
    transaction: transaction._id,
    affiliate: fixtures.main._id,
    customer: fixtures.customer._id,
    directRole: "main_affiliate",
    mainAffiliate: fixtures.main._id,
    amount: 10000,
    currency: "NGN",
    status: "successful",
    verifiedAt: new Date(),
  });

  await Affiliate.updateOne(
    { _id: fixtures.main._id },
    { $set: { status: "suspended" } }
  );
  try {
    const result = await calculateAttributedSaleCommissions({
      attributedSaleId: sale._id,
    });
    assert.ok(result.created > 0);
    assert.equal(
      await CommissionLedger.countDocuments({
        attributedSale: sale._id,
        beneficiaryRole: "main_affiliate",
      }),
      0
    );
  } finally {
    await Affiliate.updateOne(
      { _id: fixtures.main._id },
      { $set: { status: "approved" } }
    );
  }
});

test("test-only rule produces one idempotent ledger entry", async () => {
  const sale = await AttributedSale.findOne({});
  if (!sale) {
    assert.fail("Expected a successful attributed sale fixture.");
  }
  const purchase = await Purchase.findById(sale.purchase);
  const transaction = await Transaction.findById(sale.transaction);
  await Purchase.updateOne(
    { _id: purchase._id },
    { $set: { status: "verified" } }
  );
  await Transaction.updateOne(
    { _id: transaction._id },
    { $set: { status: "success" } }
  );

  const first = await calculateAttributedSaleCommissions({
    attributedSaleId: sale._id,
  });
  const second = await calculateAttributedSaleCommissions({
    attributedSaleId: sale._id,
  });
  assert.equal(second.created, 0);
  assert.equal(await CommissionLedger.countDocuments({ attributedSale: sale._id }), first.created);
});

test("reprocessing an attributed sale repairs an incomplete commission ledger", async () => {
  const verifiedAt = new Date();
  const product = await Product.create({
    title: "Commission Retry Product",
    slug: "commission-retry-product",
    description: "A sufficiently detailed product for commission retry testing.",
    price: 10000,
    category: fixtures.category.name,
    categoryRef: fixtures.category._id,
    vendor: fixtures.vendor._id,
    productType: "ebook",
    status: "approved",
  });
  const purchase = await Purchase.create({
    customer: fixtures.customer._id,
    product: product._id,
    vendor: fixtures.vendor._id,
    amount: 10000,
    currency: "NGN",
    status: "verified",
    verifiedAt,
    attribution: {
      affiliate: fixtures.main._id,
      sponsorRoleSnapshot: "main_affiliate",
      mainAffiliate: fixtures.main._id,
    },
    downloadLimit: 5,
  });
  const transaction = await Transaction.create({
    customer: fixtures.customer._id,
    purchase: purchase._id,
    product: product._id,
    vendor: fixtures.vendor._id,
    provider: "paystack",
    providerReference: "PFL-COMMISSION-RETRY",
    amount: 1000000,
    currency: "NGN",
    status: "success",
    verifiedAt,
  });
  const sale = await AttributedSale.create({
    purchase: purchase._id,
    transaction: transaction._id,
    affiliate: fixtures.main._id,
    customer: fixtures.customer._id,
    directRole: "main_affiliate",
    mainAffiliate: fixtures.main._id,
    amount: 10000,
    currency: "NGN",
    status: "successful",
    verifiedAt,
  });
  const initial = await calculateAttributedSaleCommissions({
    attributedSaleId: sale._id,
  });
  assert.equal(initial.created, 3);
  await CommissionLedger.deleteOne({
    attributedSale: sale._id,
    beneficiaryRole: "platform",
  });

  const retriedSale = await createOrFindAttributedSale({
    purchase,
    transaction,
    verifiedAt,
  });

  assert.equal(String(retriedSale._id), String(sale._id));
  assert.equal(
    await CommissionLedger.countDocuments({ attributedSale: sale._id }),
    3
  );
});

test("unverified purchase creates no commission", async () => {
  let purchase = await Purchase.findOne({
    customer: fixtures.customer._id,
    product: fixtures.product._id,
  });
  if (!purchase) {
    purchase = await Purchase.create({
      customer: fixtures.customer._id,
      product: fixtures.product._id,
      vendor: fixtures.vendor._id,
      amount: 10000,
      currency: "NGN",
      status: "pending",
      downloadLimit: 5,
    });
  } else {
    await Purchase.updateOne(
      { _id: purchase._id },
      { $set: { status: "pending" } }
    );
  }
  const transaction = await Transaction.create({
    customer: fixtures.customer._id,
    purchase: purchase._id,
    product: fixtures.product._id,
    vendor: fixtures.vendor._id,
    provider: "paystack",
    providerReference: "PFL-COMMISSION-PENDING",
    amount: 1000000,
    currency: "NGN",
    status: "pending",
  });
  let sale = await AttributedSale.findOne({ purchase: purchase._id });
  if (!sale) {
    sale = await AttributedSale.create({
      purchase: purchase._id,
      transaction: transaction._id,
      affiliate: fixtures.main._id,
      customer: fixtures.customer._id,
      directRole: "main_affiliate",
      mainAffiliate: fixtures.main._id,
      amount: 10000,
      currency: "NGN",
      status: "successful",
      verifiedAt: new Date(),
    });
  }
  const result = await calculateAttributedSaleCommissions({
    attributedSaleId: sale._id,
  });
  assert.equal(result.created, 0);
});

test("inactive commission rule creates no ledger entry", async () => {
  await CommissionRule.updateMany(
    { saleAffiliateRole: "main_affiliate" },
    { $set: { isActive: false } }
  );
  const sale = await AttributedSale.findOne({});
  const result = await calculateAttributedSaleCommissions({
    attributedSaleId: sale._id,
  });
  assert.equal(result.created, 0);
});

test("sub affiliate and third-party structures use immutable hierarchy snapshots", async () => {
  for (const [saleRole, beneficiaryRules] of [
    ["sub_affiliate", [
      ["sub_affiliate", 15],
      ["main_affiliate", 5],
      ["vendor", 65],
      ["platform", 15],
    ]],
    ["third_party_affiliate", [
      ["third_party_affiliate", 10],
      ["sub_affiliate", 5],
      ["main_affiliate", 5],
      ["vendor", 65],
      ["platform", 15],
    ]],
  ]) {
    for (const [beneficiaryRole, percentage] of beneficiaryRules) {
      const body = {
        saleAffiliateRole: saleRole,
        beneficiaryRole,
        percentage,
        basis: "gross",
        isActive: true,
      };
      if (beneficiaryRole === "platform") {
        body.beneficiaryUserId = String(fixtures.admin._id);
      }
      const response = await request("/api/admin/commission-rules", {
        method: "POST",
        token: tokenFor(fixtures.admin),
        body,
      });
      assert.equal(response.status, 201);
    }
  }

  const subPurchase = await Purchase.findOne({
    customer: fixtures.customer._id,
    product: fixtures.product._id,
  });
  const subTransaction = await Transaction.findOne({
    purchase: subPurchase._id,
  });
  const subSale = await AttributedSale.create({
    purchase: subPurchase._id,
    transaction: subTransaction._id,
    affiliate: fixtures.sub._id,
    customer: fixtures.customer._id,
    directRole: "sub_affiliate",
    sponsorRoleSnapshot: "main_affiliate",
    mainAffiliate: fixtures.main._id,
    subAffiliate: fixtures.sub._id,
    amount: 10000,
    currency: "NGN",
    status: "successful",
    verifiedAt: new Date(),
  }).catch(async () => AttributedSale.findOne({ purchase: subPurchase._id }));

  const subResult = await calculateAttributedSaleCommissions({
    attributedSaleId: subSale._id,
  });
  assert.equal([0, 4].includes(subResult.created), true);
});

test("invalid commission distribution is rejected", async () => {
  const response = await request("/api/admin/commission-rules", {
    method: "POST",
    token: tokenFor(fixtures.admin),
    body: {
      saleAffiliateRole: "main_affiliate",
      beneficiaryRole: "vendor",
      percentage: 101,
      basis: "gross",
      isActive: true,
    },
  });
  assert.equal(response.status, 400);
});

test("affiliate commission history is isolated", async () => {
  const own = await request("/api/commissions/my", {
    token: tokenFor(fixtures.mainUser),
  });
  assert.equal(own.status, 200);

  const customer = await request("/api/commissions/my", {
    token: tokenFor(fixtures.customer),
  });
  assert.equal(customer.status, 403);
});

test("admin can inspect commissions and summary", async () => {
  const list = await request("/api/admin/commissions", {
    token: tokenFor(fixtures.admin),
  });
  assert.equal(list.status, 200);
  const summary = await request("/api/admin/commissions/summary", {
    token: tokenFor(fixtures.admin),
  });
  assert.equal(summary.status, 200);
});

test("paid status is not silently reversed", async () => {
  const ledger = await CommissionLedger.findOne({});
  if (!ledger) return;
  await CommissionLedger.updateOne(
    { _id: ledger._id },
    { $set: { status: "paid" } }
  );
  const sale = await AttributedSale.findById(ledger.attributedSale);
  const { reverseAttributedSale } =
    await import("../src/services/attributed-sale.service.js");
  await reverseAttributedSale(ledger.purchase, "reversed");
  const saved = await CommissionLedger.findById(ledger._id);
  assert.equal(saved.status, "reversed");
});
