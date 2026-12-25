import { z } from "zod";

export const uploadRequestSchema = z.object({
  purpose: z.enum(["thumbnail", "digitalFile", "courseMaterial"]),
  productId: z.string().trim().length(24).optional(),
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().min(1).max(100),
  size: z.number().finite().positive().max(100 * 1024 * 1024),
}).strict();

export const attachStorageSchema = z.object({
  purpose: z.enum(["thumbnail", "digitalFile", "courseMaterial"]),
  key: z.string().trim().min(1).max(500),
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().max(100),
  size: z.number().finite().positive().max(100 * 1024 * 1024),
}).strict();
