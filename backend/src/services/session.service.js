import crypto from "node:crypto";
import mongoose from "mongoose";
import User from "../models/user.model.js";
import RefreshToken from "../models/refreshToken.model.js";
import UserSession from "../models/userSession.model.js";

export class SessionError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.name = "SessionError";
    this.statusCode = statusCode;
  }
}

const createRawRefreshToken = () => crypto.randomBytes(32).toString("hex");

const hashRefreshToken = (token) =>
  crypto.createHash("sha256").update(token, "utf8").digest("hex");

const refreshTokenLifetime = () => {
  const configured = process.env.REFRESH_TOKEN_TTL_DAYS;
  const days = configured ? Number(configured) : 30;
  if (!Number.isSafeInteger(days) || days < 1 || days > 365) {
    throw new SessionError(
      503,
      "REFRESH_TOKEN_TTL_DAYS must be an integer between 1 and 365."
    );
  }
  return days * 24 * 60 * 60 * 1000;
};

const unsupportedTransactions = (error) =>
  error?.code === 20 ||
  error?.code === 303 ||
  /transaction numbers are only allowed|does not support transactions|transactions are not supported/i.test(
    error?.message || ""
  );

const inTransaction = async (operation) => {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await operation(session);
    });
    return result;
  } catch (error) {
    if (unsupportedTransactions(error)) {
      throw new SessionError(
        503,
        "Session changes require MongoDB transaction support; no changes were applied."
      );
    }
    throw error;
  } finally {
    await session.endSession();
  }
};

const sessionIdList = async (userId, sessionId, transaction) => {
  const filter = { user: userId, revokedAt: null };
  if (sessionId) filter._id = sessionId;
  const sessions = await UserSession.find(filter)
    .select("_id")
    .session(transaction)
    .lean();
  return sessions.map(({ _id }) => _id);
};

export const revokeUserSessionsInTransaction = async (
  userId,
  reason,
  transaction,
  sessionId = null
) => {
  const now = new Date();
  const ids = await sessionIdList(userId, sessionId, transaction);
  if (ids.length === 0) return { revokedSessionCount: 0 };

  await UserSession.updateMany(
    { _id: { $in: ids }, revokedAt: null },
    {
      $set: {
        revokedAt: now,
        revocationReason: reason,
        currentRefreshToken: null,
      },
    },
    { session: transaction }
  );
  await RefreshToken.updateMany(
    { session: { $in: ids }, status: "active" },
    { $set: { status: "revoked", revokedAt: now } },
    { session: transaction }
  );
  return { revokedSessionCount: ids.length };
};

export const createUserSession = async (userId) => {
  const refreshToken = createRawRefreshToken();
  const tokenHash = hashRefreshToken(refreshToken);
  const sessionId = new mongoose.Types.ObjectId();
  const familyId = crypto.randomUUID();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + refreshTokenLifetime());

  const authTokenVersion = await inTransaction(async (transaction) => {
    const user = await User.findById(userId)
      .select("+authTokenVersion")
      .session(transaction);
    if (!user || user.status !== "active") {
      throw new SessionError(403, "Your account is not active.");
    }

    const userSession = new UserSession({
      _id: sessionId,
      user: user._id,
      familyId,
      expiresAt,
      lastUsedAt: now,
    });
    const refresh = new RefreshToken({
      user: user._id,
      session: userSession._id,
      familyId,
      tokenHash,
      expiresAt,
    });
    await refresh.save({ session: transaction });
    userSession.currentRefreshToken = refresh._id;
    await userSession.save({ session: transaction });
    return user.authTokenVersion || 0;
  });

  return {
    sessionId,
    refreshToken,
    expiresAt,
    authTokenVersion,
  };
};

const revokeFamily = async (userSession, reason, transaction, now) => {
  userSession.revokedAt = now;
  userSession.revocationReason = reason;
  userSession.currentRefreshToken = null;
  await userSession.save({ session: transaction });
  await RefreshToken.updateMany(
    { session: userSession._id, status: "active" },
    { $set: { status: "revoked", revokedAt: now } },
    { session: transaction }
  );
};

