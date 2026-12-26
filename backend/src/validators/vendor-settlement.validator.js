import { z } from "zod";

export const createVendorSettlementSchema = z
  .object({
    amountKobo: z.number().int().safe().positive(),
    idempotencyKey: z.string().trim().min(8).max(100),
  })
  .strict();

export const vendorSettlementReviewSchema = z
  .object({
    reviewNotes: z.string().trim().max(1000).optional(),
  })
  .strict();

export const vendorSettlementRejectionSchema = z
  .object({
    reason: z.string().trim().min(1).max(1000),
  })
  .strict();

export const vendorSettlementPayoutSchema = z
  .object({
    payoutReference: z.string().trim().min(1).max(150),
  })
  .strict();

export const vendorSettlementFailureSchema = z
  .object({
    reason: z.string().trim().min(1).max(1000),
    payoutReference: z.string().trim().min(1).max(150).optional(),
  })
  .strict();
