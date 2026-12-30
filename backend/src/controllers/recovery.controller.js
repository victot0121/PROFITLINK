import mongoose from "mongoose";
import RecoveryEntry from "../models/recoveryEntry.model.js";
import RecoveryExposure from "../models/recoveryExposure.model.js";
import {
  approveRecoveryExposure,
  RecoveryServiceError,
  recordRecoveryEntry,
  recoveryEntryResponse,
} from "../services/recovery.service.js";
import {
  recoveryApprovalSchema,
  recoveryEntrySchema,
  recoveryListQuerySchema,
} from "../validators/recovery.validator.js";

const mapError = (error, res, next) => {
  if (error instanceof RecoveryServiceError) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message,
    });
  }
  if (Number.isInteger(error.statusCode) && error.statusCode >= 400) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message,
    });
  }
  return next(error);
};

const parseId = (value) => mongoose.isValidObjectId(value);

const exposureQuery = (filter) =>
  RecoveryExposure.find(filter)
    .populate("beneficiaryUser", "_id firstName lastName role")
    .populate("vendor", "_id businessName")
    .select("-__v");

export const getAdminRecoveryExposures = async (req, res, next) => {
  try {
    const parsed = recoveryListQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid recovery exposure filters.",
        errors: parsed.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      });
    }
    if (
      parsed.data.beneficiaryUserId &&
      !parseId(parsed.data.beneficiaryUserId)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid beneficiary user ID.",
      });
    }

    const filter = {};
    if (parsed.data.status) filter.status = parsed.data.status;
    if (parsed.data.payoutType) filter.payoutType = parsed.data.payoutType;
    if (parsed.data.beneficiaryUserId) {
      filter.beneficiaryUser = parsed.data.beneficiaryUserId;
    }
    const { page, limit } = parsed.data;
    const [exposures, total] = await Promise.all([
      exposureQuery(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      RecoveryExposure.countDocuments(filter),
    ]);
    return res.status(200).json({
      success: true,
      data: {
        exposures,
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      },
    });
  } catch (error) {
    return next(error);
  }
};

export const getAdminRecoveryExposure = async (req, res, next) => {
  try {
    if (!parseId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid recovery exposure ID.",
      });
    }
    const [exposure, entries] = await Promise.all([
      exposureQuery({ _id: req.params.id }).lean().then((items) => items[0]),
      RecoveryEntry.find({ exposure: req.params.id })
        .sort({ recordedAt: -1 })
        .select("-__v")
        .lean(),
    ]);
    if (!exposure) {
      return res.status(404).json({
        success: false,
        message: "Recovery exposure not found.",
      });
    }
    return res.status(200).json({
      success: true,
      data: { exposure, entries },
    });
  } catch (error) {
    return next(error);
  }
};

export const approveAdminRecoveryExposure = async (req, res, next) => {
  try {
    const parsed = recoveryApprovalSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid recovery approval.",
        errors: parsed.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      });
    }
    const exposure = await approveRecoveryExposure({
      exposureId: req.params.id,
      adminUserId: req.user._id,
      reason: parsed.data.reason,
    });
    return res.status(200).json({
      success: true,
      data: { exposure },
    });
  } catch (error) {
    return mapError(error, res, next);
  }
};

export const createAdminRecoveryEntry = async (req, res, next) => {
  try {
    const parsed = recoveryEntrySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid recovery entry.",
        errors: parsed.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      });
    }
    const result = await recordRecoveryEntry({
      exposureId: req.params.id,
      adminUserId: req.user._id,
      ...parsed.data,
    });
    return res.status(result.duplicate ? 200 : 201).json({
      success: true,
      duplicate: result.duplicate,
      data: { entry: recoveryEntryResponse(result.entry) },
    });
  } catch (error) {
    return mapError(error, res, next);
  }
};
