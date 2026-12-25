import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import dotenv from "dotenv";
import dns from "node:dns";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import path from "node:path";
import { rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";

dotenv.config({
  path: fileURLToPath(new URL("../src/.env", import.meta.url)),
});
dns.setServers(["1.1.1.1", "8.8.8.8"]);

import app from "../src/app.js";
import User from "../src/models/user.model.js";
import Vendor from "../src/models/vendor.model.js";
import Product from "../src/models/product.model.js";
import Category from "../src/models/category.model.js";
import Purchase from "../src/models/purchase.model.js";
import Download from "../src/models/download.model.js";
import { saveLocalObject } from "../src/services/storage.service.js";

const baseUri = process.env.TEST_MONGODB_URI || process.env.MONGODB_URI;
assert(baseUri, "TEST_MONGODB_URI or MONGODB_URI is required");

const testUri = `${baseUri.replace(/\/$/, "")}/profitlink_purchase_test`;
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
  await Download.deleteMany({});
  await Product.deleteMany({});
  await Vendor.deleteMany({});
  await Category.deleteMany({});
  await User.deleteMany({
    email: {
      $regex: /^purchase-(admin|customer|customer2|vendor|vendor2)(@|-)/,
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
    vendorUser,
    vendorUser2,
    vendor,
    vendor2,
    category,
    approvedProduct,
    unapprovedProduct,
  };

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
  await Download.deleteMany({});
  await Product.deleteMany({});
  await Vendor.deleteMany({});
  await Category.deleteMany({});
  await User.deleteMany({
    email: {
      $regex: /^purchase-(admin|customer|customer2|vendor|vendor2)(@|-)/,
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

test("customer cannot verify own purchase", async () => {
  const response = await request(`/api/purchases/${fixtures.purchase._id}/verify`, {
    method: "PATCH",
    token: tokenFor(fixtures.customer),
  });
  assert.equal(response.status, 403);
});

test("vendor cannot verify purchase", async () => {
  const response = await request(`/api/purchases/${fixtures.purchase._id}/verify`, {
    method: "PATCH",
    token: tokenFor(fixtures.vendorUser),
  });
  assert.equal(response.status, 403);
});

test("admin verifies pending purchase in test environment", async () => {
  const response = await request(`/api/purchases/${fixtures.purchase._id}/verify`, {
    method: "PATCH",
    token: tokenFor(fixtures.admin),
  });
  assert.equal(response.status, 200);

  const saved = await Purchase.findById(fixtures.purchase._id);
  assert.equal(saved.status, "verified");
  assert.ok(saved.verifiedAt);
});

test("repeated verification does not duplicate effects", async () => {
  const response = await request(`/api/purchases/${fixtures.purchase._id}/verify`, {
    method: "PATCH",
    token: tokenFor(fixtures.admin),
  });
  assert.equal(response.status, 409);
});

test("production disables test-only purchase verification", async () => {
  process.env.NODE_ENV = "production";
  const pending = await Purchase.create({
    customer: fixtures.customer2._id,
    product: fixtures.approvedProduct._id,
    vendor: fixtures.vendor._id,
    amount: 2499,
    currency: "NGN",
    status: "pending",
    downloadLimit: 5,
  });

  const response = await request(`/api/purchases/${pending._id}/verify`, {
    method: "PATCH",
    token: tokenFor(fixtures.admin),
  });
  assert.equal(response.status, 403);
  process.env.NODE_ENV = "test";
  await pending.deleteOne();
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

test("refunded purchase cannot download", async () => {
  const refund = await request(`/api/purchases/${fixtures.purchase._id}/status`, {
    method: "PATCH",
    token: tokenFor(fixtures.admin),
    body: { status: "refunded" },
  });
  assert.equal(refund.status, 200);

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
