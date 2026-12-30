import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { testDatabaseUri } from "./helpers/test-database.js";
import jwt from "jsonwebtoken";

import app from "../src/app.js";
import Affiliate from "../src/models/affiliate.model.js";
import BankBeneficiary from "../src/models/bankBeneficiary.model.js";
import CommissionLedger from "../src/models/commissionLedger.model.js";
import User from "../src/models/user.model.js";
import Withdrawal from "../src/models/withdrawal.model.js";
import WithdrawalAccount from "../src/models/withdrawalAccount.model.js";
import AdminAuditLog from "../src/models/adminAuditLog.model.js";
import { decryptBeneficiaryAccountNumber } from "../src/services/withdrawal.service.js";

assert(process.env.JWT_SECRET, "JWT_SECRET is required");
const testUri = testDatabaseUri("profitlink_withdrawal_test");
const password = "WithdrawalTest123!";
const priorWithdrawalsEnabled = process.env.WITHDRAWALS_ENABLED;
const priorEncryptionKey = process.env.BANK_DETAILS_ENCRYPTION_KEY;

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

const payoutConfirmation = (payoutReference, amountKobo) => ({
  payoutReference,
  amountKobo,
  currency: "NGN",
  paymentDate: new Date(Date.now() - 1000).toISOString(),
  evidenceReference: `DOC-${payoutReference}`,
  reason: "Confirmed against the bank record.",
});

const clearFinancials = async () => {
  await Withdrawal.deleteMany({});
  await CommissionLedger.deleteMany({});
  await AdminAuditLog.deleteMany({ targetResourceType: "withdrawal" });
};

const addCommission = async ({
  user = fixtures.affiliateUser,
  affiliate = fixtures.affiliate,
  amountKobo,
  status = "available",
}) =>
  CommissionLedger.create({
    ledgerReference: `WDR-TEST-${new mongoose.Types.ObjectId()}`,
    attributedSale: new mongoose.Types.ObjectId(),
    purchase: new mongoose.Types.ObjectId(),
    transaction: new mongoose.Types.ObjectId(),
    beneficiaryUser: user._id,
    beneficiaryAffiliate: affiliate._id,
    beneficiaryRole: affiliate.role,
    commissionRule: new mongoose.Types.ObjectId(),
    ruleVersion: 1,
    saleAmount: amountKobo,
    commissionPercentage: 10,
    commissionAmount: amountKobo,
    currency: "NGN",
    status,
  });

const createBeneficiary = async () => {
  const response = await request("/api/withdrawals/beneficiary", {
    method: "PUT",
    token: tokenFor(fixtures.affiliateUser),
    body: {
      bankName: "Test Bank",
      bankCode: "001",
      accountName: "Withdrawal Test",
      accountNumber: "0123456789",
    },
  });
  assert.equal(response.status, 200);
  fixtures.beneficiaryId = response.body.data.beneficiary.id;
  return response;
};

const makeWithdrawal = (amountKobo, idempotencyKey = `request-${Date.now()}-${Math.random()}`) =>
  request("/api/withdrawals", {
    method: "POST",
    token: tokenFor(fixtures.affiliateUser),
    body: {
      amountKobo,
      idempotencyKey,
      bankBeneficiaryId: fixtures.beneficiaryId,
    },
  });

