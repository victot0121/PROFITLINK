const SUPPORTED_CURRENCY = "NGN";

export const getFinancialCurrency = () => {
  const purchaseCurrency = (
    process.env.PURCHASE_CURRENCY || SUPPORTED_CURRENCY
  ).trim().toUpperCase();
  const paystackCurrency = (
    process.env.PAYSTACK_CURRENCY || SUPPORTED_CURRENCY
  ).trim().toUpperCase();

  if (
    purchaseCurrency !== SUPPORTED_CURRENCY ||
    paystackCurrency !== purchaseCurrency
  ) {
    return null;
  }

  return purchaseCurrency;
};
