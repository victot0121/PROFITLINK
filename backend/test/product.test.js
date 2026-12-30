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
import AdminAuditLog from "../src/models/adminAuditLog.model.js";
import Purchase from "../src/models/purchase.model.js";
import {
  getStorageProvider,
  createUploadUrl,
} from "../src/services/storage.service.js";

const testUri = testDatabaseUri("profitlink_automated_test");
const password = "AutomatedTest123!";
let server;
let baseUrl;
let fixtures;
const originalStorageProvider = process.env.STORAGE_PROVIDER;

const request = async (path, { method = "GET", token, body } = {}) => {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  return {
    status: response.status,
    body: await response.json(),
  };
};

const multipartRequest = async (urlPath, { token, fields, file } = {}) => {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields || {})) {
    form.set(name, String(value));
  }
  if (file) {
    form.set("file", new Blob([file.bytes], { type: file.mimeType }), file.name);
  }

  const response = await fetch(`${baseUrl}${urlPath}`, {
    method: "POST",
    headers: token ? { authorization: `Bearer ${token}` } : {},
    body: form,
  });

  return {
    status: response.status,
    body: await response.json(),
  };
};

const tokenFor = (user) =>
  jwt.sign({ id: user._id }, process.env.JWT_SECRET, {
    expiresIn: "1h",
  });

before(async () => {
  process.env.STORAGE_PROVIDER = "local";
  await mongoose.connect(testUri);

  await Product.deleteMany({});
  await AdminAuditLog.deleteMany({});
  await Vendor.deleteMany({});
  await Category.deleteMany({});
  await User.deleteMany({
    email: {
      $regex: /^(automated-|productowner-|customer-)/,
    },
  });

  const admin = await User.create({
    firstName: "Test",
    lastName: "Admin",
    email: "automated-admin@example.com",
    password,
    role: "admin",
    status: "active",
  });
  const customer = await User.create({
    firstName: "Test",
    lastName: "Customer",
    email: "customer-automated@example.com",
    password,
    role: "customer",
    status: "active",
  });
  const pendingUser = await User.create({
    firstName: "Pending",
    lastName: "Vendor",
    email: "automated-pending@example.com",
    password,
    role: "vendor",
    status: "active",
  });
  const ownerUser = await User.create({
    firstName: "Owner",
    lastName: "Vendor",
    email: "automated-owner@example.com",
    password,
    role: "vendor",
    status: "active",
  });
  const secondUser = await User.create({
    firstName: "Second",
    lastName: "Vendor",
    email: "automated-second@example.com",
    password,
    role: "vendor",
    status: "active",
  });
  const suspendedUser = await User.create({
    firstName: "Suspended",
    lastName: "Vendor",
    email: "automated-suspended@example.com",
    password,
    role: "vendor",
    status: "active",
  });

  const pendingVendor = await Vendor.create({
    user: pendingUser._id,
    businessName: "Pending Business",
    businessEmail: "pending-automated@example.com",
    businessPhone: "+15550000001",
    businessAddress: "1 Test Street",
    status: "pending",
  });
  const ownerVendor = await Vendor.create({
    user: ownerUser._id,
    businessName: "Owner Business",
    businessEmail: "owner-automated@example.com",
    businessPhone: "+15550000002",
    businessAddress: "2 Test Street",
    status: "approved",
  });
  const secondVendor = await Vendor.create({
    user: secondUser._id,
    businessName: "Second Business",
    businessEmail: "second-automated@example.com",
    businessPhone: "+15550000003",
    businessAddress: "3 Test Street",
    status: "approved",
  });
  const suspendedVendor = await Vendor.create({
    user: suspendedUser._id,
    businessName: "Suspended Business",
    businessEmail: "suspended-automated@example.com",
    businessPhone: "+15550000004",
    businessAddress: "4 Test Street",
    status: "suspended",
  });

  suspendedUser.status = "suspended";
  await suspendedUser.save();

  const category = await Category.create({
    name: "Education",
    slug: "education",
    isActive: true,
  });

  const pendingProduct = await Product.create({
    title: "Owner Pending Ebook",
    slug: "owner-pending-ebook",
    description: "A sufficiently detailed pending ebook description.",
    shortDescription: "Pending ebook",
    price: 25,
    category: category.name,
    categoryRef: category._id,
    vendor: ownerVendor._id,
    productType: "ebook",
    status: "pending",
  });
  const rejectedProduct = await Product.create({
    title: "Owner Rejected Ebook",
    slug: "owner-rejected-ebook",
    description: "A sufficiently detailed rejected ebook description.",
    shortDescription: "Rejected ebook",
    price: 30,
    category: category.name,
    categoryRef: category._id,
    vendor: ownerVendor._id,
    productType: "ebook",
    status: "rejected",
    rejectionReason: "Needs better description.",
  });
  const secondProduct = await Product.create({
    title: "Second Vendor Ebook",
    slug: "second-vendor-ebook",
    description: "A sufficiently detailed private ebook description.",
    shortDescription: "Private ebook",
    price: 20,
    category: category.name,
    categoryRef: category._id,
    vendor: secondVendor._id,
    productType: "ebook",
    status: "pending",
  });

  fixtures = {
    admin,
    customer,
    pendingUser,
    ownerUser,
    secondUser,
    suspendedUser,
    pendingVendor,
    ownerVendor,
    secondVendor,
    suspendedVendor,
    category,
    pendingProduct,
    rejectedProduct,
    secondProduct,
  };

  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  if (originalStorageProvider) {
    process.env.STORAGE_PROVIDER = originalStorageProvider;
  } else {
    delete process.env.STORAGE_PROVIDER;
  }
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await mongoose.connect(testUri).catch(() => {});
  await Product.deleteMany({});
  await AdminAuditLog.deleteMany({});
  await Vendor.deleteMany({});
  await Category.deleteMany({});
  await User.deleteMany({
    email: {
      $regex: /^(automated-|productowner-|customer-)/,
    },
  });
  await mongoose.disconnect();
  if (fixtures) {
    const uploadsRoot = path.resolve(
      fileURLToPath(new URL("..", import.meta.url)),
      "uploads"
    );
    for (const vendor of [
      fixtures.ownerVendor,
      fixtures.secondVendor,
      fixtures.pendingVendor,
      fixtures.suspendedVendor,
    ]) {
      await rm(path.join(uploadsRoot, "vendors", String(vendor._id)), {
        recursive: true,
        force: true,
      });
    }
  }
});

