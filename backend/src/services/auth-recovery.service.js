import crypto from "node:crypto";
import mongoose from "mongoose";
import User from "../models/user.model.js";
import { withSecurityAuditTransaction } from "./admin-audit.service.js";
import { revokeUserSessionsInTransaction } from "./session.service.js";

export class AuthRecoveryError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.name = "AuthRecoveryError";
    this.statusCode = statusCode;
  }
}

const createRawToken = () => crypto.randomBytes(32).toString("hex");

export const hashAuthToken = (token) =>
  crypto.createHash("sha256").update(token, "utf8").digest("hex");

const tokenLifetime = (environmentKey, defaultMinutes, maximumMinutes) => {
  const configured = process.env[environmentKey];
  const minutes = configured ? Number(configured) : defaultMinutes;
  if (
    !Number.isSafeInteger(minutes) ||
    minutes < 5 ||
    minutes > maximumMinutes
  ) {
    throw new AuthRecoveryError(
      503,
      `${environmentKey} must be an integer between 5 and ${maximumMinutes}.`
    );
  }
  return minutes * 60 * 1000;
};

export const issueEmailVerificationToken = (user, now = new Date()) => {
  const token = createRawToken();
  user.emailVerificationTokenHash = hashAuthToken(token);
  user.emailVerificationExpiresAt = new Date(
    now.getTime() +
      tokenLifetime("EMAIL_VERIFICATION_TOKEN_TTL_MINUTES", 1440, 10080)
  );
  user.emailVerificationSentAt = now;
  return token;
};

export const issuePasswordResetToken = (user, now = new Date()) => {
  const token = createRawToken();
  user.passwordResetTokenHash = hashAuthToken(token);
  user.passwordResetExpiresAt = new Date(
    now.getTime() + tokenLifetime("PASSWORD_RESET_TOKEN_TTL_MINUTES", 60, 1440)
  );
  user.passwordResetSentAt = now;
  return token;
};

export const verifyEmailToken = async (token) => {
  const tokenHash = hashAuthToken(token);
  return withSecurityAuditTransaction({
    action: "auth.email_verified",
    mutate: async (session) => {
      const user = await User.findOne({
        emailVerificationTokenHash: tokenHash,
        emailVerificationExpiresAt: { $gt: new Date() },
        emailVerified: false,
      })
        .select("+emailVerificationTokenHash +emailVerificationExpiresAt +authTokenVersion")
        .session(session);
      if (!user) {
        throw new AuthRecoveryError(
          400,
          "Verification token is invalid, expired, or already used."
        );
      }
      const previousValue = { emailVerified: user.emailVerified };
      user.emailVerified = true;
      user.emailVerifiedAt = new Date();
      user.emailVerificationTokenHash = null;
      user.emailVerificationExpiresAt = null;
      await user.save({ session });
      return {
        actorUser: user._id,
        targetUser: user._id,
        previousValue,
        newValue: { emailVerified: true },
        response: { emailVerified: true },
      };
    },
  });
};

const activeUserById = async (userId, session) => {
  const user = await User.findById(userId)
    .select("+password +authTokenVersion")
    .session(session);
  if (!user) {
    throw new AuthRecoveryError(404, "User account not found.");
  }
  if (user.status !== "active") {
    throw new AuthRecoveryError(403, "Your account is not active.");
  }
  return user;
};

const validatePasswordChange = async (user, currentPassword, newPassword) => {
  if (!(await user.comparePassword(currentPassword))) {
    throw new AuthRecoveryError(401, "Current password is incorrect.");
  }
  if (await user.comparePassword(newPassword)) {
    throw new AuthRecoveryError(
      400,
      "The new password must be different from the current password."
    );
  }
};

export const resetPasswordWithToken = async (token, newPassword) => {
  const tokenHash = hashAuthToken(token);
  return withSecurityAuditTransaction({
    action: "auth.password_reset",
    mutate: async (session) => {
      const user = await User.findOne({
        passwordResetTokenHash: tokenHash,
        passwordResetExpiresAt: { $gt: new Date() },
      })
        .select("+password +passwordResetTokenHash +passwordResetExpiresAt +authTokenVersion")
        .session(session);
      if (!user) {
        throw new AuthRecoveryError(
          400,
          "Password reset token is invalid or expired."
        );
      }
      if (await user.comparePassword(newPassword)) {
        throw new AuthRecoveryError(
          400,
          "The new password must be different from the current password."
        );
      }
      const previousValue = { authTokenVersion: user.authTokenVersion || 0 };
      user.password = newPassword;
      user.authTokenVersion = (user.authTokenVersion || 0) + 1;
      user.passwordResetTokenHash = null;
      user.passwordResetExpiresAt = null;
      await user.save({ session });
      const { revokedSessionCount } = await revokeUserSessionsInTransaction(
        user._id,
        "password_reset",
        session
      );
      return {
        actorUser: user._id,
        targetUser: user._id,
        previousValue,
        newValue: {
          authTokenVersion: user.authTokenVersion,
          revokedSessionCount,
        },
        response: { passwordReset: true },
      };
    },
  });
};

export const changePassword = async ({
  userId,
  currentPassword,
  newPassword,
}) => {
  if (!mongoose.isValidObjectId(userId)) {
    throw new AuthRecoveryError(401, "Authentication required.");
  }
  return withSecurityAuditTransaction({
    actorUserId: userId,
    action: "auth.password_changed",
    mutate: async (session) => {
      const user = await activeUserById(userId, session);
      await validatePasswordChange(user, currentPassword, newPassword);
      const previousValue = { authTokenVersion: user.authTokenVersion || 0 };
      user.password = newPassword;
      user.authTokenVersion = (user.authTokenVersion || 0) + 1;
      user.passwordResetTokenHash = null;
      user.passwordResetExpiresAt = null;
      await user.save({ session });
      const { revokedSessionCount } = await revokeUserSessionsInTransaction(
        user._id,
        "password_change",
        session
      );
      return {
        targetUser: user._id,
        previousValue,
        newValue: {
          authTokenVersion: user.authTokenVersion,
          revokedSessionCount,
        },
        response: { passwordChanged: true },
      };
    },
  });
};
