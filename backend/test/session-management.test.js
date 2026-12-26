import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import dotenv from "dotenv";
import dns from "node:dns";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { fileURLToPath } from "node:url";

dotenv.config({
  path: fileURLToPath(new URL("../src/.env", import.meta.url)),
});
dns.setServers(["1.1.1.1", "8.8.8.8"]);

import app from "../src/app.js";
import AdminAuditLog from "../src/models/adminAuditLog.model.js";
import Affiliate from "../src/models/affiliate.model.js";
import RefreshToken from "../src/models/refreshToken.model.js";
import User from "../src/models/user.model.js";
import UserSession from "../src/models/userSession.model.js";
import Vendor from "../src/models/vendor.model.js";
import { issuePasswordResetToken } from "../src/services/auth-recovery.service.js";

const baseUri = process.env.TEST_MONGODB_URI || process.env.MONGODB_URI;
assert(baseUri, "TEST_MONGODB_URI or MONGODB_URI is required");
const testUri = `${baseUri.replace(/\/$/, "")}/profitlink_session_management_test`;
const password = "SessionTestPassword123!";
const changedPassword = "SessionChangedPassword456!";

let server;
let baseUrl;
let accountIndex = 0;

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

const createUser = async (role = "customer") => {
  accountIndex += 1;
  return User.create({
    firstName: "Session",
    lastName: `User${accountIndex}`,
    email: `session-${accountIndex}@session-test.example.com`,
    password,
    role,
    status: "active",
  });
};

const login = async (user, passwordValue = password) => {
  const response = await request("/api/auth/login", {
    method: "POST",
    body: { email: user.email, password: passwordValue },
  });
  assert.equal(response.status, 200);
  return response.body;
};

const refresh = (refreshToken) =>
  request("/api/auth/refresh", {
    method: "POST",
    body: { refreshToken },
  });

before(async () => {
  await mongoose.connect(testUri);
  await Promise.all([
    AdminAuditLog.deleteMany({}),
    Affiliate.deleteMany({}),
    RefreshToken.deleteMany({}),
    UserSession.deleteMany({}),
    Vendor.deleteMany({}),
    User.deleteMany({ email: /@session-test\.example\.com$/ }),
  ]);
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
    RefreshToken.deleteMany({}),
    UserSession.deleteMany({}),
    Vendor.deleteMany({}),
    User.deleteMany({ email: /@session-test\.example\.com$/ }),
  ]);
  await mongoose.disconnect();
});

test("login issues a persisted hashed refresh token and rotation detects replay", async () => {
  const user = await createUser();
  const initial = await login(user);
  const stored = await RefreshToken.findOne({ session: initial.session.id })
    .select("+tokenHash");
  assert.ok(initial.refreshToken);
  assert.notEqual(stored.tokenHash, initial.refreshToken);
  assert.equal(initial.accessTokenExpiresIn, process.env.JWT_EXPIRES_IN || "1d");

  const rotated = await refresh(initial.refreshToken);
  assert.equal(rotated.status, 200);
  assert.notEqual(rotated.body.refreshToken, initial.refreshToken);

  const replay = await refresh(initial.refreshToken);
  assert.equal(replay.status, 401);
  assert.match(replay.body.message, /reuse detected/i);
  assert.equal(
    (await UserSession.findById(initial.session.id)).revocationReason,
    "refresh_reuse"
  );
  assert.equal((await refresh(rotated.body.refreshToken)).status, 401);
  assert.equal(
    (await request("/api/auth/me", { token: rotated.body.token })).status,
    401
  );
});

test("malformed, unknown, and expired refresh tokens are rejected", async () => {
  assert.equal((await refresh("invalid")).status, 401);
  assert.equal((await refresh("a".repeat(64))).status, 401);

  const user = await createUser();
  const issued = await login(user);
  await RefreshToken.collection.updateOne(
    { session: new mongoose.Types.ObjectId(issued.session.id), status: "active" },
    { $set: { expiresAt: new Date(Date.now() - 1000) } }
  );
  assert.equal((await refresh(issued.refreshToken)).status, 401);
  assert.equal(
    (await UserSession.findById(issued.session.id)).revocationReason,
    "expired"
  );
});

