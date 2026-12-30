import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { testDatabaseUri } from "./helpers/test-database.js";
import jwt from "jsonwebtoken";
import path from "node:path";
import { rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";


import app from "../src/app.js";
import User from "../src/models/user.model.js";
import Vendor from "../src/models/vendor.model.js";
import Product from "../src/models/product.model.js";
import Category from "../src/models/category.model.js";
import Purchase from "../src/models/purchase.model.js";
import AdminAuditLog from "../src/models/adminAuditLog.model.js";
import Download from "../src/models/download.model.js";
import { saveLocalObject } from "../src/services/storage.service.js";

const testUri = testDatabaseUri("profitlink_purchase_test");
const password = "PurchaseTest123!";
let server;
let baseUrl;
let fixtures;
const originalStorageProvider = process.env.STORAGE_PROVIDER;
const originalNodeEnv = process.env.NODE_ENV;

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
  process.env.STORAGE_PROVIDER = "local";
  process.env.NODE_ENV = "test";
  await mongoose.connect(testUri);

  await Purchase.deleteMany({});
  await AdminAuditLog.deleteMany({ targetResourceType: "purchase" });
  await Download.deleteMany({});
  await Product.deleteMany({});
  await Vendor.deleteMany({});
  await Category.deleteMany({});
  await User.deleteMany({
    email: {
      $regex: /^purchase-(admin|customer|customer2|affiliate|vendor|vendor2)(@|-)/,
    },
  });

  await Purchase.syncIndexes();

  const admin = await User.create({
    firstName: "Purchase",
    lastName: "Admin",
    email: "purchase-admin@example.com",
    password,
    role: "admin",
    status: "active",
  });
  const customer = await User.create({
    firstName: "Purchase",
    lastName: "Customer",
    email: "purchase-customer@example.com",
    password,
    role: "customer",
    status: "active",
  });
  const customer2 = await User.create({
    firstName: "Purchase",
    lastName: "CustomerTwo",
    email: "purchase-customer2@example.com",
    password,
    role: "customer",
    status: "active",
  });
  const affiliateUser = await User.create({
    firstName: "Purchase",
    lastName: "Affiliate",
    email: "purchase-affiliate@example.com",
    password,
    role: "main_affiliate",
    status: "active",
  });
  const vendorUser = await User.create({
    firstName: "Purchase",
    lastName: "Vendor",
    email: "purchase-vendor@example.com",
    password,
    role: "vendor",
    status: "active",
  });
  const vendorUser2 = await User.create({
    firstName: "Purchase",
    lastName: "VendorTwo",
    email: "purchase-vendor2@example.com",
    password,
    role: "vendor",
    status: "active",
  });

  const vendor = await Vendor.create({
    user: vendorUser._id,
    businessName: "Purchase Test Vendor",
    businessEmail: "purchase-vendor@example.com",
    businessPhone: "+15550000010",
    businessAddress: "10 Purchase Test Street",
    status: "approved",
  });
  const vendor2 = await Vendor.create({
    user: vendorUser2._id,
    businessName: "Second Purchase Vendor",
    businessEmail: "purchase-vendor2@example.com",
    businessPhone: "+15550000011",
    businessAddress: "11 Purchase Test Street",
    status: "approved",
  });

  const category = await Category.create({
    name: "Purchases",
    slug: "purchases",
    isActive: true,
  });

  const savedFile = await saveLocalObject({
    vendorId: vendor._id,
    purpose: "digitalFile",
    fileName: "purchase-guide.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n%Purchase test file"),
  });

  const approvedProduct = await Product.create({
    title: "Verified Purchase Ebook",
    slug: "verified-purchase-ebook",
    description: "A sufficiently detailed verified purchase ebook.",
    shortDescription: "Purchase test ebook",
    price: 2499,
    category: category.name,
    categoryRef: category._id,
    vendor: vendor._id,
    productType: "ebook",
    digitalFile: {
      provider: "local",
      ...savedFile,
    },
    status: "approved",
  });

  const unapprovedProduct = await Product.create({
    title: "Unapproved Purchase Ebook",
    slug: "unapproved-purchase-ebook",
    description: "A sufficiently detailed unapproved purchase ebook.",
    price: 1000,
    category: category.name,
    categoryRef: category._id,
    vendor: vendor2._id,
    productType: "ebook",
    status: "pending",
  });

  fixtures = {
    admin,
    customer,
    customer2,
    affiliateUser,
    vendorUser,
    vendorUser2,
    vendor,
    vendor2,
    category,
    approvedProduct,
    unapprovedProduct,
  };
  fixtures.affiliatePurchase = await Purchase.create({
    customer: affiliateUser._id,
    product: approvedProduct._id,
    vendor: vendor._id,
    amount: approvedProduct.price,
    currency: "NGN",
    status: "verified",
    verifiedAt: new Date(),
    downloadLimit: 3,
  });

  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }

  await mongoose.connect(testUri).catch(() => {});
  await Purchase.deleteMany({});
  await AdminAuditLog.deleteMany({ targetResourceType: "purchase" });
  await Download.deleteMany({});
  await Product.deleteMany({});
  await Vendor.deleteMany({});
  await Category.deleteMany({});
  await User.deleteMany({
    email: {
      $regex: /^purchase-(admin|customer|customer2|affiliate|vendor|vendor2)(@|-)/,
    },
  });
  await mongoose.disconnect();

  for (const vendor of [
    fixtures?.vendor,
    fixtures?.vendor2,
  ]) {
    if (vendor) {
      await rm(
        path.resolve(
          fileURLToPath(new URL("..", import.meta.url)),
          "uploads",
          "vendors",
          String(vendor._id)
        ),
        { recursive: true, force: true }
      );
    }
  }

  if (originalStorageProvider) {
    process.env.STORAGE_PROVIDER = originalStorageProvider;
  } else {
    delete process.env.STORAGE_PROVIDER;
  }
  if (originalNodeEnv) {
    process.env.NODE_ENV = originalNodeEnv;
  } else {
    delete process.env.NODE_ENV;
  }
});

