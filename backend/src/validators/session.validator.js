import { z } from "zod";

export const refreshTokenSchema = z
  .object({
    refreshToken: z.string().regex(/^[a-fA-F0-9]{64}$/),
  })
  .strict();

export const sessionRevocationSchema = z
  .object({
    reason: z.string().trim().min(3).max(1000),
  })
  .strict();