test("health endpoint is available", async () => {
  const response = await request("/api/health");
  assert.equal(response.status, 200);
});

test("customer cannot create a product", async () => {
  const response = await request("/api/products", {
    method: "POST",
    token: tokenFor(fixtures.customer),
    body: {
      title: "Customer Product",
      description: "A sufficiently detailed customer product description.",
      price: 10,
      categoryId: String(fixtures.category._id),
      productType: "ebook",
    },
  });
  assert.equal(response.status, 403);
});

test("pending vendor cannot create a product", async () => {
  const response = await request("/api/products", {
    method: "POST",
    token: tokenFor(fixtures.pendingUser),
    body: {
      title: "Pending Vendor Product",
      description: "A sufficiently detailed pending vendor product description.",
      price: 10,
      categoryId: String(fixtures.category._id),
      productType: "ebook",
    },
  });
  assert.equal(response.status, 403);
});

test("suspended vendor cannot create a product", async () => {
  const response = await request("/api/products", {
    method: "POST",
    token: tokenFor(fixtures.suspendedUser),
    body: {
      title: "Suspended Vendor Product",
      description: "A sufficiently detailed suspended vendor product description.",
      price: 10,
      categoryId: String(fixtures.category._id),
      productType: "ebook",
    },
  });
  assert.equal(response.status, 403);
});

