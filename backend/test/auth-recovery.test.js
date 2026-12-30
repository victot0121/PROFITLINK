import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { testDatabaseUri } from "./helpers/test-database.js";
import jwt from "jsonwebtoken";

import app from "../src/app.js";
import AdminAuditLog from "../src/models/adminAuditLog.model.js";
import RefreshToken from "../src/models/refreshToken.model.js";
import User from "../src/models/user.model.js";
import UserSession from "../src/models/userSession.model.js";
import RateLimitEntry from "../src/models/rateLimitEntry.model.js";
import { issuePasswordResetToken } from "../src/services/auth-recovery.service.js";
import { setEmailTransportForTesting } from "../src/services/email.service.js";

const testUri = testDatabaseUri("profitlink_auth_recovery_test");
const password = "StrongCurrentPassword123!";
const changedPassword = "ChangedPassword456!Secure";

let server;
let baseUrl;
let emailMessages;
let restoreTransport;
let originalEmailEnvironment;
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
  return {
    status: response.status,
    body: text ? JSON.parse(text) : null,
  };
};

const tokenFor = (user) =>
  jwt.sign(
    {
      id: user._id,
      tokenVersion: Number.isSafeInteger(user.authTokenVersion)
        ? user.authTokenVersion
        : 0,
    },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  );

const registerAccount = async () => {
  accountIndex += 1;
  const response = await request("/api/auth/register", {
    method: "POST",
    body: {
      firstName: "Recovery",
      lastName: `User${accountIndex}`,
      email: `auth-recovery-${accountIndex}@auth-recovery-test.example.com`,
      password,
      confirmPassword: password,
    },
  });
  assert.equal(response.status, 201);
  return response;
};

const tokenFromEmail = (message) => {
  const match = message.text.match(/[?&]token=([a-fA-F0-9]{64})/);
  assert.ok(match, "expected a tokenized action link in the delivered email");
  return match[1];
};

const verifyRequest = (token) =>
  request("/api/auth/verify-email", {
    method: "POST",
    body: { token },
  });

const forgotRequest = (email) =>
  request("/api/auth/forgot-password", {
    method: "POST",
    body: { email },
  });

const resetRequest = (token, newPasswordValue, confirmPassword = newPasswordValue) =>
  request("/api/auth/reset-password", {
    method: "POST",
    body: {
      token,
      newPassword: newPasswordValue,
      confirmPassword,
    },
  });

before(async () => {
  await mongoose.connect(testUri);
  await Promise.all([
    AdminAuditLog.deleteMany({}),
    RefreshToken.deleteMany({}),
    UserSession.deleteMany({}),
    RateLimitEntry.deleteMany({}),
    User.deleteMany({ email: /@auth-recovery-test\.example\.com$/ }),
  ]);
  emailMessages = [];
  restoreTransport = setEmailTransportForTesting({
    sendMail: async (message) => {
      emailMessages.push(message);
      return { accepted: [message.to] };
    },
  });
  originalEmailEnvironment = {
    EMAIL_VERIFICATION_URL: process.env.EMAIL_VERIFICATION_URL,
    PASSWORD_RESET_URL: process.env.PASSWORD_RESET_URL,
  };
  process.env.EMAIL_VERIFICATION_URL = "https://web.example.test/verify-email";
  process.env.PASSWORD_RESET_URL = "https://web.example.test/reset-password";

  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await mongoose.connect(testUri).catch(() => {});
  await Promise.all([
    AdminAuditLog.deleteMany({}),
    RefreshToken.deleteMany({}),
    UserSession.deleteMany({}),
    RateLimitEntry.deleteMany({}),
    User.deleteMany({ email: /@auth-recovery-test\.example\.com$/ }),
  ]);
  if (restoreTransport) restoreTransport();
  for (const [key, value] of Object.entries(originalEmailEnvironment || {})) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  await mongoose.disconnect();
});

test("registration sends a hashed verification token and keeps unverified login compatible", async () => {
  const response = await registerAccount();
  const verificationToken = tokenFromEmail(emailMessages.at(-1));
  const user = await User.findOne({ email: response.body.user.email })
    .select("+emailVerificationTokenHash");
  assert.equal(user.emailVerified, false);
  assert.notEqual(user.emailVerificationTokenHash, verificationToken);
  assert.equal(response.body.verificationEmailSent, true);
  assert.equal(JSON.stringify(response.body).includes(verificationToken), false);

  const login = await request("/api/auth/login", {
    method: "POST",
    body: { email: user.email, password },
  });
  assert.equal(login.status, 200);
});

