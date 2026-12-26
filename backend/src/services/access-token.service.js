import jwt from "jsonwebtoken";

export const accessTokenLifetime = () =>
  process.env.JWT_EXPIRES_IN || "1d";

export const generateAccessToken = ({ userId, tokenVersion, sessionId }) =>
  jwt.sign(
    {
      id: userId,
      tokenVersion: Number.isSafeInteger(tokenVersion) ? tokenVersion : 0,
      sid: String(sessionId),
    },
    process.env.JWT_SECRET,
    { expiresIn: accessTokenLifetime() }
  );
