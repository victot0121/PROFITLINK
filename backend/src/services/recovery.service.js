import mongoose from "mongoose";
import RecoveryEntry from "../models/recoveryEntry.model.js";
import RecoveryExposure from "../models/recoveryExposure.model.js";
import { writeAdminAuditLogInTransaction } from "./admin-audit.service.js";

export class RecoveryServiceError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.name = "RecoveryServiceError";
    this.statusCode = statusCode;
  }
}

const transactionUnsupported = (error) =>
  error?.code === 20 ||
  error?.code === 303 ||
  /transaction numbers are only allowed|does not support transactions|transactions are not supported/i.test(
    error?.message || ""
  );

const conflict = (message) => {
  throw new RecoveryServiceError(409, message);
};

const sameEntry = (entry, details) =>
  String(entry.exposure) === String(details.exposureId) &&
  entry.amountKobo === details.amountKobo &&
  entry.currency === details.currency &&
  entry.evidenceReference === details.evidenceReference &&
  entry.reason === details.reason &&
  String(entry.recordedBy) === String(details.adminUserId);

const serializeEntry = (entry) => ({
  id: entry._id,
  recoveryReference: entry.recoveryReference,
  exposure: entry.exposure,
  amountKobo: entry.amountKobo,
  currency: entry.currency,
  evidenceReference: entry.evidenceReference,
  recordedBy: entry.recordedBy,
  recordedAt: entry.recordedAt,
  reason: entry.reason,
  createdAt: entry.createdAt,
});

export const approveRecoveryExposure = async ({
  exposureId,
  adminUserId,
  reason,
}) => {
  if (!mongoose.isValidObjectId(exposureId)) {
    throw new RecoveryServiceError(400, "Invalid recovery exposure ID.");
  }
  const session = await mongoose.startSession();
  try {
    let response;
    await session.withTransaction(async () => {
      const exposure = await RecoveryExposure.findById(exposureId)
        .select("+lockVersion")
        .session(session);
      if (!exposure) {
        throw new RecoveryServiceError(404, "Recovery exposure not found.");
      }
      if (exposure.status !== "pending_review") {
        conflict("Only pending recovery exposures can be approved.");
      }
      const reviewedAt = new Date();
      const updated = await RecoveryExposure.findOneAndUpdate(
        {
          _id: exposure._id,
          status: "pending_review",
          lockVersion: exposure.lockVersion,
        },
        {
          $set: {
            status: "approved",
            reviewer: adminUserId,
            reviewedAt,
            reviewReason: reason.trim(),
          },
          $inc: { lockVersion: 1 },
        },
        { returnDocument: "after", session, runValidators: true }
      );
      if (!updated) {
        conflict("Recovery exposure changed concurrently.");
      }
      await writeAdminAuditLogInTransaction({
        session,
        adminUserId,
        targetUserId: exposure.beneficiaryUser,
        targetVendorId: exposure.vendor,
        targetResourceType: "recovery_exposure",
        targetResourceId: exposure._id,
        action: "recovery.approved",
        previousValue: {
          status: exposure.status,
          exposureKobo: exposure.exposureKobo,
          recoveredKobo: exposure.recoveredKobo,
        },
        newValue: {
          status: updated.status,
          reviewer: adminUserId,
          reviewedAt,
          reason: reason.trim(),
        },
        reason,
      });
      response = updated;
    });
    return response;
  } catch (error) {
    if (transactionUnsupported(error)) {
      throw new RecoveryServiceError(
        503,
        "Recovery approvals require MongoDB transaction support; no changes were applied."
      );
    }
    if (error instanceof RecoveryServiceError) throw error;
    if (error instanceof Error && error.name === "AdminAuditError") {
      throw new RecoveryServiceError(error.statusCode || 400, error.message);
    }
    throw error;
  } finally {
    await session.endSession();
  }
};

