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
import User from "../src/models/user.model.js";
import Affiliate from "../src/models/affiliate.model.js";

const baseUri = process.env.TEST_MONGODB_URI || process.env.MONGODB_URI;
assert(baseUri, "TEST_MONGODB_URI or MONGODB_URI is required");
const testUri = `${baseUri.replace(/\/$/, "")}/profitlink_affiliate_test`;
const password = "AffiliateTest123!";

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
  await Affiliate.deleteMany({});
  await User.deleteMany({
    email: { $regex: /^affiliate-(admin|main|sub|third|customer|vendor|duplicate)(@|-)/ },
  });

  const admin = await User.create({
    firstName: "Affiliate",
    lastName: "Admin",
    email: "affiliate-admin@example.com",
    password,
    role: "admin",
    status: "active",
  });
  const mainCustomer = await User.create({
    firstName: "Main",
    lastName: "Customer",
    email: "affiliate-main@example.com",
    password,
    role: "customer",
    status: "active",
  });
  const subCustomer = await User.create({
    firstName: "Sub",
    lastName: "Customer",
    email: "affiliate-sub@example.com",
    password,
    role: "customer",
    status: "active",
  });
  const thirdCustomer = await User.create({
    firstName: "Third",
    lastName: "Customer",
    email: "affiliate-third@example.com",
    password,
    role: "customer",
    status: "active",
  });
  const duplicateCustomer = await User.create({
    firstName: "Duplicate",
    lastName: "Customer",
    email: "affiliate-duplicate@example.com",
    password,
    role: "customer",
    status: "active",
  });
  const vendor = await User.create({
    firstName: "Affiliate",
    lastName: "Vendor",
    email: "affiliate-vendor@example.com",
    password,
    role: "vendor",
    status: "active",
  });

  fixtures = {
    admin,
    mainCustomer,
    subCustomer,
    thirdCustomer,
    duplicateCustomer,
    vendor,
  };

  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await mongoose.connect(testUri).catch(() => {});
  await Affiliate.deleteMany({});
  await User.deleteMany({
    email: { $regex: /^affiliate-(admin|main|sub|third|customer|vendor|duplicate)(@|-)/ },
  });
  await mongoose.disconnect();
});

test("main affiliate registration creates pending profile and role", async () => {
  const response = await request("/api/affiliates/main/register", {
    method: "POST",
    token: tokenFor(fixtures.mainCustomer),
  });
  assert.equal(response.status, 201);
  const profile = await Affiliate.findOne({ user: fixtures.mainCustomer._id });
  const user = await User.findById(fixtures.mainCustomer._id);
  assert.equal(profile.status, "pending");
  assert.equal(profile.role, "main_affiliate");
  assert.equal(user.role, "main_affiliate");
  fixtures.mainAffiliate = profile;
});

test("vendor cannot register as an affiliate", async () => {
  const response = await request("/api/affiliates/main/register", {
    method: "POST",
    token: tokenFor(fixtures.vendor),
  });
  assert.equal(response.status, 403);
});

test("admin approves main affiliate", async () => {
  const response = await request(
    `/api/admin/affiliates/${fixtures.mainAffiliate._id}/status`,
    {
      method: "PATCH",
      token: tokenFor(fixtures.admin),
      body: { status: "approved" },
    }
  );
  assert.equal(response.status, 200);
  fixtures.mainAffiliate = await Affiliate.findById(fixtures.mainAffiliate._id);
  assert.equal(fixtures.mainAffiliate.status, "approved");
});

test("sub affiliate requires valid main sponsor code", async () => {
  const invalid = await request("/api/affiliates/sub/register", {
    method: "POST",
    token: tokenFor(fixtures.subCustomer),
    body: { referralCode: "INVALID-CODE" },
  });
  assert.equal(invalid.status, 404);

  const valid = await request("/api/affiliates/sub/register", {
    method: "POST",
    token: tokenFor(fixtures.subCustomer),
    body: { referralCode: fixtures.mainAffiliate.referralCode },
  });
  assert.equal(valid.status, 201);
  fixtures.subAffiliate = await Affiliate.findOne({
    user: fixtures.subCustomer._id,
  });
  assert.equal(String(fixtures.subAffiliate.sponsor), String(fixtures.mainAffiliate._id));
  assert.equal(String(fixtures.subAffiliate.mainAffiliate), String(fixtures.mainAffiliate._id));
});

