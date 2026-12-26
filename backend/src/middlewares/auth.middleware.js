
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import User from "../models/user.model.js";
import UserSession from "../models/userSession.model.js";

export const protect = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Authentication required. Please log in.",
      });
    }

    const token = authHeader.split(" ")[1];

    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    const user = await User.findById(decoded.id).select("+authTokenVersion");

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "User account not found.",
      });
    }

    if (user.status !== "active") {
      return res.status(403).json({
        success: false,
        message: "Your account is not active.",
      });
    }

    const currentTokenVersion = user.authTokenVersion || 0;
    const tokenVersion = decoded.tokenVersion;
    if (
      (tokenVersion === undefined && currentTokenVersion !== 0) ||
      (tokenVersion !== undefined &&
        (!Number.isSafeInteger(tokenVersion) ||
          tokenVersion !== currentTokenVersion))
    ) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired authentication token.",
      });
    }

    if (decoded.sid !== undefined) {
      if (!mongoose.isValidObjectId(decoded.sid)) {
        return res.status(401).json({
          success: false,
          message: "Invalid or expired authentication token.",
        });
      }
      const userSession = await UserSession.findOne({
        _id: decoded.sid,
        user: user._id,
        revokedAt: null,
        expiresAt: { $gt: new Date() },
      }).select("_id");
      if (!userSession) {
        return res.status(401).json({
          success: false,
          message: "Invalid or expired authentication token.",
        });
      }
      req.sessionId = userSession._id;
    }

    req.user = user;

    next();
  } catch (error) {
    if (
      error.name === "JsonWebTokenError" ||
      error.name === "TokenExpiredError"
    ) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired authentication token.",
      });
    }

    next(error);
  }
};
