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
import AdminAuditLog from "../src/models/adminAuditLog.model.js";
import Affiliate from "../src/models/affiliate.model.js";
import AttributedSale from "../src/models/attributedSale.model.js";
import Download from "../src/models/download.model.js";
import Product from "../src/models/product.model.js";
import Purchase from "../src/models/purchase.model.js";
import ReferralVisit from "../src/models/referralVisit.model.js";
import User from "../src/models/user.model.js";
import Vendor from "../src/models/vendor.model.js";
import WithdrawalAccount from "../src/models/withdrawalAccount.model.js";
import VendorSettlementAccount from "../src/models/vendorSettlementAccount.model.js";

const baseUri = process.env.TEST_MONGODB_URI || process.env.MONGODB_URI;
assert(baseUri, "TEST_MONGODB_URI or MONGODB_URI is required");
const testUri = `${baseUri.replace(/\/$/, "")}/profitlink_user_admin_test`;
const password = "AdminTestPassword123!";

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
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

const tokenFor = (user) =>
  jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: "1h" });

before(async () => {
  await mongoose.connect(testUri);
  await Promise.all([
    AdminAuditLog.deleteMany({}),
    Affiliate.deleteMany({}),
    AttributedSale.deleteMany({}),
    Download.deleteMany({}),
    Product.deleteMany({}),
    Purchase.deleteMany({}),
    ReferralVisit.deleteMany({}),
    Vendor.deleteMany({}),
    WithdrawalAccount.deleteMany({}),
    VendorSettlementAccount.deleteMany({}),
    User.deleteMany({ email: /@user-admin-test\.example\.com$/ }),
  ]);

  const [
    admin,
    backupAdmin,
    customer,
    otherCustomer,
    vendorOwner,
    affiliateOwner,
    applicantOwner,
  ] =
    await Promise.all([
      User.create({
        firstName: "Primary",
        lastName: "Admin",
        email: "primary@user-admin-test.example.com",
        password,
        role: "admin",
        status: "active",
      }),
      User.create({
        firstName: "Backup",
        lastName: "Admin",
        email: "backup@user-admin-test.example.com",
        password,
        role: "admin",
        status: "active",
      }),
      User.create({
        firstName: "Target",
        lastName: "Customer",
        email: "target@user-admin-test.example.com",
        password,
        role: "customer",
        status: "active",
      }),
      User.create({
        firstName: "Target",
        lastName: "Customer Two",
        email: "customer-two@user-admin-test.example.com",
        password,
        role: "customer",
        status: "active",
      }),
      User.create({
        firstName: "Target",
        lastName: "Vendor",
        email: "vendor@user-admin-test.example.com",
        password,
        role: "vendor",
        status: "active",
      }),
      User.create({
        firstName: "Target",
        lastName: "Affiliate",
        email: "affiliate@user-admin-test.example.com",
        password,
        role: "main_affiliate",
        status: "active",
      }),
      User.create({
        firstName: "Pending",
        lastName: "Applicant",
        email: "applicant@user-admin-test.example.com",
        password,
        role: "main_affiliate",
        status: "active",
      }),
    ]);

  const [vendor, affiliate, applicantAffiliate] = await Promise.all([
    Vendor.create({
      user: vendorOwner._id,
      businessName: "Admin Test Vendor",
      businessEmail: "business@user-admin-test.example.com",
      businessPhone: "+2348000000000",
      businessAddress: "1 Test Street",
      status: "approved",
    }),
    Affiliate.create({
      user: affiliateOwner._id,
      role: "main_affiliate",
      referralCode: "MAIN-USERADMIN1",
      status: "approved",
    }),
    Affiliate.create({
      user: applicantOwner._id,
      role: "main_affiliate",
      referralCode: "MAIN-USERADMIN2",
      status: "pending",
    }),
  ]);

  fixtures = {
    admin,
    backupAdmin,
    customer,
    otherCustomer,
    vendorOwner,
    affiliateOwner,
    applicantOwner,
    vendor,
    affiliate,
    applicantAffiliate,
  };
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await mongoose.connect(testUri).catch(() => {});
  await Promise.all([
    AdminAuditLog.deleteMany({}),
    Affiliate.deleteMany({}),
    AttributedSale.deleteMany({}),
    Download.deleteMany({}),
    Product.deleteMany({}),
    Purchase.deleteMany({}),
    ReferralVisit.deleteMany({}),
    Vendor.deleteMany({}),
    WithdrawalAccount.deleteMany({}),
    VendorSettlementAccount.deleteMany({}),
    User.deleteMany({ email: /@user-admin-test\.example\.com$/ }),
  ]);
  await mongoose.disconnect();
});