test("logout current session and logout-all invalidate refresh and access tokens", async () => {
  const user = await createUser();
  const current = await login(user);
  const logout = await request("/api/auth/logout", {
    method: "POST",
    token: current.token,
  });
  assert.equal(logout.status, 200);
  assert.equal(
    (await request("/api/auth/me", { token: current.token })).status,
    401
  );
  assert.equal((await refresh(current.refreshToken)).status, 401);

  const first = await login(user);
  const second = await login(user);
  const legacyToken = jwt.sign({ id: user._id }, process.env.JWT_SECRET, {
    expiresIn: "1h",
  });
  assert.equal((await request("/api/auth/me", { token: legacyToken })).status, 200);
  const logoutAll = await request("/api/auth/logout-all", {
    method: "POST",
    token: first.token,
  });
  assert.equal(logoutAll.status, 200);
  assert.equal(logoutAll.body.data.revokedSessionCount, 2);
  assert.equal(
    (await request("/api/auth/me", { token: second.token })).status,
    401
  );
  assert.equal((await request("/api/auth/me", { token: legacyToken })).status, 401);
  assert.equal((await refresh(second.refreshToken)).status, 401);
});

test("session listing and selected revocation are private to the owning user", async () => {
  const owner = await createUser();
  const other = await createUser();
  const first = await login(owner);
  const second = await login(owner);
  const foreign = await login(other);

  const listed = await request("/api/auth/sessions", { token: first.token });
  assert.equal(listed.status, 200);
  assert.equal(listed.body.data.sessions.length, 2);
  assert.equal(JSON.stringify(listed.body).includes(first.refreshToken), false);

  const otherSessionId = String(second.session.id);
  const crossAccount = await request(`/api/auth/sessions/${otherSessionId}`, {
    method: "DELETE",
    token: foreign.token,
  });
  assert.equal(crossAccount.status, 404);
  assert.equal((await request("/api/auth/me", { token: second.token })).status, 200);

  const revoked = await request(`/api/auth/sessions/${otherSessionId}`, {
    method: "DELETE",
    token: first.token,
  });
  assert.equal(revoked.status, 200);
  assert.equal((await request("/api/auth/me", { token: second.token })).status, 401);
  assert.equal((await request("/api/auth/me", { token: first.token })).status, 200);
});

test("admins can list and revoke one or all of a user's sessions with audit events", async () => {
  const admin = await createUser("admin");
  const owner = await createUser();
  const adminLogin = await login(admin);
  const first = await login(owner);
  const second = await login(owner);

  const denied = await request(`/api/admin/users/${owner._id}/sessions`, {
    token: first.token,
  });
  assert.equal(denied.status, 403);

  const listed = await request(`/api/admin/users/${owner._id}/sessions`, {
    token: adminLogin.token,
  });
  assert.equal(listed.status, 200);
  assert.equal(listed.body.data.sessions.length, 2);

  const revokedOne = await request(
    `/api/admin/users/${owner._id}/sessions/${first.session.id}`,
    {
      method: "DELETE",
      token: adminLogin.token,
      body: { reason: "User reported an unrecognized device" },
    }
  );
  assert.equal(revokedOne.status, 200);
  assert.equal((await request("/api/auth/me", { token: first.token })).status, 401);
  assert.equal((await request("/api/auth/me", { token: second.token })).status, 200);

  const revokedAll = await request(`/api/admin/users/${owner._id}/sessions`, {
    method: "DELETE",
    token: adminLogin.token,
    body: { reason: "Account security review completed" },
  });
  assert.equal(revokedAll.status, 200);
  assert.equal(revokedAll.body.data.revokedSessionCount, 1);
  assert.equal((await request("/api/auth/me", { token: second.token })).status, 401);
  assert.equal(
    await AdminAuditLog.countDocuments({
      adminUser: admin._id,
      targetUser: owner._id,
      action: "auth.sessions_revoked",
    }),
    2
  );
});

