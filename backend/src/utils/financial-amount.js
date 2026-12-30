export const amountToKobo = (amount) => {
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0) {
    throw new Error("Amount must be a finite non-negative number.");
  }

  const match = /^(\d+)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(
    amount.toString()
  );
  if (!match) {
    throw new Error("Amount cannot be represented as integer kobo.");
  }

  const fraction = match[2] || "";
  const digits = BigInt(`${match[1]}${fraction}`);
  const scale = Number(match[3] || 0) - fraction.length + 2;
  if (!Number.isSafeInteger(scale) || Math.abs(scale) > 100) {
    throw new Error("Amount cannot be represented as integer kobo.");
  }

  let kobo;
  if (scale >= 0) {
    kobo = digits * 10n ** BigInt(scale);
  } else {
    const divisor = 10n ** BigInt(-scale);
    if (digits % divisor !== 0n) {
      throw new Error("Amount cannot be represented as integer kobo.");
    }
    kobo = digits / divisor;
  }

  if (kobo > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error("Amount exceeds the safe integer kobo range.");
  }
  return Number(kobo);
};

export const isRepresentableKoboAmount = (amount) => {
  try {
    amountToKobo(amount);
    return true;
  } catch {
    return false;
  }
};

export const decimalIntegerToBigInt = (value, label) => {
  const text = value == null ? "0" : value.toString();
  const match = /^(\d+)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(text);
  if (!match) {
    throw new Error(`Invalid aggregated ${label} amount.`);
  }

  const fraction = match[2] || "";
  const digits = BigInt(`${match[1]}${fraction}`);
  const scale = Number(match[3] || 0) - fraction.length;
  if (!Number.isSafeInteger(scale) || Math.abs(scale) > 100) {
    throw new Error(`Invalid aggregated ${label} amount.`);
  }
  if (scale >= 0) return digits * 10n ** BigInt(scale);

  const divisor = 10n ** BigInt(-scale);
  if (digits % divisor !== 0n) {
    throw new Error(`Aggregated ${label} amount is not an integer.`);
  }
  return digits / divisor;
};
