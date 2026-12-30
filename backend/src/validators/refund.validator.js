import { z } from "zod";
import {
  evidenceReferenceSchema,
  pastDateTimeSchema,
} from "./financial-evidence.validator.js";

export const adminRefundConfirmationSchema = z
  .object({
    providerRefundReference: z
      .string()
      .trim()
      .min(3)
      .max(200)
      .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{2,199}$/),
    amountKobo: z.number().int().safe().positive(),
    currency: z.literal("NGN"),
    processedAt: pastDateTimeSchema,
    evidenceReference: evidenceReferenceSchema,
    reason: z.string().trim().min(1).max(1000),
  })
  .strict();