test("approved vendor creates a pending product", async () => {
  const response = await request("/api/products", {
    method: "POST",
    token: tokenFor(fixtures.ownerUser),
    body: {
      title: "Approved Vendor New Product",
      description: "A sufficiently detailed approved vendor product description.",
      price: 49.99,
      categoryId: String(fixtures.category._id),
      productType: "ebook",
    },
  });
  assert.equal(response.status, 201);

  const saved = await Product.findById(response.body.data.product._id);
  assert.equal(saved.status, "pending");
});

test("product status cannot be mass assigned", async () => {
  const response = await request("/api/products", {
    method: "POST",
    token: tokenFor(fixtures.ownerUser),
    body: {
      title: "Protected Status Product",
      description: "A sufficiently detailed product with protected fields.",
      price: 20,
      categoryId: String(fixtures.category._id),
      productType: "ebook",
      status: "approved",
      vendor: String(fixtures.secondVendor._id),
    },
  });
  assert.equal(response.status, 400);
});

test("vendor retrieves own pending product", async () => {
  const response = await request(
    `/api/products/${fixtures.pendingProduct._id}`,
    { token: tokenFor(fixtures.ownerUser) }
  );
  assert.equal(response.status, 200);
});

test("vendor retrieves own rejected product", async () => {
  const response = await request(
    `/api/products/${fixtures.rejectedProduct._id}`,
    { token: tokenFor(fixtures.ownerUser) }
  );
  assert.equal(response.status, 200);
});

test("vendor cannot retrieve another vendor private product", async () => {
  const response = await request(
    `/api/products/${fixtures.secondProduct._id}`,
    { token: tokenFor(fixtures.ownerUser) }
  );
  assert.equal(response.status, 404);
});

test("public visitor cannot retrieve pending product", async () => {
  const response = await request(
    `/api/products/${fixtures.pendingProduct._id}`
  );
  assert.equal(response.status, 404);
});

test("public visitor cannot retrieve rejected product", async () => {
  const response = await request(
    `/api/products/${fixtures.rejectedProduct._id}`
  );
  assert.equal(response.status, 404);
});

test("administrator can retrieve product for review", async () => {
  const response = await request(
    `/api/products/${fixtures.pendingProduct._id}`,
    { token: tokenFor(fixtures.admin) }
  );
  assert.equal(response.status, 200);
});

test("vendor cannot edit another vendor product", async () => {
  const response = await request(
    `/api/products/${fixtures.secondProduct._id}`,
    {
      method: "PATCH",
      token: tokenFor(fixtures.ownerUser),
      body: { title: "Unauthorized Edit" },
    }
  );
  assert.equal(response.status, 403);
});

test("vendor can update an owned product and it remains reviewable", async () => {
  const response = await request(
    `/api/products/${fixtures.pendingProduct._id}`,
    {
      method: "PATCH",
      token: tokenFor(fixtures.ownerUser),
      body: {
        title: "Owner Pending Ebook Updated",
        shortDescription: "Updated description",
      },
    }
  );
  assert.equal(response.status, 200);

  const saved = await Product.findById(fixtures.pendingProduct._id);
  assert.equal(saved.status, "pending");
  assert.equal(saved.title, "Owner Pending Ebook Updated");
});

test("rejected product can be resubmitted by its owner", async () => {
  const response = await request(
    `/api/products/${fixtures.rejectedProduct._id}`,
    {
      method: "PATCH",
      token: tokenFor(fixtures.ownerUser),
      body: {
        description: "A revised and sufficiently detailed rejected ebook description.",
      },
    }
  );
  assert.equal(response.status, 200);

  const saved = await Product.findById(fixtures.rejectedProduct._id);
  assert.equal(saved.status, "pending");
  assert.equal(saved.rejectionReason, "");
});

test("active category listing is public", async () => {
  const response = await request("/api/categories");
  assert.equal(response.status, 200);
  assert.equal(
    response.body.data.categories.some(
      (category) => category.name === "Education"
    ),
    true
  );
});

