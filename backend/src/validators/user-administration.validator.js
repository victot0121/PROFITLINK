import { z } from "zod";

export const userStatusSchema = z
  .object({
    status: z.enum(["active", "suspended"]),
    reason: z.string().trim().min(3).max(1000),
  })
  .strict();

const optionalQueryValue = (maxLength) =>
  z.string().trim().max(maxLength).optional();

export const userListQuerySchema = z
  .object({
    q: optionalQueryValue(100),
    role: z
      .enum([
        "admin",
        "vendor",
        "main_affiliate",
        "sub_affiliate",
        "third_party_affiliate",
        "customer",
      ])
      .optional(),
    status: z.enum(["pending", "active", "suspended"]).optional(),
    page: z.string().regex(/^\d{1,9}$/).optional(),
    limit: z.string().regex(/^\d{1,3}$/).optional(),
  })
  .strict();

export const auditListQuerySchema = z
  .object({
    action: z
      .enum([
        "user.suspended",
        "user.reactivated",
        "affiliate.status_changed",
        "affiliate.independence_changed",
        "vendor.status_changed",
        "auth.email_verified",
        "auth.password_reset",
        "auth.password_changed",
        "auth.sessions_revoked",
      ])
      .optional(),
    targetUserId: z.string().optional(),
    page: z.string().regex(/^\d{1,9}$/).optional(),
    limit: z.string().regex(/^\d{1,3}$/).optional(),
  })
  .strict();