test("admin authorization protects user and audit endpoints", async () => {
  const anonymous = await request("/api/admin/users");
  const customer = await request("/api/admin/users", {
    token: tokenFor(fixtures.customer),
  });
  const auditAnonymous = await request("/api/admin/audit-logs");
  assert.equal(anonymous.status, 401);
  assert.equal(customer.status, 403);
  assert.equal(auditAnonymous.status, 401);
});

test("user search, role/status filters and pagination return sanitized profiles", async () => {
  const response = await request(
    "/api/admin/users?q=target&role=customer&status=active&page=1&limit=1",
    { token: tokenFor(fixtures.admin) }
  );
  assert.equal(response.status, 200);
  assert.equal(response.body.data.users.length, 1);
  assert.equal(response.body.data.pagination.total, 2);
  assert.equal(JSON.stringify(response.body).includes(password), false);
  assert.equal(JSON.stringify(response.body).includes("password"), false);
  const secondPage = await request(
    "/api/admin/users?q=target&role=customer&status=active&page=2&limit=1",
    { token: tokenFor(fixtures.admin) }
  );
  assert.equal(secondPage.status, 200);
  assert.equal(secondPage.body.data.users.length, 1);
  assert.notEqual(
    secondPage.body.data.users[0].email,
    response.body.data.users[0].email
  );

  const emailSearch = await request(
    `/api/admin/users?q=${encodeURIComponent(fixtures.vendorOwner.email)}&role=vendor&status=active`,
    { token: tokenFor(fixtures.admin) }
  );
  assert.equal(emailSearch.status, 200);
  assert.equal(emailSearch.body.data.pagination.total, 1);
  assert.equal(emailSearch.body.data.users[0].email, fixtures.vendorOwner.email);

  const invalidRole = await request("/api/admin/users?role=superadmin", {
    token: tokenFor(fixtures.admin),
  });
  assert.equal(invalidRole.status, 400);
});

test("user detail and activity omit passwords and transaction amounts", async () => {
  const product = await Product.create({
    title: "Administrative Activity Product",
    slug: "admin-activity-product",
    description: "A test product with a sufficiently long description.",
    price: 123456.78,
    category: "Test",
    vendor: fixtures.vendor._id,
    productType: "ebook",
    status: "approved",
  });
  await Purchase.create({
    customer: fixtures.customer._id,
    product: product._id,
    vendor: fixtures.vendor._id,
    amount: 12345678,
    currency: "NGN",
    status: "verified",
  });

  const detail = await request(`/api/admin/users/${fixtures.customer._id}`, {
    token: tokenFor(fixtures.admin),
  });
  const activity = await request(
    `/api/admin/users/${fixtures.customer._id}/activity`,
    { token: tokenFor(fixtures.admin) }
  );
  assert.equal(detail.status, 200);
  assert.equal(activity.status, 200);
  assert.equal(activity.body.data.counts.purchases, 1);
  const activityJson = JSON.stringify(activity.body);
  assert.equal(activityJson.includes(password), false);
  assert.equal(activityJson.includes("12345678"), false);
  assert.equal(activityJson.includes("amount"), false);
});

