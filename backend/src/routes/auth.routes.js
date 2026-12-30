
import express from "express";
import crypto from "node:crypto";
import { rateLimit } from "express-rate-limit";
import {
  changePassword,
  forgotPassword,
  getMe,
  login,
  register,
  resendVerificationEmail,
  resetPassword,
  verifyEmail,
} from "../controllers/auth.controller.js";
import { protect } from "../middlewares/auth.middleware.js";
import {
  getMySessions,
  logoutAllSessions,
  logoutCurrentSession,
  refreshSession,
  revokeMySession,
} from "../controllers/session.controller.js";
import { MongoRateLimitStore } from "../services/mongo-rate-limit.store.js";
import { hashedClientAddressKey } from "../services/rate-limit-key.js";

const router = express.Router();
const hashKey = (value) =>
  crypto.createHash("sha256").update(value).digest("hex");
const loginAccountKey = (req) =>
  `account:${hashKey(String(req.body?.email || "").trim().toLowerCase())}`;
const loginAddressKey = (req) =>
  `address:${hashedClientAddressKey(req)}`;
const limiter = ({
  prefix,
  keyGenerator = hashedClientAddressKey,
  validate = {},
  ...options
}) =>
  rateLimit({
    ...options,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    keyGenerator,
    validate: { ...validate, keyGeneratorIpFallback: false },
    store: new MongoRateLimitStore(prefix),
  });
const resendVerificationLimiter = limiter({
  prefix: "auth-resend-verification",
  windowMs: 15 * 60 * 1000,
  limit: 5,
  message: {
    success: false,
    message: "Too many recovery requests. Please try again later.",
  },
});
const forgotPasswordLimiter = limiter({
  prefix: "auth-forgot-password",
  windowMs: 15 * 60 * 1000,
  limit: 5,
  message: {
    success: false,
    message: "Too many recovery requests. Please try again later.",
  },
});
const emailVerificationLimiter = limiter({
  prefix: "auth-email-verification",
  windowMs: 15 * 60 * 1000,
  limit: 10,
  message: {
    success: false,
    message: "Too many token submissions. Please try again later.",
  },
});
const passwordResetLimiter = limiter({
  prefix: "auth-password-reset",
  windowMs: 15 * 60 * 1000,
  limit: 10,
  message: {
    success: false,
    message: "Too many token submissions. Please try again later.",
  },
});
const passwordChangeLimiter = limiter({
  prefix: "auth-password-change",
  windowMs: 15 * 60 * 1000,
  limit: 5,
  message: {
    success: false,
    message: "Too many password change attempts. Please try again later.",
  },
});
const refreshLimiter = limiter({
  prefix: "auth-refresh",
  windowMs: 15 * 60 * 1000,
  limit: 20,
  message: {
    success: false,
    message: "Too many refresh requests. Please try again later.",
  },
});
const loginIpLimiter = limiter({
  prefix: "auth-login-ip",
  windowMs: 15 * 60 * 1000,
  limit: 30,
  keyGenerator: loginAddressKey,
  validate: { keyGeneratorIpFallback: false },
  message: {
    success: false,
    message: "Too many login attempts. Please try again later.",
  },
});
const loginAccountLimiter = limiter({
  prefix: "auth-login-account",
  windowMs: 15 * 60 * 1000,
  limit: 10,
  keyGenerator: loginAccountKey,
  validate: { keyGeneratorIpFallback: false },
  message: {
    success: false,
    message: "Too many login attempts. Please try again later.",
  },
});

// User registration
router.post("/register", register);

// User login
router.post("/login", loginIpLimiter, loginAccountLimiter, login);

router.post("/verify-email", emailVerificationLimiter, verifyEmail);
router.post("/resend-verification", resendVerificationLimiter, resendVerificationEmail);
router.post("/forgot-password", forgotPasswordLimiter, forgotPassword);
router.post("/reset-password", passwordResetLimiter, resetPassword);
router.post("/refresh", refreshLimiter, refreshSession);
router.post("/logout", protect, logoutCurrentSession);
router.post("/logout-all", protect, logoutAllSessions);
router.get("/sessions", protect, getMySessions);
router.delete("/sessions/:sessionId", protect, revokeMySession);
router.patch(
  "/password",
  protect,
  passwordChangeLimiter,
  changePassword
);

// Get current user
router.get("/me", protect, getMe);

export default router;
