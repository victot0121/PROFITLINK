import { z } from "zod";
import { isRepresentableKoboAmount } from "../utils/financial-amount.js";

const commonFields = {
  title: z.string().trim().min(3).max(150),
  description: z.string().trim().min(20).max(10000),
  shortDescription: z.string().trim().max(500).optional(),
  price: z
    .number()
    .finite()
    .nonnegative()
    .refine(isRepresentableKoboAmount, {
      message: "Price must be representable as integer kobo.",
    }),
  category: z.string().trim().min(2).max(100).optional(),
  categoryId: z.string().trim().length(24).optional(),
  productType: z.enum(["ebook", "course", "video", "software", "template", "other"]),
  videoUrl: z.string().trim().url().max(2048).optional(),
};

export const createProductSchema = z.object({
  ...commonFields,
}).strict().refine(
  (data) => Boolean(data.categoryId || data.category),
  {
    message: "A category or categoryId is required.",
    path: ["category"],
  }
);

export const updateProductSchema = z.object({
  ...Object.fromEntries(
    Object.entries(commonFields).map(([key, schema]) => [key, schema.optional()])
  ),
  status: z.never().optional(),
  vendor: z.never().optional(),
  slug: z.never().optional(),
  reviewedBy: z.never().optional(),
  reviewedAt: z.never().optional(),
  rejectionReason: z.never().optional(),
}).strict().refine((data) => Object.keys(data).length > 0, {
  message: "Provide at least one product field to update.",
});

export const productReviewSchema = z.object({
  status: z.enum(["approved", "rejected"]),
  rejectionReason: z.string().trim().max(1000).optional(),
}).strict().refine(
  (data) => data.status !== "rejected" || Boolean(data.rejectionReason?.trim()),
  {
    message: "A rejection reason is required.",
    path: ["rejectionReason"],
  }
);
