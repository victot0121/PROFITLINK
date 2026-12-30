import { amountToKobo } from "../utils/financial-amount.js";

const normalizedCurrency = (currency) =>
  String(currency || "").trim().toUpperCase();

export const validatePurchaseTransaction = (purchase, transaction) => {
  if (!purchase || !transaction) {
    return "Purchase or payment transaction is missing.";
  }

  const purchaseCurrency = normalizedCurrency(purchase.currency);
  if (
    purchaseCurrency !== "NGN" ||
    normalizedCurrency(transaction.currency) !== purchaseCurrency
  ) {
    return "Payment and purchase currencies do not match.";
  }

  let expectedAmount;
  try {
    expectedAmount = amountToKobo(purchase.amount);
  } catch {
    return "Purchase amount cannot be represented as integer kobo.";
  }

  if (
    expectedAmount <= 0 ||
    !Number.isSafeInteger(transaction.amount) ||
    transaction.amount !== expectedAmount
  ) {
    return "Payment and purchase amounts do not match.";
  }

  return null;
};

export const validatePaystackVerification = (
  data,
  purchase,
  transaction
) => {
  const recordMismatch = validatePurchaseTransaction(purchase, transaction);
  if (recordMismatch) return recordMismatch;
  if (!data || data.status !== "success") {
    return "Payment was not successful.";
  }
  if (data.reference !== transaction.providerReference) {
    return "Payment reference mismatch.";
  }

  const verifiedAmount = Number(data.amount);
  if (
    !Number.isSafeInteger(verifiedAmount) ||
    verifiedAmount !== transaction.amount
  ) {
    return "Payment amount mismatch.";
  }

  const verifiedCurrency = normalizedCurrency(data.currency);
  if (
    verifiedCurrency !== normalizedCurrency(transaction.currency) ||
    verifiedCurrency !== normalizedCurrency(purchase.currency)
  ) {
    return "Payment currency mismatch.";
  }

  return null;
};