test("vendor cannot create product in arbitrary category", async () => {
  const response = await request("/api/products", {
    method: "POST",
    token: tokenFor(fixtures.ownerUser),
    body: {
      title: "Unauthorized Category Product",
      description: "A sufficiently detailed unauthorized category description.",
      price: 15,
      category: "Unauthorized Category",
      productType: "ebook",
    },
  });
  assert.equal(response.status, 400);
});

test("unconfigured storage defaults safely to local presign contract", async () => {
  const previousProvider = process.env.STORAGE_PROVIDER;
  const previousBucket = process.env.STORAGE_BUCKET;
  const previousRegion = process.env.STORAGE_REGION;
  delete process.env.STORAGE_PROVIDER;
  delete process.env.STORAGE_BUCKET;
  delete process.env.STORAGE_REGION;

  const response = await request("/api/products/uploads/presign", {
    method: "POST",
    token: tokenFor(fixtures.ownerUser),
    body: {
      purpose: "digitalFile",
      fileName: "ebook.pdf",
      mimeType: "application/pdf",
      size: 1024,
    },
  });
  assert.equal(response.status, 200);
  assert.equal(response.body.data.uploadUrl, "/api/products/uploads/local");

  if (previousProvider) {
    process.env.STORAGE_PROVIDER = previousProvider;
  }
  if (previousBucket) {
    process.env.STORAGE_BUCKET = previousBucket;
  }
  if (previousRegion) {
    process.env.STORAGE_REGION = previousRegion;
  }
});

test("download URL does not expose a missing digital file", async () => {
  const response = await request(
    `/api/products/${fixtures.pendingProduct._id}/download-url`,
    {
      method: "POST",
      token: tokenFor(fixtures.ownerUser),
    }
  );
  assert.equal(response.status, 404);
});

test("vendor cannot approve own product", async () => {
  const response = await request(
    `/api/products/admin/${fixtures.pendingProduct._id}/review`,
    {
      method: "PATCH",
      token: tokenFor(fixtures.ownerUser),
      body: { status: "approved" },
    }
  );
  assert.equal(response.status, 403);
});

test("administrator approves product and it becomes public", async () => {
  const review = await request(
    `/api/products/admin/${fixtures.pendingProduct._id}/review`,
    {
      method: "PATCH",
      token: tokenFor(fixtures.admin),
      body: { status: "approved" },
    }
  );
  assert.equal(review.status, 200);
  const audit = await AdminAuditLog.findOne({
    action: "product.reviewed",
    targetResourceId: fixtures.pendingProduct._id,
  });
  assert.equal(audit.newValue.status, "approved");
  assert.equal(audit.previousValue.status, "pending");

  const publicProduct = await request(
    `/api/products/${fixtures.pendingProduct._id}`
  );
  assert.equal(publicProduct.status, 200);

  const marketplace = await request("/api/products");
  assert.equal(marketplace.status, 200);
  assert.equal(
    marketplace.body.data.products.some(
      (product) => product._id === String(fixtures.pendingProduct._id)
    ),
    true
  );
});

test("administrator rejects product with reason", async () => {
  const review = await request(
    `/api/products/admin/${fixtures.rejectedProduct._id}/review`,
    {
      method: "PATCH",
      token: tokenFor(fixtures.admin),
      body: {
        status: "rejected",
        rejectionReason: "Insufficient product detail.",
      },
    }
  );
  assert.equal(review.status, 200);

  const publicProduct = await request(
    `/api/products/${fixtures.rejectedProduct._id}`
  );
  assert.equal(publicProduct.status, 404);
});

test("invalid product ID is handled safely", async () => {
  const response = await request("/api/products/not-an-object-id");
  assert.equal(response.status, 400);
});

test("pagination is bounded", async () => {
  const response = await request("/api/products?page=1&limit=1");
  assert.equal(response.status, 200);
  assert.equal(response.body.data.pagination.limit, 1);
});

