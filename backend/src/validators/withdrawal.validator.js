import { z } from "zod";
import { paidConfirmationSchema } from "./financial-evidence.validator.js";

export const setBankBeneficiarySchema = z
  .object({
    bankName: z.string().trim().min(1).max(100),
    bankCode: z.string().trim().min(1).max(20),
    accountName: z.string().trim().min(1).max(150),
    accountNumber: z.string().trim().regex(/^\d{10}$/, "Enter a 10-digit account number."),
  })
  .strict();

export const createWithdrawalSchema = z
  .object({
    amountKobo: z.number().int().safe().positive(),
    idempotencyKey: z.string().trim().min(8).max(100),
    bankBeneficiaryId: z.string().trim().length(24),
  })
  .strict();

export const withdrawalReviewSchema = z
  .object({
    reviewNotes: z.string().trim().max(1000).optional(),
  })
  .strict();

export const withdrawalRejectionSchema = z
  .object({
    reason: z.string().trim().min(1).max(1000),
  })
  .strict();

export const withdrawalPayoutSchema = paidConfirmationSchema;

export const withdrawalFailureSchema = z
  .object({
    reason: z.string().trim().min(1).max(1000),
    payoutReference: z.string().trim().min(1).max(150).optional(),
  })
  .strict();
