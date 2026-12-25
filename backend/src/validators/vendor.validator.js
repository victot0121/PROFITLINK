
import { z } from "zod";

export const vendorRegistrationSchema = z.object({
  firstName: z.string().trim().min(2).max(50),
  lastName: z.string().trim().min(2).max(50),
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(12).max(128),
  businessName: z.string().trim().min(2).max(100),
  businessEmail: z.string().trim().email().toLowerCase(),
  businessPhone: z.string().trim().min(7).max(25),
  businessAddress: z.string().trim().min(5).max(300),
  description: z.string().trim().max(2000).optional(),
  website: z.string().trim().max(255).optional(),
});

export const vendorProfileUpdateSchema = z.object({
  businessName: z.string().trim().min(2).max(100).optional(),
  businessEmail: z.string().trim().email().toLowerCase().optional(),
  businessPhone: z.string().trim().min(7).max(25).optional(),
  businessAddress: z.string().trim().min(5).max(300).optional(),
  description: z.string().trim().max(2000).optional(),
  website: z.string().trim().max(255).optional(),
}).refine((data) => Object.keys(data).length > 0, {
  message: "Provide at least one field to update.",
});

export const vendorReviewSchema = z.object({
  status: z.enum(["approved", "rejected", "suspended"]),
  rejectionReason: z.string().trim().max(1000).optional(),
}).refine(
  (data) => data.status !== "rejected" || Boolean(data.rejectionReason?.trim()),
  {
    message: "A rejection reason is required.",
    path: ["rejectionReason"],
  }
);