export const recordRecoveryEntry = async ({
  exposureId,
  adminUserId,
  recoveryReference,
  amountKobo,
  currency,
  evidenceReference,
  reason,
}) => {
  if (!mongoose.isValidObjectId(exposureId)) {
    throw new RecoveryServiceError(400, "Invalid recovery exposure ID.");
  }
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const existingEntry = await RecoveryEntry.findOne({
        recoveryReference,
      }).session(session);
      if (existingEntry) {
        if (
          !sameEntry(existingEntry, {
            exposureId,
            amountKobo,
            currency,
            evidenceReference,
            reason: reason.trim(),
            adminUserId,
          })
        ) {
          conflict("Recovery reference is already used for different details.");
        }
        result = { entry: existingEntry, duplicate: true };
        return;
      }

      const exposure = await RecoveryExposure.findById(exposureId)
        .select("+lockVersion")
        .session(session);
      if (!exposure) {
        throw new RecoveryServiceError(404, "Recovery exposure not found.");
      }
      if (exposure.status !== "approved") {
        conflict("Recovery must be approved before recording an entry.");
      }
      if (currency !== exposure.currency || currency !== "NGN") {
        conflict("Recovery entry currency does not match the exposure.");
      }
      if (amountKobo > exposure.exposureKobo - exposure.recoveredKobo) {
        conflict("Recovery entry exceeds the approved outstanding exposure.");
      }

      const recordedAt = new Date();
      const [entry] = await RecoveryEntry.create(
        [
          {
            recoveryReference,
            exposure: exposure._id,
            amountKobo,
            currency,
            evidenceReference,
            recordedBy: adminUserId,
            recordedAt,
            reason: reason.trim(),
          },
        ],
        { session }
      );
      const nextRecoveredKobo = exposure.recoveredKobo + amountKobo;
      const updated = await RecoveryExposure.updateOne(
        {
          _id: exposure._id,
          status: "approved",
          lockVersion: exposure.lockVersion,
          $expr: {
            $lte: [
              { $add: ["$recoveredKobo", amountKobo] },
              "$exposureKobo",
            ],
          },
        },
        {
          $inc: { recoveredKobo: amountKobo, lockVersion: 1 },
          $set: {
            status:
              nextRecoveredKobo === exposure.exposureKobo
                ? "closed"
                : "approved",
          },
        },
        { session, runValidators: true }
      );
      if (updated.matchedCount !== 1) {
        conflict("Recovery exposure changed concurrently.");
      }
      await writeAdminAuditLogInTransaction({
        session,
        adminUserId,
        targetUserId: exposure.beneficiaryUser,
        targetVendorId: exposure.vendor,
        targetResourceType: "recovery_exposure",
        targetResourceId: exposure._id,
        action: "recovery.recorded",
        previousValue: {
          recoveredKobo: exposure.recoveredKobo,
          status: exposure.status,
        },
        newValue: {
          recoveryEntry: entry._id,
          recoveryReference,
          amountKobo,
          currency,
          evidenceReference,
          recoveredKobo: nextRecoveredKobo,
          status: nextRecoveredKobo === exposure.exposureKobo ? "closed" : "approved",
          recordedBy: adminUserId,
          recordedAt,
        },
        reason,
      });
      result = { entry, duplicate: false };
    });
    return result;
  } catch (error) {
    if (transactionUnsupported(error)) {
      throw new RecoveryServiceError(
        503,
        "Recovery entries require MongoDB transaction support; no changes were applied."
      );
    }
    if (error instanceof RecoveryServiceError) throw error;
    if (error instanceof Error && error.name === "AdminAuditError") {
      throw new RecoveryServiceError(error.statusCode || 400, error.message);
    }
    if (error?.code === 11000) {
      const existing = await RecoveryEntry.findOne({ recoveryReference });
      if (existing) {
        if (sameEntry(existing, {
          exposureId,
          amountKobo,
          currency,
          evidenceReference,
          reason: reason.trim(),
          adminUserId,
        })) {
          return { entry: existing, duplicate: true };
        }
        conflict("Recovery reference is already used for different details.");
      }
    }
    throw error;
  } finally {
    await session.endSession();
  }
};

export const recoveryEntryResponse = serializeEntry;