test("main affiliate cannot sponsor itself", async () => {
  const response = await request("/api/affiliates/sub/register", {
    method: "POST",
    token: tokenFor(fixtures.mainCustomer),
    body: { referralCode: fixtures.mainAffiliate.referralCode },
  });
  assert.equal(response.status, 403);
});

test("sub affiliate cannot self-refer", async () => {
  const response = await request("/api/affiliates/sub/register", {
    method: "POST",
    token: tokenFor(fixtures.subCustomer),
    body: { referralCode: fixtures.mainAffiliate.referralCode },
  });
  assert.equal(response.status, 409);
});

test("admin approves sub affiliate", async () => {
  const response = await request(
    `/api/admin/affiliates/${fixtures.subAffiliate._id}/status`,
    {
      method: "PATCH",
      token: tokenFor(fixtures.admin),
      body: { status: "approved" },
    }
  );
  assert.equal(response.status, 200);
  fixtures.subAffiliate = await Affiliate.findById(fixtures.subAffiliate._id);
});

test("third-party affiliate joins through sub and retains main", async () => {
  const response = await request("/api/affiliates/third-party/register", {
    method: "POST",
    token: tokenFor(fixtures.thirdCustomer),
    body: { referralCode: fixtures.subAffiliate.referralCode },
  });
  assert.equal(response.status, 201);
  fixtures.thirdAffiliate = await Affiliate.findOne({
    user: fixtures.thirdCustomer._id,
  });
  assert.equal(String(fixtures.thirdAffiliate.sponsor), String(fixtures.subAffiliate._id));
  assert.equal(String(fixtures.thirdAffiliate.mainAffiliate), String(fixtures.mainAffiliate._id));
});

test("duplicate affiliate registration is rejected", async () => {
  const response = await request("/api/affiliates/main/register", {
    method: "POST",
    token: tokenFor(fixtures.mainCustomer),
  });
  assert.equal(response.status, 409);
});

test("wrong sponsor role is rejected", async () => {
  const wrong = await request("/api/affiliates/sub/register", {
    method: "POST",
    token: tokenFor(fixtures.duplicateCustomer),
    body: { referralCode: fixtures.subAffiliate.referralCode },
  });
  assert.equal(wrong.status, 404);
});

test("customer cannot change independence status", async () => {
  const response = await request(
    `/api/admin/affiliates/${fixtures.thirdAffiliate._id}/independence`,
    {
      method: "PATCH",
      token: tokenFor(fixtures.thirdCustomer),
      body: { status: "approved" },
    }
  );
  assert.equal(response.status, 403);
});

test("independence requires data-backed eligibility", async () => {
  const response = await request(
    `/api/admin/affiliates/${fixtures.thirdAffiliate._id}/independence`,
    {
      method: "PATCH",
      token: tokenFor(fixtures.admin),
      body: { status: "approved" },
    }
  );
  assert.equal(response.status, 409);
});

test("affiliate network is private and referral lookup is public-safe", async () => {
  const network = await request("/api/affiliates/my-network", {
    token: tokenFor(fixtures.mainCustomer),
  });
  assert.equal(network.status, 200);

  const publicLookup = await request(
    `/api/affiliates/${fixtures.mainAffiliate.referralCode}`
  );
  assert.equal(publicLookup.status, 200);
  assert.equal(publicLookup.body.data.affiliate.referralCode, fixtures.mainAffiliate.referralCode);
});

test("unauthenticated affiliate registration is rejected", async () => {
  const response = await request("/api/affiliates/main/register", {
    method: "POST",
  });
  assert.equal(response.status, 401);
});
