import { z } from "zod";

export const evidenceReferenceSchema = z
  .string()
  .trim()
  .min(3)
  .max(200)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{2,199}$/);

export const externalPaymentReferenceSchema = z
  .string()
  .trim()
  .min(3)
  .max(150)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{2,149}$/);

export const pastDateTimeSchema = z
  .string()
  .datetime()
  .refine((value) => new Date(value).getTime() <= Date.now(), {
    message: "Date cannot be in the future.",
  });

export const paidConfirmationSchema = z
  .object({
    payoutReference: externalPaymentReferenceSchema,
    amountKobo: z.number().int().safe().positive(),
    currency: z.literal("NGN"),
    paymentDate: pastDateTimeSchema,
    evidenceReference: evidenceReferenceSchema,
    reason: z.string().trim().min(1).max(1000),
  })
  .strict();