export const rotateRefreshToken = async (rawToken) => {
  if (typeof rawToken !== "string" || !/^[a-fA-F0-9]{64}$/.test(rawToken)) {
    throw new SessionError(401, "Invalid or expired refresh token.");
  }

  const nextRawToken = createRawRefreshToken();
  const nextTokenHash = hashRefreshToken(nextRawToken);
  const tokenHash = hashRefreshToken(rawToken);
  const outcome = await inTransaction(async (transaction) => {
    const refresh = await RefreshToken.findOne({ tokenHash }).session(transaction);
    if (!refresh) return { error: "invalid" };

    const userSession = await UserSession.findById(refresh.session)
      .select("+currentRefreshToken")
      .session(transaction);
    if (
      !userSession ||
      String(userSession.user) !== String(refresh.user) ||
      userSession.familyId !== refresh.familyId
    ) {
      return { error: "invalid" };
    }

    const now = new Date();
    if (refresh.status === "rotated" && !userSession.revokedAt) {
      await revokeFamily(userSession, "refresh_reuse", transaction, now);
      return { error: "reused" };
    }
    if (refresh.status !== "active" || userSession.revokedAt) {
      return { error: "invalid" };
    }
    if (String(userSession.currentRefreshToken) !== String(refresh._id)) {
      await revokeFamily(userSession, "refresh_reuse", transaction, now);
      return { error: "reused" };
    }

    const user = await User.findById(refresh.user)
      .select("+authTokenVersion")
      .session(transaction);
    if (!user || user.status !== "active") {
      await revokeFamily(userSession, "account_suspended", transaction, now);
      return { error: "inactive" };
    }

    if (refresh.expiresAt <= now || userSession.expiresAt <= now) {
      await revokeFamily(userSession, "expired", transaction, now);
      return { error: "expired" };
    }

    const consumed = await RefreshToken.findOneAndUpdate(
      { _id: refresh._id, status: "active", expiresAt: { $gt: now } },
      { $set: { status: "rotated", usedAt: now } },
      { returnDocument: "after", session: transaction }
    );
    if (!consumed) return { error: "invalid" };

    const nextRefresh = new RefreshToken({
      user: user._id,
      session: userSession._id,
      familyId: userSession.familyId,
      tokenHash: nextTokenHash,
      expiresAt: userSession.expiresAt,
    });
    await nextRefresh.save({ session: transaction });
    userSession.currentRefreshToken = nextRefresh._id;
    userSession.lastUsedAt = now;
    await userSession.save({ session: transaction });

    return {
      sessionId: userSession._id,
      userId: user._id,
      authTokenVersion: user.authTokenVersion || 0,
      refreshToken: nextRawToken,
      expiresAt: userSession.expiresAt,
    };
  });

  if (outcome.error === "reused") {
    throw new SessionError(
      401,
      "Refresh token reuse detected. This session has been revoked."
    );
  }
  if (outcome.error === "inactive") {
    throw new SessionError(403, "Your account is not active.");
  }
  if (outcome.error) {
    throw new SessionError(401, "Invalid or expired refresh token.");
  }
  return outcome;
};

export const revokeUserSessions = async (userId, reason, sessionId = null) =>
  inTransaction((transaction) =>
    revokeUserSessionsInTransaction(userId, reason, transaction, sessionId)
  );

export const revokeAllUserSessions = async (userId, reason) =>
  inTransaction(async (transaction) => {
    const user = await User.findById(userId)
      .select("+authTokenVersion")
      .session(transaction);
    if (!user) throw new SessionError(404, "User account not found.");
    user.authTokenVersion = (user.authTokenVersion || 0) + 1;
    await user.save({ session: transaction });
    return revokeUserSessionsInTransaction(userId, reason, transaction);
  });

export const listActiveUserSessions = async (userId) =>
  UserSession.find({
    user: userId,
    revokedAt: null,
    expiresAt: { $gt: new Date() },
  })
    .select("_id createdAt expiresAt lastUsedAt")
    .sort({ lastUsedAt: -1 })
    .lean();

