import { z } from "zod";

export const createCommissionRuleSchema = z.object({
  saleAffiliateRole: z.enum([
    "main_affiliate",
    "sub_affiliate",
    "third_party_affiliate",
  ]),
  beneficiaryRole: z.enum([
    "main_affiliate",
    "sub_affiliate",
    "third_party_affiliate",
    "vendor",
    "platform",
  ]),
  percentage: z.number().finite().min(0).max(100),
  basis: z.enum(["gross", "net"]),
  effectiveAt: z.string().datetime().optional(),
  isActive: z.boolean().optional(),
  beneficiaryAffiliateId: z.string().trim().length(24).optional(),
  beneficiaryUserId: z.string().trim().length(24).optional(),
}).strict();

export const updateCommissionRuleSchema = z.object({
  percentage: z.number().finite().min(0).max(100).optional(),
  basis: z.enum(["gross", "net"]).optional(),
  effectiveAt: z.string().datetime().optional(),
  isActive: z.boolean().optional(),
}).strict().refine((data) => Object.keys(data).length > 0, {
  message: "Provide at least one commission rule field.",
});
