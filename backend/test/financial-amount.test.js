import test from "node:test";
import assert from "node:assert/strict";
import {
  amountToKobo,
  decimalIntegerToBigInt,
} from "../src/utils/financial-amount.js";
import {
  validatePaystackVerification,
  validatePurchaseTransaction,
} from "../src/services/payment-validation.service.js";
import { createProductSchema } from "../src/validators/product.validator.js";
import { getFinancialCurrency } from "../src/config/financial-currency.js";

test("financial aggregation values retain exact integer precision", () => {
  assert.equal(decimalIntegerToBigInt("100.0", "test"), 100n);
  assert.equal(decimalIntegerToBigInt("1.25e3", "test"), 1250n);
  assert.equal(decimalIntegerToBigInt(null, "test"), 0n);
});

test("financial aggregation rejects fractional and negative amounts", () => {
  assert.throws(
    () => decimalIntegerToBigInt("1.25", "test"),
    /not an integer/
  );
  assert.throws(
    () => decimalIntegerToBigInt("-2", "test"),
    /Invalid aggregated/
  );
});

test("decimal purchase values convert exactly to integer kobo", () => {
  assert.equal(amountToKobo(1.15), 115);
  assert.equal(amountToKobo(2499), 249900);
  assert.throws(() => amountToKobo(1.005), /integer kobo/);
  assert.throws(() => amountToKobo(Number.MAX_SAFE_INTEGER), /safe integer/);
});

test("product validation rejects prices with fractional-kobo precision", () => {
  const product = {
    title: "Valid product",
    description: "A sufficiently detailed product description.",
    price: 1.005,
    productType: "ebook",
    category: "Books",
  };
  assert.equal(createProductSchema.safeParse(product).success, false);
  assert.equal(
    createProductSchema.safeParse({ ...product, price: 1.15 }).success,
    true
  );
});

test("purchase and transaction require equal NGN currency and exact kobo amount", () => {
  const purchase = { amount: 1.15, currency: "NGN" };
  const transaction = { amount: 115, currency: "NGN" };
  assert.equal(validatePurchaseTransaction(purchase, transaction), null);
  assert.match(
    validatePurchaseTransaction(purchase, { ...transaction, currency: "USD" }),
    /currencies do not match/
  );
  assert.match(
    validatePurchaseTransaction(
      { ...purchase, amount: 1.005 },
      transaction
    ),
    /integer kobo/
  );
  assert.match(
    validatePurchaseTransaction(purchase, { ...transaction, amount: 116 }),
    /amounts do not match/
  );
});

test("Paystack verification requires exact amount and NGN purchase currency", () => {
  const purchase = { amount: 1.15, currency: "NGN" };
  const transaction = {
    amount: 115,
    currency: "NGN",
    providerReference: "test-reference",
  };
  const data = {
    status: "success",
    amount: 115,
    currency: "NGN",
    reference: "test-reference",
  };
  assert.equal(validatePaystackVerification(data, purchase, transaction), null);
  assert.match(
    validatePaystackVerification(
      { ...data, amount: 115.5 },
      purchase,
      transaction
    ),
    /amount mismatch/
  );
  assert.match(
    validatePaystackVerification(
      { ...data, currency: "USD" },
      purchase,
      transaction
    ),
    /currency mismatch/
  );
});

test("configured purchase and Paystack currencies must both be NGN", () => {
  const previousPurchaseCurrency = process.env.PURCHASE_CURRENCY;
  const previousPaystackCurrency = process.env.PAYSTACK_CURRENCY;
  try {
    process.env.PURCHASE_CURRENCY = "NGN";
    process.env.PAYSTACK_CURRENCY = "ngn";
    assert.equal(getFinancialCurrency(), "NGN");
    process.env.PURCHASE_CURRENCY = "USD";
    assert.equal(getFinancialCurrency(), null);
  } finally {
    if (previousPurchaseCurrency === undefined) {
      delete process.env.PURCHASE_CURRENCY;
    } else {
      process.env.PURCHASE_CURRENCY = previousPurchaseCurrency;
    }
    if (previousPaystackCurrency === undefined) {
      delete process.env.PAYSTACK_CURRENCY;
    } else {
      process.env.PAYSTACK_CURRENCY = previousPaystackCurrency;
    }
  }
});
