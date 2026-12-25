import { z } from "zod";

export const createPurchaseSchema = z.object({
  productId: z.string().trim().length(24),
  referralToken: z.string().trim().min(1).max(4096).optional(),
}).strict();

export const refundPurchaseSchema = z.object({
  status: z.enum(["refunded", "revoked"]),
}).strict();
