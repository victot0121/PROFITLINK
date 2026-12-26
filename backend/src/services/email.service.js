import nodemailer from "nodemailer";

export class EmailDeliveryError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "EmailDeliveryError";
    this.code = code;
  }
}

let testTransport = null;
let cachedTransport = null;
let cachedConfiguration = null;

export const setEmailTransportForTesting = (transport) => {
  const previous = testTransport;
  testTransport = transport;
  return () => {
    testTransport = previous;
  };
};

const smtpTransport = () => {
  if (process.env.EMAIL_PROVIDER?.trim().toLowerCase() !== "smtp") {
    throw new EmailDeliveryError(
      "EMAIL_DELIVERY_NOT_CONFIGURED",
      "Email delivery is not configured."
    );
  }
  const host = process.env.SMTP_HOST?.trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const from = process.env.EMAIL_FROM?.trim();
  const user = process.env.SMTP_USER?.trim();
  const password = process.env.SMTP_PASS;
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535 || !from) {
    throw new EmailDeliveryError(
      "EMAIL_DELIVERY_NOT_CONFIGURED",
      "SMTP email delivery is incompletely configured."
    );
  }
  if (Boolean(user) !== Boolean(password)) {
    throw new EmailDeliveryError(
      "EMAIL_DELIVERY_NOT_CONFIGURED",
      "SMTP authentication configuration is incomplete."
    );
  }

  const configuration = JSON.stringify({
    host,
    port,
    secure: process.env.SMTP_SECURE?.trim().toLowerCase() === "true",
    user,
    password,
  });
  if (!cachedTransport || cachedConfiguration !== configuration) {
    cachedTransport = nodemailer.createTransport({
      host,
      port,
      secure: process.env.SMTP_SECURE?.trim().toLowerCase() === "true",
      ...(user ? { auth: { user, pass: password } } : {}),
    });
    cachedConfiguration = configuration;
  }
  return { transport: cachedTransport, from };
};

const actionLink = (baseUrl, token, name) => {
  if (!baseUrl) {
    throw new EmailDeliveryError(
      "EMAIL_ACTION_URL_NOT_CONFIGURED",
      `${name} email URL is not configured.`
    );
  }
  let url;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new EmailDeliveryError(
      "EMAIL_ACTION_URL_NOT_CONFIGURED",
      `${name} email URL is invalid.`
    );
  }
  if (!["https:", "http:"].includes(url.protocol)) {
    throw new EmailDeliveryError(
      "EMAIL_ACTION_URL_NOT_CONFIGURED",
      `${name} email URL must use HTTP or HTTPS.`
    );
  }
  url.searchParams.set("token", token);
  return url.toString();
};

const escapeHtml = (value) =>
  String(value || "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);

const send = async ({ to, subject, text, html }) => {
  const configuration = testTransport
    ? { transport: testTransport, from: process.env.EMAIL_FROM || "ProfitLink <no-reply@example.test>" }
    : smtpTransport();
  try {
    await configuration.transport.sendMail({
      from: configuration.from,
      to,
      subject,
      text,
      html,
    });
  } catch (error) {
    const code =
      typeof error?.code === "string" && /^[A-Z0-9_-]{1,64}$/i.test(error.code)
        ? error.code
        : "EMAIL_DELIVERY_FAILED";
    throw new EmailDeliveryError(code, "Email delivery failed.");
  }
};

export const sendVerificationEmail = async ({ to, firstName, token }) => {
  const link = actionLink(
    process.env.EMAIL_VERIFICATION_URL,
    token,
    "Email verification"
  );
  const name = escapeHtml(firstName || "there");
  const text = [
    `Hello ${firstName || "there"},`,
    "",
    "Verify your ProfitLink email address using this link:",
    link,
    "",
    "If you did not create this account, you can ignore this email.",
  ].join("\n");
  const html = `<main style="font-family:Arial,sans-serif;max-width:600px;margin:32px auto;color:#17202a"><h1>Verify your email</h1><p>Hello ${name},</p><p>Confirm your email address to complete your ProfitLink account setup.</p><p><a href="${escapeHtml(link)}" style="display:inline-block;padding:12px 20px;background:#176b52;color:#fff;text-decoration:none;border-radius:6px">Verify email address</a></p><p>If you did not create this account, you can ignore this email.</p></main>`;
  await send({
    to,
    subject: "Verify your ProfitLink email address",
    text,
    html,
  });
};

export const sendPasswordResetEmail = async ({ to, firstName, token }) => {
  const link = actionLink(
    process.env.PASSWORD_RESET_URL,
    token,
    "Password reset"
  );
  const name = escapeHtml(firstName || "there");
  const text = [
    `Hello ${firstName || "there"},`,
    "",
    "Use this link to choose a new ProfitLink password:",
    link,
    "",
    "If you did not request this change, ignore this email. Your current password will remain unchanged.",
  ].join("\n");
  const html = `<main style="font-family:Arial,sans-serif;max-width:600px;margin:32px auto;color:#17202a"><h1>Reset your password</h1><p>Hello ${name},</p><p>Use the secure link below to choose a new ProfitLink password.</p><p><a href="${escapeHtml(link)}" style="display:inline-block;padding:12px 20px;background:#176b52;color:#fff;text-decoration:none;border-radius:6px">Reset password</a></p><p>If you did not request this change, ignore this email. Your current password will remain unchanged.</p></main>`;
  await send({
    to,
    subject: "Reset your ProfitLink password",
    text,
    html,
  });
};