before(async () => {
  process.env.WITHDRAWALS_ENABLED = "true";
  process.env.BANK_DETAILS_ENCRYPTION_KEY = "12".repeat(32);
  await mongoose.connect(testUri);
  await clearFinancials();
  await BankBeneficiary.deleteMany({});
  await WithdrawalAccount.deleteMany({});
  await Affiliate.deleteMany({});
  await User.deleteMany({
    email: { $regex: /^withdrawal-(admin|affiliate|other|pending)(@|-)/ },
  });

  const admin = await User.create({
    firstName: "Withdrawal",
    lastName: "Admin",
    email: "withdrawal-admin@example.com",
    password,
    role: "admin",
    status: "active",
  });
  const affiliateUser = await User.create({
    firstName: "Withdrawal",
    lastName: "Affiliate",
    email: "withdrawal-affiliate@example.com",
    password,
    role: "main_affiliate",
    status: "active",
  });
  const otherUser = await User.create({
    firstName: "Other",
    lastName: "Affiliate",
    email: "withdrawal-other@example.com",
    password,
    role: "sub_affiliate",
    status: "active",
  });
  const pendingUser = await User.create({
    firstName: "Pending",
    lastName: "Affiliate",
    email: "withdrawal-pending@example.com",
    password,
    role: "third_party_affiliate",
    status: "active",
  });
  const affiliate = await Affiliate.create({
    user: affiliateUser._id,
    role: "main_affiliate",
    referralCode: "WITHDRAW-MAIN",
    status: "approved",
  });
  const otherAffiliate = await Affiliate.create({
    user: otherUser._id,
    role: "sub_affiliate",
    referralCode: "WITHDRAW-SUB",
    status: "approved",
  });
  const pendingAffiliate = await Affiliate.create({
    user: pendingUser._id,
    role: "third_party_affiliate",
    referralCode: "WITHDRAW-THIRD",
    status: "pending",
  });
  fixtures = {
    admin,
    affiliateUser,
    otherUser,
    pendingUser,
    affiliate,
    otherAffiliate,
    pendingAffiliate,
  };

  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  await createBeneficiary();
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await clearFinancials();
  await BankBeneficiary.deleteMany({});
  await WithdrawalAccount.deleteMany({});
  await Affiliate.deleteMany({});
  await User.deleteMany({
    email: { $regex: /^withdrawal-(admin|affiliate|other|pending)(@|-)/ },
  });
  await mongoose.disconnect();
  if (priorWithdrawalsEnabled === undefined) {
    delete process.env.WITHDRAWALS_ENABLED;
  } else {
    process.env.WITHDRAWALS_ENABLED = priorWithdrawalsEnabled;
  }
  if (priorEncryptionKey === undefined) {
    delete process.env.BANK_DETAILS_ENCRYPTION_KEY;
  } else {
    process.env.BANK_DETAILS_ENCRYPTION_KEY = priorEncryptionKey;
  }
});

test("beneficiary is encrypted at rest and returned with a masked account", async () => {
  const response = await request("/api/withdrawals/beneficiary", {
    token: tokenFor(fixtures.affiliateUser),
  });
  assert.equal(response.status, 200);
  assert.equal(
    response.body.data.beneficiary.maskedAccountNumber,
    "******6789"
  );
  assert.equal(JSON.stringify(response.body).includes("0123456789"), false);

  const saved = await BankBeneficiary.findOne({
    user: fixtures.affiliateUser._id,
  }).select(
    "+accountNumberEncrypted +encryptionIV +encryptionAuthTag +encryptionVersion"
  );
  assert.notEqual(saved.accountNumberEncrypted, "0123456789");
  assert.equal(saved.accountNumberEncrypted.includes("0123456789"), false);
  assert.equal(decryptBeneficiaryAccountNumber(saved), "0123456789");
});

test("withdrawal endpoints enforce authentication and approved affiliate eligibility", async () => {
  const unauthenticated = await request("/api/withdrawals/balance");
  assert.equal(unauthenticated.status, 401);

  const customer = await request("/api/withdrawals/balance", {
    token: tokenFor(fixtures.admin),
  });
  assert.equal(customer.status, 403);

  const pending = await request("/api/withdrawals/balance", {
    token: tokenFor(fixtures.pendingUser),
  });
  assert.equal(pending.status, 403);
});

test("balances use integer kobo and exclude reversed and failed commissions", async () => {
  await clearFinancials();
  await addCommission({ amountKobo: 10001, status: "available" });
  await addCommission({ amountKobo: 3000, status: "reversed" });
  await addCommission({ amountKobo: 2000, status: "failed" });
  await addCommission({ amountKobo: 900, status: "pending" });

  const response = await request("/api/withdrawals/balance", {
    token: tokenFor(fixtures.affiliateUser),
  });
  assert.equal(response.status, 200);
  assert.equal(response.body.data.balance.commissionBalanceKobo, "10901");
  assert.equal(response.body.data.balance.availableBalanceKobo, "10001");
  assert.equal(response.body.data.balance.reservedBalanceKobo, "0");
  assert.equal(response.body.data.balance.totalWithdrawnKobo, "0");
});

test("insufficient requests fail and successful requests reserve funds idempotently", async () => {
  await clearFinancials();
  await addCommission({ amountKobo: 1000 });

  const insufficient = await makeWithdrawal(1001, "withdraw-insufficient");
  assert.equal(insufficient.status, 409);

  const first = await makeWithdrawal(700, "withdraw-once-0001");
  assert.equal(first.status, 201);
  assert.equal(first.body.data.withdrawal.amountKobo, 700);

  const duplicate = await makeWithdrawal(700, "withdraw-once-0001");
  assert.equal(duplicate.status, 200);
  assert.equal(duplicate.body.data.withdrawal.id, first.body.data.withdrawal.id);

  const changedDuplicate = await makeWithdrawal(600, "withdraw-once-0001");
  assert.equal(changedDuplicate.status, 409);

  const balance = await request("/api/withdrawals/balance", {
    token: tokenFor(fixtures.affiliateUser),
  });
  assert.equal(balance.body.data.balance.availableBalanceKobo, "300");
  assert.equal(balance.body.data.balance.reservedBalanceKobo, "700");
  assert.equal(await Withdrawal.countDocuments({ user: fixtures.affiliateUser._id }), 1);
});

