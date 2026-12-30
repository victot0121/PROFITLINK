import { z } from "zod";
import {
  evidenceReferenceSchema,
  externalPaymentReferenceSchema,
} from "./financial-evidence.validator.js";

export const recoveryApprovalSchema = z
  .object({
    reason: z.string().trim().min(1).max(1000),
  })
  .strict();

export const recoveryEntrySchema = z
  .object({
    recoveryReference: externalPaymentReferenceSchema,
    amountKobo: z.number().int().safe().positive(),
    currency: z.literal("NGN"),
    evidenceReference: evidenceReferenceSchema,
    reason: z.string().trim().min(1).max(1000),
  })
  .strict();

export const recoveryListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(100000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    status: z.enum(["pending_review", "approved", "closed"]).optional(),
    payoutType: z.enum(["withdrawal", "vendor_settlement"]).optional(),
    beneficiaryUserId: z.string().length(24).optional(),
  })
  .strict();