test("suspended vendor cannot create a new sale", async () => {
  await Vendor.updateOne(
    { _id: fixtures.vendor._id },
    { $set: { status: "suspended" } }
  );
  try {
    const response = await request("/api/purchases", {
      method: "POST",
      token: tokenFor(fixtures.customer2),
      body: { productId: String(fixtures.approvedProduct._id) },
    });
    assert.equal(response.status, 409);
  } finally {
    await Vendor.updateOne(
      { _id: fixtures.vendor._id },
      { $set: { status: "approved" } }
    );
  }
});

test("customer creates a pending purchase from authoritative product price", async () => {
  const response = await request("/api/purchases", {
    method: "POST",
    token: tokenFor(fixtures.customer),
    body: {
      productId: String(fixtures.approvedProduct._id),
      amount: 1,
      status: "verified",
    },
  });
  assert.equal(response.status, 400);

  const valid = await request("/api/purchases", {
    method: "POST",
    token: tokenFor(fixtures.customer),
    body: { productId: String(fixtures.approvedProduct._id) },
  });
  assert.equal(valid.status, 201);
  assert.equal(valid.body.data.purchase.status, "pending");
  assert.equal(valid.body.data.purchase.amount, 2499);
  assert.equal(valid.body.data.purchase.currency, "NGN");

  fixtures.purchase = await Purchase.findById(
    valid.body.data.purchase.id
  );
});

test("unauthenticated purchase creation is rejected", async () => {
  const response = await request("/api/purchases", {
    method: "POST",
    body: { productId: String(fixtures.approvedProduct._id) },
  });
  assert.equal(response.status, 401);
});

test("vendor cannot create customer purchase", async () => {
  const response = await request("/api/purchases", {
    method: "POST",
    token: tokenFor(fixtures.vendorUser),
    body: { productId: String(fixtures.approvedProduct._id) },
  });
  assert.equal(response.status, 403);
});

test("invalid purchase product ID is rejected", async () => {
  const response = await request("/api/purchases", {
    method: "POST",
    token: tokenFor(fixtures.customer),
    body: { productId: "not-an-object-id" },
  });
  assert.equal(response.status, 400);
});

test("unapproved product cannot be purchased", async () => {
  const response = await request("/api/purchases", {
    method: "POST",
    token: tokenFor(fixtures.customer2),
    body: { productId: String(fixtures.unapprovedProduct._id) },
  });
  assert.equal(response.status, 404);
});

