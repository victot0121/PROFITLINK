import User from "../models/user.model.js";
import {
  changePasswordSchema,
  emailAddressSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  verifyEmailSchema,
} from "../validators/auth.validator.js";
import { generateAccessToken } from "../services/access-token.service.js";
import { createUserSession, SessionError } from "../services/session.service.js";
import {
  AuthRecoveryError,
  changePassword as changeUserPassword,
  issueEmailVerificationToken,
  issuePasswordResetToken,
  resetPasswordWithToken,
  verifyEmailToken,
} from "../services/auth-recovery.service.js";
import {
  EmailDeliveryError,
  sendPasswordResetEmail,
  sendVerificationEmail,
} from "../services/email.service.js";
import { AdminAuditError } from "../services/admin-audit.service.js";

const attemptEmailDelivery = async (delivery) => {
  try {
    await delivery();
    return true;
  } catch (error) {
    if (!(error instanceof EmailDeliveryError)) throw error;
    console.error("Authentication email delivery failed", {
      code: error.code,
    });
    return false;
  }
};

const handleRecoveryError = (error, res, next) => {
  if (
    error instanceof AuthRecoveryError ||
    error instanceof AdminAuditError ||
    error instanceof SessionError
  ) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message,
    });
  }
  return next(error);
};

// REGISTER USER
export const register = async (req, res, next) => {
  try {
    const parsed = registerSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid registration details.",
        errors: parsed.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    const { firstName, lastName, email, phone, password } = parsed.data;

    const existingUser = await User.findOne({ email });

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "An account with this email already exists",
      });
    }

    const user = new User({
      firstName,
      lastName,
      email,
      phone,
      password,
      role: "customer",
    });
    const verificationToken = issueEmailVerificationToken(user);
    await user.save();
    const verificationEmailSent = await attemptEmailDelivery(() =>
      sendVerificationEmail({
        to: user.email,
        firstName: user.firstName,
        token: verificationToken,
      })
    );

    const issuedSession = await createUserSession(user._id);
    const token = generateAccessToken({
      userId: user._id,
      tokenVersion: issuedSession.authTokenVersion,
      sessionId: issuedSession.sessionId,
    });

    return res.status(201).json({
      success: true,
      message: verificationEmailSent
        ? "Account created successfully"
        : "Account created, but the verification email could not be sent. You can request another email.",
      verificationEmailSent,
      token,
      refreshToken: issuedSession.refreshToken,
      accessTokenExpiresIn: process.env.JWT_EXPIRES_IN || "1d",
      session: {
        id: issuedSession.sessionId,
        expiresAt: issuedSession.expiresAt,
      },
      user: {
        id: user._id,
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        role: user.role,
      },
    });
  } catch (error) {
    return handleRecoveryError(error, res, next);
  }
};



// LOGIN USER
export const login = async (req, res, next) => {
  try {
    const parsed = loginSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid login details.",
        errors: parsed.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    const { email, password } = parsed.data;

    const user = await User.findOne({ email }).select(
      "+password +authTokenVersion"
    );

    if (!user || !(await user.comparePassword(password))) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    if (user.status !== "active") {
      return res.status(403).json({
        success: false,
        message: "Your account is not active",
      });
    }

    user.lastLoginAt = new Date();
    await user.save();

    const issuedSession = await createUserSession(user._id);
    const token = generateAccessToken({
      userId: user._id,
      tokenVersion: issuedSession.authTokenVersion,
      sessionId: issuedSession.sessionId,
    });

    return res.status(200).json({
      success: true,
      message: "Login successful",
      token,
      refreshToken: issuedSession.refreshToken,
      accessTokenExpiresIn: process.env.JWT_EXPIRES_IN || "1d",
      session: {
        id: issuedSession.sessionId,
        expiresAt: issuedSession.expiresAt,
      },
      user: {
        id: user._id,
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        role: user.role,
      },
    });
  } catch (error) {
    return handleRecoveryError(error, res, next);
  }
};

export const verifyEmail = async (req, res, next) => {
  const parsed = verifyEmailSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      message: "Invalid email verification token.",
    });
  }
  try {
    const data = await verifyEmailToken(parsed.data.token);
    return res.status(200).json({
      success: true,
      message: "Email address verified successfully.",
      data,
    });
  } catch (error) {
    return handleRecoveryError(error, res, next);
  }
};

export const resendVerificationEmail = async (req, res, next) => {
  const parsed = emailAddressSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      message: "Invalid email address.",
    });
  }
  try {
    const user = await User.findOne({ email: parsed.data.email });
    if (user && user.status !== "suspended" && !user.emailVerified) {
      const verificationToken = issueEmailVerificationToken(user);
      await user.save();
      await attemptEmailDelivery(() =>
        sendVerificationEmail({
          to: user.email,
          firstName: user.firstName,
          token: verificationToken,
        })
      );
    }
    return res.status(202).json({
      success: true,
      message:
        "If an active account needs verification, a verification email will be sent.",
    });
  } catch (error) {
    return next(error);
  }
};

export const forgotPassword = async (req, res, next) => {
  const parsed = emailAddressSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      message: "Invalid email address.",
    });
  }
  try {
    const user = await User.findOne({ email: parsed.data.email });
    if (user && user.status !== "suspended") {
      const resetToken = issuePasswordResetToken(user);
      await user.save();
      await attemptEmailDelivery(() =>
        sendPasswordResetEmail({
          to: user.email,
          firstName: user.firstName,
          token: resetToken,
        })
      );
    }
    return res.status(202).json({
      success: true,
      message:
        "If an active account exists for that address, password recovery instructions will be sent.",
    });
  } catch (error) {
    return next(error);
  }
};

export const resetPassword = async (req, res, next) => {
  const parsed = resetPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      message: "Invalid password reset details.",
      errors: parsed.error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      })),
    });
  }
  try {
    const data = await resetPasswordWithToken(
      parsed.data.token,
      parsed.data.newPassword
    );
    return res.status(200).json({
      success: true,
      message: "Password reset successfully. Please log in again.",
      data,
    });
  } catch (error) {
    return handleRecoveryError(error, res, next);
  }
};

export const changePassword = async (req, res, next) => {
  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      message: "Invalid password change details.",
      errors: parsed.error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      })),
    });
  }
  try {
    const data = await changeUserPassword({
      userId: req.user._id,
      currentPassword: parsed.data.currentPassword,
      newPassword: parsed.data.newPassword,
    });
    return res.status(200).json({
      success: true,
      message: "Password changed. Please log in again.",
      data,
    });
  } catch (error) {
    return handleRecoveryError(error, res, next);
  }
};



export const getMe = async (req, res) => {
  res.status(200).json({
    success: true,
    user: {
      id: req.user._id,
      firstName: req.user.firstName,
      lastName: req.user.lastName,
      email: req.user.email,
      phone: req.user.phone,
      role: req.user.role,
      status: req.user.status,
      emailVerified: req.user.emailVerified,
    },
  });
};