test("concurrent requests cannot reserve the same commission twice", async () => {
  await clearFinancials();
  await addCommission({ amountKobo: 1000 });

  const responses = await Promise.all([
    makeWithdrawal(700, "concurrent-withdraw-1"),
    makeWithdrawal(600, "concurrent-withdraw-2"),
  ]);
  assert.deepEqual(
    responses.map((response) => response.status).sort(),
    [201, 409]
  );
  const acceptedAmount =
    responses.find((response) => response.status === 201).body.data.withdrawal.amountKobo;
  const balance = await request("/api/withdrawals/balance", {
    token: tokenFor(fixtures.affiliateUser),
  });
  assert.equal(
    balance.body.data.balance.availableBalanceKobo,
    String(1000 - acceptedAmount)
  );
  assert.equal(
    balance.body.data.balance.reservedBalanceKobo,
    String(acceptedAmount)
  );
});

test("admin rejection and affiliate cancellation release reservations", async () => {
  await clearFinancials();
  await addCommission({ amountKobo: 1000 });
  const rejectedRequest = await makeWithdrawal(200, "withdraw-reject-0001");
  const rejected = await request(
    `/api/admin/withdrawals/${rejectedRequest.body.data.withdrawal.id}/reject`,
    {
      method: "PATCH",
      token: tokenFor(fixtures.admin),
      body: { reason: "Beneficiary details need review." },
    }
  );
  assert.equal(rejected.status, 200);
  assert.equal(rejected.body.data.withdrawal.status, "rejected");

  const cancelledRequest = await makeWithdrawal(300, "withdraw-cancel-001");
  const cancelled = await request(
    `/api/withdrawals/${cancelledRequest.body.data.withdrawal.id}/cancel`,
    {
      method: "PATCH",
      token: tokenFor(fixtures.affiliateUser),
    }
  );
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.data.withdrawal.status, "cancelled");

  const balance = await request("/api/withdrawals/balance", {
    token: tokenFor(fixtures.affiliateUser),
  });
  assert.equal(balance.body.data.balance.availableBalanceKobo, "1000");
  assert.equal(balance.body.data.balance.reservedBalanceKobo, "0");
});

test("payout transitions are admin-only and paid withdrawals cannot be paid twice", async () => {
  await clearFinancials();
  await addCommission({ amountKobo: 1000 });
  const created = await makeWithdrawal(400, "withdraw-paid-0001");
  const id = created.body.data.withdrawal.id;

  const denied = await request(`/api/admin/withdrawals/${id}/approve`, {
    method: "PATCH",
    token: tokenFor(fixtures.affiliateUser),
    body: {},
  });
  assert.equal(denied.status, 403);

  const approved = await request(`/api/admin/withdrawals/${id}/approve`, {
    method: "PATCH",
    token: tokenFor(fixtures.admin),
    body: { reviewNotes: "Reviewed." },
  });
  assert.equal(approved.status, 200);
  const processing = await request(`/api/admin/withdrawals/${id}/processing`, {
    method: "PATCH",
    token: tokenFor(fixtures.admin),
    body: {},
  });
  assert.equal(processing.status, 200);
  const missingEvidence = await request(`/api/admin/withdrawals/${id}/paid`, {
    method: "PATCH",
    token: tokenFor(fixtures.admin),
    body: {
      payoutReference: "MANUAL-PAYOUT-MISSING-EVIDENCE",
      amountKobo: 400,
      currency: "NGN",
      paymentDate: new Date(Date.now() - 1000).toISOString(),
      reason: "Confirmed from the external record.",
    },
  });
  assert.equal(missingEvidence.status, 400);
  const paid = await request(`/api/admin/withdrawals/${id}/paid`, {
    method: "PATCH",
    token: tokenFor(fixtures.admin),
    body: payoutConfirmation("MANUAL-PAYOUT-001", 400),
  });
  assert.equal(paid.status, 200);
  const audit = await AdminAuditLog.findOne({
    action: "withdrawal.status_changed",
    targetResourceId: id,
    "newValue.status": "paid",
  });
  assert.equal(audit.newValue.evidenceReference, "DOC-MANUAL-PAYOUT-001");

  const duplicate = await request(`/api/admin/withdrawals/${id}/paid`, {
    method: "PATCH",
    token: tokenFor(fixtures.admin),
    body: payoutConfirmation("MANUAL-PAYOUT-001", 400),
  });
  assert.equal(duplicate.status, 409);

  const balance = await request("/api/withdrawals/balance", {
    token: tokenFor(fixtures.affiliateUser),
  });
  assert.equal(balance.body.data.balance.availableBalanceKobo, "600");
  assert.equal(balance.body.data.balance.reservedBalanceKobo, "0");
  assert.equal(balance.body.data.balance.totalWithdrawnKobo, "400");

  const history = await request("/api/admin/withdrawals/payouts", {
    token: tokenFor(fixtures.admin),
  });
  assert.equal(history.status, 200);
  assert.equal(history.body.data.payouts.length, 1);

  const second = await makeWithdrawal(100, "withdraw-paid-0002");
  const secondId = second.body.data.withdrawal.id;
  await request(`/api/admin/withdrawals/${secondId}/approve`, {
    method: "PATCH",
    token: tokenFor(fixtures.admin),
    body: {},
  });
  await request(`/api/admin/withdrawals/${secondId}/processing`, {
    method: "PATCH",
    token: tokenFor(fixtures.admin),
    body: {},
  });
  const repeatedReference = await request(
    `/api/admin/withdrawals/${secondId}/paid`,
    {
      method: "PATCH",
      token: tokenFor(fixtures.admin),
      body: payoutConfirmation("MANUAL-PAYOUT-001", 100),
    }
  );
  assert.equal(repeatedReference.status, 409);
});