test("duplicate active purchase is rejected", async () => {
  const response = await request("/api/purchases", {
    method: "POST",
    token: tokenFor(fixtures.customer),
    body: { productId: String(fixtures.approvedProduct._id) },
  });
  assert.equal(response.status, 409);
});

test("test-only purchase verification route is absent for every role", async () => {
  const purchaseBefore = await Purchase.findById(fixtures.purchase._id);
  const path = `/api/purchases/${fixtures.purchase._id}/verify`;
  const responses = await Promise.all([
    request(path, { method: "PATCH" }),
    request(path, { method: "PATCH", token: tokenFor(fixtures.customer) }),
    request(path, { method: "PATCH", token: tokenFor(fixtures.vendorUser) }),
    request(path, { method: "PATCH", token: tokenFor(fixtures.admin) }),
  ]);

  assert.deepEqual(responses.map(({ status }) => status), [404, 404, 404, 404]);
  const purchaseAfter = await Purchase.findById(fixtures.purchase._id);
  assert.equal(purchaseAfter.status, purchaseBefore.status);
  assert.equal(purchaseAfter.verifiedAt?.getTime(), purchaseBefore.verifiedAt?.getTime());
});

test("test-only purchase verification route stays absent in production", async () => {
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    const response = await request(`/api/purchases/${fixtures.purchase._id}/verify`, {
      method: "PATCH",
      token: tokenFor(fixtures.admin),
    });
    assert.equal(response.status, 404);
  } finally {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  }
});

test("customer cannot verify using status or amount fields", async () => {
  const response = await request("/api/purchases", {
    method: "POST",
    token: tokenFor(fixtures.customer2),
    body: {
      productId: String(fixtures.approvedProduct._id),
      status: "verified",
      amount: 1,
    },
  });
  assert.equal(response.status, 400);
});

test("customer purchase history contains only own purchases", async () => {
  const response = await request("/api/purchases/my", {
    token: tokenFor(fixtures.customer),
  });
  assert.equal(response.status, 200);
  assert.equal(
    response.body.data.purchases.every(
      (purchase) => String(purchase.product?._id) === String(fixtures.approvedProduct._id)
    ),
    true
  );
});

test("affiliate account retains its purchase history and download access", async () => {
  const history = await request("/api/purchases/my", {
    token: tokenFor(fixtures.affiliateUser),
  });
  assert.equal(history.status, 200);
  assert.equal(
    history.body.data.purchases.some(
      (purchase) => String(purchase.id) === String(fixtures.affiliatePurchase._id)
    ),
    true
  );

  const download = await fetch(
    `${baseUrl}/api/purchases/${fixtures.affiliatePurchase._id}/download`,
    { headers: { authorization: `Bearer ${tokenFor(fixtures.affiliateUser)}` } }
  );
  assert.equal(download.status, 200);
  assert.equal(download.headers.get("content-type")?.includes("pdf"), true);
});

test("another customer cannot access purchase history item", async () => {
  const response = await request(
    `/api/purchases/${fixtures.purchase._id}/downloads`,
    { token: tokenFor(fixtures.customer2) }
  );
  assert.equal(response.status, 403);
});

test("pending purchase cannot download", async () => {
  const pending = await Purchase.create({
    customer: fixtures.customer2._id,
    product: fixtures.approvedProduct._id,
    vendor: fixtures.vendor._id,
    amount: 2499,
    currency: "NGN",
    status: "pending",
    downloadLimit: 5,
  });

  const response = await request(
    `/api/purchases/${pending._id}/download`,
    { token: tokenFor(fixtures.customer2) }
  );
  assert.equal(response.status, 403);
  await pending.deleteOne();
});