test("user suspension and reactivation synchronize vendor state without changing role", async () => {
  const suspended = await request(
    `/api/admin/users/${fixtures.vendorOwner._id}/status`,
    {
      method: "PATCH",
      token: tokenFor(fixtures.admin),
      body: { status: "suspended", reason: "Policy review" },
    }
  );
  assert.equal(suspended.status, 200);
  assert.equal(suspended.body.data.user.role, "vendor");
  assert.equal((await User.findById(fixtures.vendorOwner._id)).status, "suspended");
  assert.equal((await Vendor.findById(fixtures.vendor._id)).status, "suspended");
  assert.equal(
    (await request("/api/vendors/me", { token: tokenFor(fixtures.vendorOwner) })).status,
    403
  );

  const reactivated = await request(
    `/api/admin/users/${fixtures.vendorOwner._id}/status`,
    {
      method: "PATCH",
      token: tokenFor(fixtures.admin),
      body: { status: "active", reason: "Review completed" },
    }
  );
  assert.equal(reactivated.status, 200);
  assert.equal(reactivated.body.data.user.role, "vendor");
  assert.equal((await User.findById(fixtures.vendorOwner._id)).status, "active");
  assert.equal((await Vendor.findById(fixtures.vendor._id)).status, "approved");
  assert.equal(
    (await request("/api/vendors/me", { token: tokenFor(fixtures.vendorOwner) })).status,
    200
  );

  const reviewSuspension = await request(
    `/api/vendors/${fixtures.vendor._id}/review`,
    {
      method: "PATCH",
      token: tokenFor(fixtures.admin),
      body: { status: "suspended" },
    }
  );
  assert.equal(reviewSuspension.status, 200);
  assert.equal((await User.findById(fixtures.vendorOwner._id)).status, "suspended");
  assert.equal(
    (
      await request("/api/vendors/me/earnings", {
        token: tokenFor(fixtures.vendorOwner),
      })
    ).status,
    403
  );
  const vendorReactivation = await request(
    `/api/admin/users/${fixtures.vendorOwner._id}/status`,
    {
      method: "PATCH",
      token: tokenFor(fixtures.admin),
      body: { status: "active", reason: "Vendor review completed" },
    }
  );
  assert.equal(vendorReactivation.status, 200);
  assert.equal((await Vendor.findById(fixtures.vendor._id)).status, "approved");
});

test("affiliate suspension blocks referral access and reactivation restores the approved profile", async () => {
  const suspended = await request(
    `/api/admin/users/${fixtures.affiliateOwner._id}/status`,
    {
      method: "PATCH",
      token: tokenFor(fixtures.admin),
      body: { status: "suspended", reason: "Account review" },
    }
  );
  assert.equal(suspended.status, 200);
  assert.equal((await Affiliate.findById(fixtures.affiliate._id)).status, "suspended");
  assert.equal(suspended.body.data.user.role, "main_affiliate");
  assert.equal(
    (await request(`/api/affiliates/${fixtures.affiliate.referralCode}`)).status,
    404
  );
  assert.equal(
    (
      await request("/api/withdrawals/balance", {
        token: tokenFor(fixtures.affiliateOwner),
      })
    ).status,
    403
  );

  const reactivated = await request(
    `/api/admin/users/${fixtures.affiliateOwner._id}/status`,
    {
      method: "PATCH",
      token: tokenFor(fixtures.admin),
      body: { status: "active", reason: "Review completed" },
    }
  );
  assert.equal(reactivated.status, 200);
  assert.equal((await Affiliate.findById(fixtures.affiliate._id)).status, "approved");
  assert.equal(
    (await request(`/api/affiliates/${fixtures.affiliate.referralCode}`)).status,
    200
  );
});

test("affiliate rejection and reapproval synchronize user role and create audit events", async () => {
  const rejected = await request(
    `/api/admin/affiliates/${fixtures.applicantAffiliate._id}/status`,
    {
      method: "PATCH",
      token: tokenFor(fixtures.admin),
      body: { status: "rejected", reason: "Application not complete" },
    }
  );
  assert.equal(rejected.status, 200);
  let user = await User.findById(fixtures.applicantOwner._id);
  assert.equal(user.role, "customer");
  assert.equal(user.status, "active");

  const approved = await request(
    `/api/admin/affiliates/${fixtures.applicantAffiliate._id}/status`,
    {
      method: "PATCH",
      token: tokenFor(fixtures.admin),
      body: { status: "approved", reason: "Application verified" },
    }
  );
  assert.equal(approved.status, 200);
  user = await User.findById(fixtures.applicantOwner._id);
  assert.equal(user.role, "main_affiliate");
  assert.equal(user.status, "active");
  assert.equal(
    await AdminAuditLog.countDocuments({
      targetAffiliate: fixtures.applicantAffiliate._id,
      action: "affiliate.status_changed",
    }),
    2
  );
});