test("password reset and password change revoke persistent sessions", async () => {
  const user = await createUser();
  const resetLogin = await login(user);
  const resetToken = issuePasswordResetToken(user);
  await user.save();
  const reset = await request("/api/auth/reset-password", {
    method: "POST",
    body: {
      token: resetToken,
      newPassword: changedPassword,
      confirmPassword: changedPassword,
    },
  });
  assert.equal(reset.status, 200);
  assert.equal((await refresh(resetLogin.refreshToken)).status, 401);

  const updatedUser = await User.findById(user._id);
  const changedLogin = await login(updatedUser, changedPassword);
  const changed = await request("/api/auth/password", {
    method: "PATCH",
    token: changedLogin.token,
    body: {
      currentPassword: changedPassword,
      newPassword: password,
      confirmPassword: password,
    },
  });
  assert.equal(changed.status, 200);
  assert.equal((await refresh(changedLogin.refreshToken)).status, 401);
});

test("suspension revokes sessions and reactivation never restores them", async () => {
  const admin = await createUser("admin");
  const user = await createUser();
  const adminLogin = await login(admin);
  const issued = await login(user);

  const suspension = await request(`/api/admin/users/${user._id}/status`, {
    method: "PATCH",
    token: adminLogin.token,
    body: { status: "suspended", reason: "Security review" },
  });
  assert.equal(suspension.status, 200);
  assert.equal((await refresh(issued.refreshToken)).status, 401);

  const reactivation = await request(`/api/admin/users/${user._id}/status`, {
    method: "PATCH",
    token: adminLogin.token,
    body: { status: "active", reason: "Review completed" },
  });
  assert.equal(reactivation.status, 200);
  assert.equal((await refresh(issued.refreshToken)).status, 401);
});

test("vendor and affiliate review suspensions revoke their sessions", async () => {
  const admin = await createUser("admin");
  const vendorUser = await createUser("vendor");
  const affiliateUser = await createUser("main_affiliate");
  const adminLogin = await login(admin);
  const vendorLogin = await login(vendorUser);
  const affiliateLogin = await login(affiliateUser);
  const vendor = await Vendor.create({
    user: vendorUser._id,
    businessName: "Session Test Vendor",
    businessEmail: "business@session-test.example.com",
    businessPhone: "+2348000000000",
    businessAddress: "1 Session Test Street",
    status: "approved",
  });
  const affiliate = await Affiliate.create({
    user: affiliateUser._id,
    role: "main_affiliate",
    referralCode: "SESSION-TEST-AFF",
    status: "approved",
  });

  const vendorSuspension = await request(
    `/api/vendors/${vendor._id}/review`,
    {
      method: "PATCH",
      token: adminLogin.token,
      body: { status: "suspended" },
    }
  );
  const affiliateSuspension = await request(
    `/api/admin/affiliates/${affiliate._id}/status`,
    {
      method: "PATCH",
      token: adminLogin.token,
      body: { status: "suspended", reason: "Session security review" },
    }
  );
  assert.equal(vendorSuspension.status, 200);
  assert.equal(affiliateSuspension.status, 200);
  assert.equal((await refresh(vendorLogin.refreshToken)).status, 401);
  assert.equal((await refresh(affiliateLogin.refreshToken)).status, 401);
});

test("concurrent refresh requests consume one token and revoke the reused family", async () => {
  const user = await createUser();
  const issued = await login(user);
  const responses = await Promise.all([
    refresh(issued.refreshToken),
    refresh(issued.refreshToken),
  ]);

  assert.deepEqual(
    responses.map(({ status }) => status).sort(),
    [200, 401]
  );
  const winner = responses.find(({ status }) => status === 200);
  assert.ok(winner);
  assert.equal((await refresh(winner.body.refreshToken)).status, 401);
});