test("valid verification succeeds once; invalid and reused tokens fail", async () => {
  const response = await registerAccount();
  const verificationToken = tokenFromEmail(emailMessages.at(-1));

  const invalid = await verifyRequest("a".repeat(64));
  const verified = await verifyRequest(verificationToken);
  const reused = await verifyRequest(verificationToken);
  assert.equal(invalid.status, 400);
  assert.equal(verified.status, 200);
  assert.equal(verified.body.data.emailVerified, true);
  assert.equal(reused.status, 400);
  assert.equal(
    (await User.findOne({ email: response.body.user.email })).emailVerified,
    true
  );
  assert.equal(
    await AdminAuditLog.countDocuments({
      targetUser: response.body.user.id,
      action: "auth.email_verified",
    }),
    1
  );
});

test("expired verification tokens are rejected", async () => {
  const response = await registerAccount();
  const token = tokenFromEmail(emailMessages.at(-1));
  await User.updateOne(
    { email: response.body.user.email },
    { $set: { emailVerificationExpiresAt: new Date(Date.now() - 1000) } }
  );
  assert.equal((await verifyRequest(token)).status, 400);
});

test("resending verification rotates and invalidates the previous token", async () => {
  const registration = await registerAccount();
  const previousToken = tokenFromEmail(emailMessages.at(-1));
  const response = await request("/api/auth/resend-verification", {
    method: "POST",
    body: { email: registration.body.user.email },
  });
  const replacementToken = tokenFromEmail(emailMessages.at(-1));
  assert.equal(response.status, 202);
  assert.equal(response.body.message.includes(registration.body.user.email), false);
  assert.notEqual(previousToken, replacementToken);
  assert.equal((await verifyRequest(previousToken)).status, 400);
  assert.equal((await verifyRequest(replacementToken)).status, 200);
});

test("forgot-password responses do not reveal account existence", async () => {
  const registration = await registerAccount();
  const existing = await forgotRequest(registration.body.user.email);
  const unknown = await forgotRequest("missing@auth-recovery-test.example.com");
  const resetToken = tokenFromEmail(emailMessages.at(-1));
  assert.equal(existing.status, 202);
  assert.equal(unknown.status, 202);
  assert.deepEqual(existing.body, unknown.body);
  assert.equal(JSON.stringify(existing.body).includes(resetToken), false);
  const user = await User.findOne({ email: registration.body.user.email })
    .select("+passwordResetTokenHash");
  assert.notEqual(user.passwordResetTokenHash, resetToken);
});

test("password reset rejects invalid, expired, reused, weak, and reused-password cases", async () => {
  const registration = await registerAccount();
  await forgotRequest(registration.body.user.email);
  let resetToken = tokenFromEmail(emailMessages.at(-1));
  const userId = registration.body.user.id;

  const weak = await resetRequest(resetToken, "weak");
  assert.equal(weak.status, 400);
  assert.equal((await resetRequest("b".repeat(64), changedPassword)).status, 400);

  await User.updateOne(
    { _id: userId },
    { $set: { passwordResetExpiresAt: new Date(Date.now() - 1000) } }
  );
  assert.equal((await resetRequest(resetToken, changedPassword)).status, 400);

  await forgotRequest(registration.body.user.email);
  resetToken = tokenFromEmail(emailMessages.at(-1));
  const reusedPassword = await resetRequest(resetToken, password);
  assert.equal(reusedPassword.status, 400);

  const reset = await resetRequest(resetToken, changedPassword);
  assert.equal(reset.status, 200);
  assert.equal(JSON.stringify(reset.body).includes(resetToken), false);
  assert.equal((await resetRequest(resetToken, changedPassword)).status, 400);

  const oldLogin = await request("/api/auth/login", {
    method: "POST",
    body: { email: registration.body.user.email, password },
  });
  const newLogin = await request("/api/auth/login", {
    method: "POST",
    body: { email: registration.body.user.email, password: changedPassword },
  });
  assert.equal(oldLogin.status, 401);
  assert.equal(newLogin.status, 200);
  assert.equal(
    (await request("/api/auth/me", { token: registration.body.token })).status,
    401
  );
});