test("admin actions reject role escalation and protect administrator accounts", async () => {
  const escalation = await request(
    `/api/admin/users/${fixtures.customer._id}/status`,
    {
      method: "PATCH",
      token: tokenFor(fixtures.admin),
      body: {
        status: "active",
        role: "admin",
        reason: "Attempted role escalation",
      },
    }
  );
  const selfSuspend = await request(
    `/api/admin/users/${fixtures.admin._id}/status`,
    {
      method: "PATCH",
      token: tokenFor(fixtures.admin),
      body: { status: "suspended", reason: "Self suspension attempt" },
    }
  );
  const adminSuspend = await request(
    `/api/admin/users/${fixtures.backupAdmin._id}/status`,
    {
      method: "PATCH",
      token: tokenFor(fixtures.admin),
      body: { status: "suspended", reason: "Protect administrator" },
    }
  );
  assert.equal(escalation.status, 400);
  assert.equal(selfSuspend.status, 409);
  assert.equal(adminSuspend.status, 409);
  assert.equal((await User.findById(fixtures.customer._id)).role, "customer");
  assert.equal((await User.findById(fixtures.backupAdmin._id)).status, "active");
});

test("affiliate listing and performance expose hierarchy and status-based counts", async () => {
  const child = await Affiliate.create({
    user: fixtures.otherCustomer._id,
    role: "sub_affiliate",
    referralCode: "SUB-USERADMIN1",
    sponsor: fixtures.affiliate._id,
    mainAffiliate: fixtures.affiliate._id,
    status: "pending",
  });
  const sale = new AttributedSale({
    purchase: new mongoose.Types.ObjectId(),
    transaction: new mongoose.Types.ObjectId(),
    affiliate: fixtures.affiliate._id,
    customer: fixtures.customer._id,
    directRole: "main_affiliate",
    amount: 5000,
    currency: "NGN",
    status: "successful",
    verifiedAt: new Date(),
  });
  await sale.save();
  await ReferralVisit.create({
    affiliate: fixtures.affiliate._id,
    referralCode: fixtures.affiliate.referralCode,
    attributionStatus: "visited",
  });

  const list = await request(
    "/api/admin/affiliates?role=main_affiliate&status=approved&q=Target",
    { token: tokenFor(fixtures.admin) }
  );
  const performance = await request(
    `/api/admin/affiliates/${fixtures.affiliate._id}/performance`,
    { token: tokenFor(fixtures.admin) }
  );
  const details = await request(
    `/api/admin/affiliates/${fixtures.affiliate._id}`,
    { token: tokenFor(fixtures.admin) }
  );
  assert.equal(list.status, 200);
  assert.equal(list.body.data.pagination.total, 1);
  assert.equal(performance.status, 200);
  assert.equal(performance.body.data.performance.successfulSalesCount, 1);
  assert.equal(performance.body.data.performance.referralVisits.visited, 1);
  assert.equal(details.status, 200);
  assert.equal(
    String(details.body.data.hierarchy.subAffiliates[0]._id),
    String(child._id)
  );
});

test("administrative status changes are audited without recording financial secrets", async () => {
  const logs = await AdminAuditLog.find({ targetUser: fixtures.vendorOwner._id })
    .populate("adminUser", "email role")
    .lean();
  assert.equal(logs.length, 4);
  assert.ok(logs.every((log) => String(log.adminUser._id) === String(fixtures.admin._id)));
  assert.ok(logs.some((log) => log.action === "user.suspended"));
  assert.ok(logs.some((log) => log.action === "user.reactivated"));
  assert.ok(logs.some((log) => log.action === "vendor.status_changed"));

  const response = await request("/api/admin/audit-logs?action=user.suspended", {
    token: tokenFor(fixtures.admin),
  });
  assert.equal(response.status, 200);
  assert.ok(response.body.data.auditLogs.length >= 2);
  assert.equal(JSON.stringify(response.body).includes(password), false);
});

test("public registration rejects privileged role assignment", async () => {
  const response = await request("/api/auth/register", {
    method: "POST",
    body: {
      firstName: "Escalation",
      lastName: "Attempt",
      email: "escalation@user-admin-test.example.com",
      password,
      confirmPassword: password,
      role: "admin",
    },
  });
  assert.equal(response.status, 400);
  assert.equal(
    await User.exists({ email: "escalation@user-admin-test.example.com" }),
    null
  );
});

test("audit reasons containing likely bank details are rejected before mutation", async () => {
  const response = await request(
    `/api/admin/users/${fixtures.customer._id}/status`,
    {
      method: "PATCH",
      token: tokenFor(fixtures.admin),
      body: {
        status: "suspended",
        reason: "bank account 123456789012",
      },
    }
  );
  assert.equal(response.status, 400);
  assert.equal((await User.findById(fixtures.customer._id)).status, "active");
});
