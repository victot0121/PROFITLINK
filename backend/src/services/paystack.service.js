import crypto from "node:crypto";

const PAYSTACK_API = "https://api.paystack.co";

const getPaystackBaseUrl = () => {
  const configured = process.env.PAYSTACK_API_BASE_URL || PAYSTACK_API;
  let url;
  try {
    url = new URL(configured);
  } catch {
    throw new Error("Invalid Paystack API base URL.");
  }

  const testLoopback =
    process.env.NODE_ENV === "test" &&
    ["127.0.0.1", "localhost", "::1"].includes(url.hostname) &&
    url.protocol === "http:";
  const productionPaystack =
    url.protocol === "https:" &&
    url.hostname === "api.paystack.co" &&
    !url.port &&
    !url.username &&
    !url.password &&
    (url.pathname === "/" || url.pathname === "") &&
    !url.search &&
    !url.hash;
  if (!testLoopback && !productionPaystack) {
    throw new Error("Paystack API base URL is not permitted.");
  }
  return url.origin;
};

export const validatePaystackApiConfiguration = () => {
  getPaystackBaseUrl();
};

const getSecret = () => {
  const secret = process.env.PAYSTACK_SECRET_KEY?.trim();
  if (!secret) throw new Error("Paystack is not configured.");
  return secret;
};

const gatewayFetch = async (url, options = {}) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    return await fetch(url, {
      ...options,
      redirect: "error",
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${getSecret()}`,
        "Content-Type": "application/json",
        ...(options.headers || {}),
      },
    });
  } finally {
    clearTimeout(timeout);
  }
};

export const initializePaystackTransaction = async ({
  email,
  amount,
  currency,
  reference,
  callbackUrl,
}) => {
  const baseUrl = getPaystackBaseUrl();
  const payload = {
    email,
    amount,
    currency,
    reference,
  };
  if (callbackUrl) {
    payload.callback_url = callbackUrl;
  }

  const response = await gatewayFetch(`${baseUrl}/transaction/initialize`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
  const body = await response.json().catch(() => null);

  if (!response.ok || !body?.status) {
    throw new Error("Paystack initialization failed.");
  }

  return {
    authorizationUrl: body.data.authorization_url,
    accessCode: body.data.access_code,
  };
};

export const verifyPaystackTransaction = async (reference) => {
  const baseUrl = getPaystackBaseUrl();
  const response = await gatewayFetch(
    `${baseUrl}/transaction/verify/${encodeURIComponent(reference)}`
  );
  const body = await response.json().catch(() => null);

  if (!response.ok || !body?.status) {
    throw new Error("Paystack verification failed.");
  }

  return body.data;
};

export const verifyPaystackWebhookSignature = ({
  rawBody,
  signatureHeader,
  legacySignatureHeader,
}) => {
  if (!Buffer.isBuffer(rawBody)) {
    rawBody = Buffer.from(rawBody || "");
  }

  const webhookSecret = process.env.PAYSTACK_WEBHOOK_SECRET?.trim();
  const secretKey = process.env.PAYSTACK_SECRET_KEY?.trim();

  if (webhookSecret && signatureHeader) {
    const header = String(signatureHeader).trim();
    let timestamp;
    const digests = [];

    const timestampMatch = header.match(/(?:^|,)t=(\d+)(?:,|$)/);
    if (timestampMatch) {
      timestamp = timestampMatch[1];
    }

    const digestMatches = header.matchAll(/(?:^|,)v1=([a-fA-F0-9]{128})(?=,|$)/g);
    for (const match of digestMatches) {
      digests.push(match[1]);
    }

    if (timestamp === undefined || digests.length === 0) {
      return false;
    }

    if (timestamp !== undefined) {
      const timestampMs = Number(timestamp) * 1000;
      if (
        !Number.isFinite(timestampMs) ||
        Math.abs(Date.now() - timestampMs) > 5 * 60 * 1000
      ) {
        return false;
      }
    }

    const signedBody = timestamp
      ? Buffer.concat([
          Buffer.from(`${timestamp}.`, "ascii"),
          rawBody,
        ])
      : rawBody;
    const expected = crypto
      .createHmac("sha512", webhookSecret)
      .update(signedBody)
      .digest("hex");
    const actual = Buffer.from(expected, "hex");

    return digests.some((digest) => {
      const supplied = Buffer.from(digest, "hex");
      return (
        supplied.length === actual.length &&
        crypto.timingSafeEqual(supplied, actual)
      );
    });
  }

  if (!secretKey || !legacySignatureHeader) return false;
  const digestHeader = String(legacySignatureHeader).trim();
  if (!/^[a-fA-F0-9]{128}$/.test(digestHeader)) return false;

  const expected = crypto
    .createHmac("sha512", secretKey)
    .update(rawBody)
    .digest("hex");
  const supplied = Buffer.from(String(digestHeader).trim(), "hex");
  const actual = Buffer.from(expected, "hex");

  return (
    supplied.length === actual.length &&
    crypto.timingSafeEqual(supplied, actual)
  );
};

export const createPaymentReference = () =>
  `PFL-${crypto.randomUUID().replace(/-/g, "").toUpperCase()}`;