test("authenticated password change verifies current password and invalidates prior JWTs", async () => {
  const user = await User.create({
    firstName: "Change",
    lastName: "Password",
    email: "password-change@auth-recovery-test.example.com",
    password,
    role: "customer",
    status: "active",
  });
  const oldToken = tokenFor(user);

  const wrongCurrent = await request("/api/auth/password", {
    method: "PATCH",
    token: oldToken,
    body: {
      currentPassword: "IncorrectCurrentPassword!",
      newPassword: changedPassword,
      confirmPassword: changedPassword,
    },
  });
  const weakNew = await request("/api/auth/password", {
    method: "PATCH",
    token: oldToken,
    body: {
      currentPassword: password,
      newPassword: "weak",
      confirmPassword: "weak",
    },
  });
  const changed = await request("/api/auth/password", {
    method: "PATCH",
    token: oldToken,
    body: {
      currentPassword: password,
      newPassword: changedPassword,
      confirmPassword: changedPassword,
    },
  });
  assert.equal(wrongCurrent.status, 401);
  assert.equal(weakNew.status, 400);
  assert.equal(changed.status, 200);
  assert.equal(
    (await request("/api/auth/me", { token: oldToken })).status,
    401
  );
  assert.equal(
    await AdminAuditLog.countDocuments({
      targetUser: user._id,
      actorUser: user._id,
      action: "auth.password_changed",
    }),
    1
  );
});

test("password reset does not reactivate suspended accounts", async () => {
  const user = await User.create({
    firstName: "Suspended",
    lastName: "Recovery",
    email: "suspended-recovery@auth-recovery-test.example.com",
    password,
    role: "customer",
    status: "active",
  });
  const resetToken = issuePasswordResetToken(user);
  await user.save();
  await User.updateOne({ _id: user._id }, { $set: { status: "suspended" } });

  const protectedChange = await request("/api/auth/password", {
    method: "PATCH",
    token: tokenFor(user),
    body: {
      currentPassword: password,
      newPassword: changedPassword,
      confirmPassword: changedPassword,
    },
  });
  const reset = await resetRequest(resetToken, changedPassword);
  const current = await User.findById(user._id);
  const login = await request("/api/auth/login", {
    method: "POST",
    body: { email: user.email, password: changedPassword },
  });
  assert.equal(protectedChange.status, 403);
  assert.equal(reset.status, 200);
  assert.equal(current.status, "suspended");
  assert.equal(login.status, 403);
});

test("email delivery failures do not leak credentials or verification tokens", async () => {
  const restore = setEmailTransportForTesting({
    sendMail: async () => {
      const error = new Error("SMTP password and verification token must stay private.");
      error.code = "EAUTH";
      throw error;
    },
  });
  const logged = [];
  const originalConsoleError = console.error;
  console.error = (...args) => logged.push(args);
  try {
    const response = await registerAccount();
    assert.equal(response.body.verificationEmailSent, false);
    assert.equal(JSON.stringify(response.body).includes("SMTP password"), false);
    assert.equal(
      logged.some((args) => JSON.stringify(args).includes("SMTP password")),
      false
    );
  } finally {
    console.error = originalConsoleError;
    restore();
  }
});

test("recovery endpoints rate-limit repeated requests", async () => {
  const responses = [];
  for (let index = 0; index < 8; index += 1) {
    responses.push(
      await forgotRequest(
        `rate-limit-${index}@auth-recovery-test.example.com`
      )
    );
  }
  assert.ok(responses.some((response) => response.status === 429));
  assert.ok(
    responses.every((response) => [202, 429].includes(response.status))
  );
});

test("login attempts are rate-limited without storing raw identifiers", async () => {
  const email = `login-limit-${Date.now()}@auth-recovery-test.example.com`;
  let lastResponse;
  for (let index = 0; index < 11; index += 1) {
    lastResponse = await request("/api/auth/login", {
      method: "POST",
      body: { email, password: "WrongPassword123!" },
    });
  }
  assert.equal(lastResponse.status, 429);
  assert.equal(
    await RateLimitEntry.countDocuments({
      key: { $regex: email, $options: "i" },
    }),
    0
  );
});