test("verified purchase owner can download locally", async () => {
  const response = await fetch(
    `${baseUrl}/api/purchases/${fixtures.purchase._id}/download`,
    {
      headers: {
        authorization: `Bearer ${tokenFor(fixtures.customer)}`,
      },
    }
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type")?.includes("pdf"), true);

  const saved = await Purchase.findById(fixtures.purchase._id);
  assert.equal(saved.downloadCount, 1);
});

test("another customer cannot download verified purchase", async () => {
  const response = await request(
    `/api/purchases/${fixtures.purchase._id}/download`,
    { token: tokenFor(fixtures.customer2) }
  );
  assert.equal(response.status, 404);
});

test("download count is recorded in history", async () => {
  const response = await request(
    `/api/purchases/${fixtures.purchase._id}/downloads`,
    { token: tokenFor(fixtures.customer) }
  );
  assert.equal(response.status, 200);
  assert.equal(response.body.data.downloads.length >= 1, true);
});

test("admin can access purchase download history", async () => {
  const response = await request(
    `/api/purchases/${fixtures.purchase._id}/downloads`,
    { token: tokenFor(fixtures.admin) }
  );
  assert.equal(response.status, 200);
});

test("status-only admin update cannot confirm a refund", async () => {
  const refund = await request(`/api/purchases/${fixtures.purchase._id}/status`, {
    method: "PATCH",
    token: tokenFor(fixtures.admin),
    body: { status: "refunded" },
  });
  assert.equal(refund.status, 400);
  await Purchase.updateOne(
    { _id: fixtures.purchase._id },
    { $set: { status: "refunded", refundStatus: "full" } }
  );

  const response = await request(
    `/api/purchases/${fixtures.purchase._id}/download`,
    { token: tokenFor(fixtures.customer) }
  );
  assert.equal(response.status, 403);
});

test("revoked purchase cannot download", async () => {
  const purchase = await Purchase.create({
    customer: fixtures.customer2._id,
    product: fixtures.approvedProduct._id,
    vendor: fixtures.vendor._id,
    amount: 2499,
    currency: "NGN",
    status: "verified",
    verifiedAt: new Date(),
    downloadLimit: 5,
  });

  const revoke = await request(`/api/purchases/${purchase._id}/status`, {
    method: "PATCH",
    token: tokenFor(fixtures.admin),
    body: { status: "revoked" },
  });
  assert.equal(revoke.status, 200);
  assert.equal(
    await AdminAuditLog.countDocuments({
      action: "purchase.revoked",
      targetResourceId: purchase._id,
    }),
    1
  );

  const response = await request(
    `/api/purchases/${purchase._id}/download`,
    { token: tokenFor(fixtures.customer2) }
  );
  assert.equal(response.status, 403);
});

test("missing purchased file does not increment download count", async () => {
  const purchase = await Purchase.create({
    customer: fixtures.customer2._id,
    product: fixtures.unapprovedProduct._id,
    vendor: fixtures.vendor2._id,
    amount: 1000,
    currency: "NGN",
    status: "verified",
    verifiedAt: new Date(),
    downloadLimit: 5,
  });

  const before = purchase.downloadCount;
  const response = await request(
    `/api/purchases/${purchase._id}/download`,
    { token: tokenFor(fixtures.customer2) }
  );
  assert.equal([404, 403].includes(response.status), true);

  const saved = await Purchase.findById(purchase._id);
  assert.equal(saved.downloadCount, before);
});

test("concurrent download requests cannot bypass download limits", async () => {
  const concurrent = await Purchase.create({
    customer: fixtures.customer2._id,
    product: fixtures.approvedProduct._id,
    vendor: fixtures.vendor._id,
    amount: 2499,
    currency: "NGN",
    status: "verified",
    verifiedAt: new Date(),
    downloadLimit: 1,
  });

  const first = fetch(
    `${baseUrl}/api/purchases/${concurrent._id}/download`,
    { headers: { authorization: `Bearer ${tokenFor(fixtures.customer2)}` } }
  );
  const second = fetch(
    `${baseUrl}/api/purchases/${concurrent._id}/download`,
    { headers: { authorization: `Bearer ${tokenFor(fixtures.customer2)}` } }
  );

  const responses = await Promise.all([first, second]);
  const statuses = responses.map((response) => response.status).sort();
  assert.equal(statuses.includes(200), true);
  assert.equal(statuses.includes(429), true);

  const saved = await Purchase.findById(concurrent._id);
  assert.equal(saved.downloadCount, 1);
  fixtures.concurrentPurchase = concurrent;
});

test("download limit is enforced atomically", async () => {
  const limited = fixtures.concurrentPurchase;
  await mongoose.connection.collection("purchases").updateOne(
    { _id: limited._id },
    { $set: { downloadCount: 1 } }
  );

  const response = await request(
    `/api/purchases/${limited._id}/download`,
    { token: tokenFor(fixtures.customer2) }
  );
  assert.equal(response.status, 429);
});