test("missing authentication cannot create product", async () => {
  const response = await request("/api/products", {
    method: "POST",
    body: {
      title: "Unauthenticated Product",
      description: "A sufficiently detailed unauthenticated description.",
      price: 10,
      categoryId: String(fixtures.category._id),
      productType: "ebook",
    },
  });
  assert.equal(response.status, 401);
});

test("local storage is the default development provider", () => {
  const previous = process.env.STORAGE_PROVIDER;
  delete process.env.STORAGE_PROVIDER;
  process.env.NODE_ENV = "development";
  assert.equal(getStorageProvider(), "local");
  if (previous) process.env.STORAGE_PROVIDER = previous;
});

test("approved vendor receives a local multipart upload endpoint", async () => {
  const product = await Product.create({
    title: "Local Upload Test Ebook",
    slug: "local-upload-test-ebook",
    description: "A sufficiently detailed local upload test ebook.",
    price: 10,
    category: fixtures.category.name,
    categoryRef: fixtures.category._id,
    vendor: fixtures.ownerVendor._id,
    productType: "ebook",
    status: "pending",
  });

  fixtures.localUploadProduct = product;

  const response = await multipartRequest("/api/products/uploads/local", {
    token: tokenFor(fixtures.ownerUser),
    fields: {
      purpose: "digitalFile",
      productId: String(product._id),
    },
    file: {
      name: "guide.pdf",
      mimeType: "application/pdf",
      bytes: Buffer.from("%PDF-1.4\n%ProfitLink test"),
    },
  });

  assert.equal(response.status, 201);
  assert.equal(response.body.data.fileName, "guide.pdf");
  assert.equal(typeof response.body.data.key, "string");
});

test("duplicate local filenames produce unique storage keys", async () => {
  const first = await multipartRequest("/api/products/uploads/local", {
    token: tokenFor(fixtures.ownerUser),
    fields: {
      purpose: "digitalFile",
      productId: String(fixtures.localUploadProduct._id),
    },
    file: {
      name: "guide.pdf",
      mimeType: "application/pdf",
      bytes: Buffer.from("%PDF-1.4\nfirst"),
    },
  });
  const second = await multipartRequest("/api/products/uploads/local", {
    token: tokenFor(fixtures.ownerUser),
    fields: {
      purpose: "digitalFile",
      productId: String(fixtures.localUploadProduct._id),
    },
    file: {
      name: "guide.pdf",
      mimeType: "application/pdf",
      bytes: Buffer.from("%PDF-1.4\nsecond"),
    },
  });

  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  assert.notEqual(first.body.data.key, second.body.data.key);
});

