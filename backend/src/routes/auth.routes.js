
import express from "express";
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

const router = express.Router();
const resendVerificationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many recovery requests. Please try again later.",
  },
});
const forgotPasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many recovery requests. Please try again later.",
  },
});
const emailVerificationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many token submissions. Please try again later.",
  },
});
const passwordResetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many token submissions. Please try again later.",
  },
});
const passwordChangeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many password change attempts. Please try again later.",
  },
});
const refreshLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many refresh requests. Please try again later.",
  },
});

// User registration
router.post("/register", register);

// User login
router.post("/login", login);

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
