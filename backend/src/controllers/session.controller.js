import mongoose from "mongoose";
import User from "../models/user.model.js";
import UserSession from "../models/userSession.model.js";
import {
  generateAccessToken,
  accessTokenLifetime,
} from "../services/access-token.service.js";
import {
  listActiveUserSessions,
  revokeAllUserSessions,
  revokeUserSessions,
  revokeUserSessionsInTransaction,
  rotateRefreshToken,
  SessionError,
} from "../services/session.service.js";
import {
  AdminAuditError,
  withAdminAuditTransaction,
} from "../services/admin-audit.service.js";
import {
  refreshTokenSchema,
  sessionRevocationSchema,
} from "../validators/session.validator.js";

const handleSessionError = (error, res, next) => {
  if (error instanceof SessionError || error instanceof AdminAuditError) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message,
    });
  }
  return next(error);
};

export const refreshSession = async (req, res, next) => {
  const parsed = refreshTokenSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(401).json({
      success: false,
      message: "Invalid or expired refresh token.",
    });
  }
  try {
    const rotated = await rotateRefreshToken(parsed.data.refreshToken);
    const token = generateAccessToken({
      userId: rotated.userId,
      tokenVersion: rotated.authTokenVersion,
      sessionId: rotated.sessionId,
    });
    return res.status(200).json({
      success: true,
      token,
      refreshToken: rotated.refreshToken,
      accessTokenExpiresIn: accessTokenLifetime(),
      session: {
        id: rotated.sessionId,
        expiresAt: rotated.expiresAt,
      },
    });
  } catch (error) {
    return handleSessionError(error, res, next);
  }
};

export const logoutCurrentSession = async (req, res, next) => {
  try {
    const result = req.sessionId
      ? await revokeUserSessions(req.user._id, "logout", req.sessionId)
      : { revokedSessionCount: 0 };
    return res.status(200).json({
      success: true,
      data: { loggedOut: true, ...result },
    });
  } catch (error) {
    return handleSessionError(error, res, next);
  }
};

export const logoutAllSessions = async (req, res, next) => {
  try {
    const result = await revokeAllUserSessions(req.user._id, "logout_all");
    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    return handleSessionError(error, res, next);
  }
};

export const getMySessions = async (req, res, next) => {
  try {
    const sessions = await listActiveUserSessions(req.user._id);
    return res.status(200).json({
      success: true,
      data: { sessions },
    });
  } catch (error) {
    return next(error);
  }
};

export const revokeMySession = async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.sessionId)) {
    return res.status(400).json({ success: false, message: "Invalid session ID." });
  }
  try {
    const result = await revokeUserSessions(
      req.user._id,
      "logout",
      req.params.sessionId
    );
    if (result.revokedSessionCount === 0) {
      return res.status(404).json({ success: false, message: "Session not found." });
    }
    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    return handleSessionError(error, res, next);
  }
};

export const getAdminUserSessions = async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.userId)) {
    return res.status(400).json({ success: false, message: "Invalid user ID." });
  }
  try {
    const user = await User.findById(req.params.userId).select("_id");
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found." });
    }
    const sessions = await listActiveUserSessions(user._id);
    return res.status(200).json({
      success: true,
      data: { userId: user._id, sessions },
    });
  } catch (error) {
    return next(error);
  }
};

const revokeSessionsAsAdmin = async (req, res, next, sessionId = null) => {
  if (!mongoose.isValidObjectId(req.params.userId)) {
    return res.status(400).json({ success: false, message: "Invalid user ID." });
  }
  if (sessionId && !mongoose.isValidObjectId(sessionId)) {
    return res.status(400).json({ success: false, message: "Invalid session ID." });
  }
  const parsed = sessionRevocationSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      message: "A valid session revocation reason is required.",
    });
  }

  try {
    const result = await withAdminAuditTransaction({
      adminUserId: req.user._id,
      action: "auth.sessions_revoked",
      reason: parsed.data.reason,
      mutate: async (transaction) => {
        const user = await User.findById(req.params.userId)
          .select("_id +authTokenVersion")
          .session(transaction);
        if (!user) throw new AdminAuditError(404, "User not found.");

        if (sessionId) {
          const targetSession = await UserSession.findOne({
            _id: sessionId,
            user: user._id,
            revokedAt: null,
          })
            .select("_id")
            .session(transaction);
          if (!targetSession) {
            throw new AdminAuditError(404, "Active session not found.");
          }
        }

        const previousTokenVersion = user.authTokenVersion || 0;
        if (!sessionId) {
          user.authTokenVersion = previousTokenVersion + 1;
          await user.save({ session: transaction });
        }
        const { revokedSessionCount } =
          await revokeUserSessionsInTransaction(
            user._id,
            "admin_revocation",
            transaction,
            sessionId
          );
        return {
          targetUser: user._id,
          previousValue: {
            activeSessions: revokedSessionCount,
            ...(sessionId ? {} : { authTokenVersion: previousTokenVersion }),
          },
          newValue: {
            revokedSessions: revokedSessionCount,
            ...(sessionId
              ? {}
              : { authTokenVersion: user.authTokenVersion }),
          },
          response: { revokedSessionCount },
        };
      },
    });
    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    return handleSessionError(error, res, next);
  }
};

export const revokeAdminUserSessions = (req, res, next) =>
  revokeSessionsAsAdmin(req, res, next);

export const revokeAdminUserSession = (req, res, next) =>
  revokeSessionsAsAdmin(req, res, next, req.params.sessionId);