test("owner can download an attached local product file", async () => {
  const response = await fetch(
    `${baseUrl}/api/products/${fixtures.localUploadProduct._id}/download-url`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${tokenFor(fixtures.ownerUser)}`,
      },
    }
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type")?.includes("application/pdf"), true);
});

test("customer is denied local product download", async () => {
  const response = await request(
    `/api/products/${fixtures.localUploadProduct._id}/download-url`,
    {
      method: "POST",
      token: tokenFor(fixtures.customer),
    }
  );
  assert.equal(response.status, 403);
});

test("unauthenticated local download is rejected", async () => {
  const response = await request(
    `/api/products/${fixtures.localUploadProduct._id}/download-url`,
    { method: "POST" }
  );
  assert.equal(response.status, 401);
});

test("customer cannot upload local product files", async () => {
  const response = await multipartRequest("/api/products/uploads/local", {
    token: tokenFor(fixtures.customer),
    fields: {
      purpose: "digitalFile",
      productId: String(fixtures.localUploadProduct._id),
    },
    file: {
      name: "customer.pdf",
      mimeType: "application/pdf",
      bytes: Buffer.from("%PDF-1.4\ncustomer"),
    },
  });
  assert.equal(response.status, 403);
});

test("unapproved vendor cannot upload local product files", async () => {
  const response = await multipartRequest("/api/products/uploads/local", {
    token: tokenFor(fixtures.pendingUser),
    fields: {
      purpose: "digitalFile",
      productId: String(fixtures.localUploadProduct._id),
    },
    file: {
      name: "pending.pdf",
      mimeType: "application/pdf",
      bytes: Buffer.from("%PDF-1.4\npending"),
    },
  });
  assert.equal(response.status, 403);
});

test("unauthenticated local upload is rejected", async () => {
  const response = await multipartRequest("/api/products/uploads/local", {
    fields: {
      purpose: "digitalFile",
      productId: String(fixtures.localUploadProduct._id),
    },
    file: {
      name: "none.pdf",
      mimeType: "application/pdf",
      bytes: Buffer.from("%PDF-1.4\nnone"),
    },
  });
  assert.equal(response.status, 401);
});

test("invalid MIME content is rejected locally", async () => {
  const response = await multipartRequest("/api/products/uploads/local", {
    token: tokenFor(fixtures.ownerUser),
    fields: {
      purpose: "digitalFile",
      productId: String(fixtures.localUploadProduct._id),
    },
    file: {
      name: "fake.pdf",
      mimeType: "application/pdf",
      bytes: Buffer.from("not a pdf"),
    },
  });
  assert.equal(response.status, 400);
});

test("directory traversal filenames are sanitized locally", async () => {
  const response = await multipartRequest("/api/products/uploads/local", {
    token: tokenFor(fixtures.ownerUser),
    fields: {
      purpose: "digitalFile",
      productId: String(fixtures.localUploadProduct._id),
    },
    file: {
      name: "../../unsafe.pdf",
      mimeType: "application/pdf",
      bytes: Buffer.from("%PDF-1.4\nsafe"),
    },
  });
  assert.equal(response.status, 201);
  assert.equal(response.body.data.fileName.includes(".."), false);
});

test("vendor cannot upload to another vendor product", async () => {
  const response = await multipartRequest("/api/products/uploads/local", {
    token: tokenFor(fixtures.secondUser),
    fields: {
      purpose: "digitalFile",
      productId: String(fixtures.localUploadProduct._id),
    },
    file: {
      name: "other.pdf",
      mimeType: "application/pdf",
      bytes: Buffer.from("%PDF-1.4\nother"),
    },
  });
  assert.equal(response.status, 403);
});

test("missing R2 configuration fails clearly", async () => {
  const previous = process.env.STORAGE_PROVIDER;
  process.env.STORAGE_PROVIDER = "r2";
  delete process.env.STORAGE_BUCKET;
  delete process.env.STORAGE_REGION;
  delete process.env.STORAGE_ACCESS_KEY_ID;
  delete process.env.STORAGE_SECRET_ACCESS_KEY;
  delete process.env.STORAGE_ENDPOINT;

  await assert.rejects(
    () => createUploadUrl({
      key: "vendors/test/digital-products/test.pdf",
      contentType: "application/pdf",
      contentLength: 100,
    }),
    /Secure storage is not configured/
  );

  if (previous) process.env.STORAGE_PROVIDER = previous;
  else delete process.env.STORAGE_PROVIDER;
});

test("R2 presigning still works with explicitly configured credentials", async () => {
  const previous = {
    provider: process.env.STORAGE_PROVIDER,
    bucket: process.env.STORAGE_BUCKET,
    region: process.env.STORAGE_REGION,
    access: process.env.STORAGE_ACCESS_KEY_ID,
    secret: process.env.STORAGE_SECRET_ACCESS_KEY,
    endpoint: process.env.STORAGE_ENDPOINT,
  };

  process.env.STORAGE_PROVIDER = "r2";
  process.env.STORAGE_BUCKET = "test-bucket";
  process.env.STORAGE_REGION = "auto";
  process.env.STORAGE_ACCESS_KEY_ID = "test-access";
  process.env.STORAGE_SECRET_ACCESS_KEY = "test-secret";
  process.env.STORAGE_ENDPOINT = "https://example.r2.cloudflarestorage.com";

  const url = await createUploadUrl({
    key: "vendors/test/digital-products/test.pdf",
    contentType: "application/pdf",
    contentLength: 100,
  });
  assert.equal(url.startsWith("https://"), true);

  for (const [name, value] of Object.entries({
    STORAGE_PROVIDER: previous.provider,
    STORAGE_BUCKET: previous.bucket,
    STORAGE_REGION: previous.region,
    STORAGE_ACCESS_KEY_ID: previous.access,
    STORAGE_SECRET_ACCESS_KEY: previous.secret,
    STORAGE_ENDPOINT: previous.endpoint,
  })) {
    if (value) process.env[name] = value;
    else delete process.env[name];
  }
});

test("uploads directory is not exposed by static routing", async () => {
  const response = await request("/uploads/vendors/test/file.pdf");
  assert.equal(response.status, 404);
});

test("local upload rejects missing file", async () => {
  const response = await multipartRequest("/api/products/uploads/local", {
    token: tokenFor(fixtures.ownerUser),
    fields: {
      purpose: "digitalFile",
      productId: String(fixtures.localUploadProduct._id),
    },
  });
  assert.equal(response.status, 400);
});

test("local upload rejects oversized files", async () => {
  const response = await multipartRequest("/api/products/uploads/local", {
    token: tokenFor(fixtures.ownerUser),
    fields: {
      purpose: "digitalFile",
      productId: String(fixtures.localUploadProduct._id),
    },
    file: {
      name: "large.pdf",
      mimeType: "application/pdf",
      bytes: Buffer.alloc(51 * 1024 * 1024, 0),
    },
  });
  assert.equal([413, 400].includes(response.status), true);
});

test("product deletion is owner restricted", async () => {
  const owned = await request(
    `/api/products/${fixtures.pendingProduct._id}`,
    { token: tokenFor(fixtures.ownerUser) }
  );
  assert.equal(owned.status, 200);

  const deleted = await request(
    `/api/products/${fixtures.pendingProduct._id}`,
    {
      method: "DELETE",
      token: tokenFor(fixtures.ownerUser),
    }
  );
  assert.equal(deleted.status, 200);
});

test("approved product file replacement requires resubmission", async () => {
  const product = fixtures.localUploadProduct;
  await Product.updateOne(
    { _id: product._id },
    { $set: { status: "approved" } }
  );

  const response = await multipartRequest("/api/products/uploads/local", {
    token: tokenFor(fixtures.ownerUser),
    fields: {
      purpose: "digitalFile",
      productId: String(product._id),
    },
    file: {
      name: "replacement.pdf",
      mimeType: "application/pdf",
      bytes: Buffer.from("%PDF-1.4\nreplacement"),
    },
  });
  assert.equal(response.status, 409);
});

test("deleting a product with a historical purchase archives it", async () => {
  const product = await Product.create({
    title: "Historical Purchase Product",
    slug: "historical-purchase-product",
    description: "A sufficiently detailed historical purchase product.",
    price: 25,
    category: fixtures.category.name,
    categoryRef: fixtures.category._id,
    vendor: fixtures.ownerVendor._id,
    productType: "ebook",
    status: "approved",
  });
  const purchase = await Purchase.create({
    customer: fixtures.customer._id,
    product: product._id,
    vendor: fixtures.ownerVendor._id,
    amount: 25,
    currency: "NGN",
    status: "pending",
    downloadLimit: 5,
  });

  const response = await request(
    `/api/products/${product._id}`,
    {
      method: "DELETE",
      token: tokenFor(fixtures.ownerUser),
    }
  );
  assert.equal(response.status, 200);

  const saved = await Product.findById(product._id);
  assert.equal(saved?.status, "archived");
  await purchase.deleteOne();
});