test("failed payouts release reservations and reversed commissions cannot be paid", async () => {
  await clearFinancials();
  const commission = await addCommission({ amountKobo: 500 });
  const failedRequest = await makeWithdrawal(200, "withdraw-failed-001");
  const failedId = failedRequest.body.data.withdrawal.id;
  await request(`/api/admin/withdrawals/${failedId}/approve`, {
    method: "PATCH",
    token: tokenFor(fixtures.admin),
    body: {},
  });
  await request(`/api/admin/withdrawals/${failedId}/processing`, {
    method: "PATCH",
    token: tokenFor(fixtures.admin),
    body: {},
  });
  const failed = await request(`/api/admin/withdrawals/${failedId}/failed`, {
    method: "PATCH",
    token: tokenFor(fixtures.admin),
    body: { reason: "Payout was not completed." },
  });
  assert.equal(failed.status, 200);
  const restored = await request("/api/withdrawals/balance", {
    token: tokenFor(fixtures.affiliateUser),
  });
  assert.equal(restored.body.data.balance.availableBalanceKobo, "500");
  assert.equal(restored.body.data.balance.reservedBalanceKobo, "0");

  const reversedRequest = await makeWithdrawal(300, "withdraw-reversed-001");
  await CommissionLedger.updateOne(
    { _id: commission._id },
    { $set: { status: "reversed", reversalReference: "TEST-REVERSAL" } }
  );
  const blocked = await request(
    `/api/admin/withdrawals/${reversedRequest.body.data.withdrawal.id}/approve`,
    {
      method: "PATCH",
      token: tokenFor(fixtures.admin),
      body: {},
    }
  );
  assert.equal(blocked.status, 409);
});

test("withdrawals are private and cannot be read across affiliate accounts", async () => {
  await clearFinancials();
  await addCommission({ amountKobo: 500 });
  const created = await makeWithdrawal(100, "withdraw-private-0001");

  const other = await request(
    `/api/withdrawals/${created.body.data.withdrawal.id}`,
    { token: tokenFor(fixtures.otherUser) }
  );
  assert.equal(other.status, 404);

  const adminList = await request("/api/admin/withdrawals", {
    token: tokenFor(fixtures.otherUser),
  });
  assert.equal(adminList.status, 403);

  const own = await request("/api/withdrawals", {
    token: tokenFor(fixtures.affiliateUser),
  });
  assert.equal(own.status, 200);
  assert.equal(own.body.data.withdrawals.length, 1);
});

test("withdrawal requests remain disabled unless explicitly configured", async () => {
  process.env.WITHDRAWALS_ENABLED = "false";
  const disabled = await makeWithdrawal(1, "withdraw-disabled-001");
  assert.equal(disabled.status, 503);
  process.env.WITHDRAWALS_ENABLED = "true";
});

test("missing bank encryption configuration fails without storing account details", async () => {
  delete process.env.BANK_DETAILS_ENCRYPTION_KEY;
  const response = await request("/api/withdrawals/beneficiary", {
    method: "PUT",
    token: tokenFor(fixtures.affiliateUser),
    body: {
      bankName: "Test Bank",
      bankCode: "001",
      accountName: "Withdrawal Test",
      accountNumber: "9876543210",
    },
  });
  assert.equal(response.status, 503);
  assert.equal(
    await BankBeneficiary.countDocuments({ user: fixtures.affiliateUser._id }),
    1
  );
  process.env.BANK_DETAILS_ENCRYPTION_KEY = "12".repeat(32);
});
