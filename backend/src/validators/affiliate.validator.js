import { z } from "zod";

export const sponsorRegistrationSchema = z.object({
  referralCode: z
    .string()
    .trim()
    .min(6)
    .max(32)
    .regex(/^[A-Z0-9-]+$/),
}).strict();

export const affiliateStatusSchema = z.object({
  status: z.enum(["pending", "approved", "rejected", "suspended"]),
  reason: z.string().trim().max(1000).optional(),
}).strict();

export const independenceStatusSchema = z.object({
  status: z.enum(["approved", "rejected"]),
  reason: z.string().trim().max(1000).optional(),
}).strict();
