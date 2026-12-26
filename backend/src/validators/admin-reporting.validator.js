import { z } from "zod";

const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Dates must use YYYY-MM-DD format.")
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, "Invalid calendar date.");

const idSchema = z.string().regex(/^[a-f\d]{24}$/i, "Must be a valid object ID.");

export const adminReportQuerySchema = z
  .object({
    period: z
      .enum(["today", "last_7_days", "last_30_days", "this_month", "previous_month", "custom", "all_time"])
      .default("all_time"),
    startDate: dateSchema.optional(),
    endDate: dateSchema.optional(),
    page: z.string().regex(/^\d+$/).optional(),
    limit: z.string().regex(/^\d+$/).optional(),
    sortBy: z
      .enum(["count", "grossAmountMinor", "saleGrossKobo", "createdAt", "amountKobo", "status"])
      .optional(),
    sortOrder: z.enum(["asc", "desc"]).default("desc"),
    status: z
      .enum([
        "pending",
        "approved",
        "processing",
        "available",
        "paid",
        "success",
        "failed",
        "abandoned",
        "refunded",
        "rejected",
        "cancelled",
        "verified",
        "revoked",
        "reversed",
        "draft",
        "archived",
        "active",
        "suspended",
      ])
      .optional(),
    vendorId: idSchema.optional(),
    affiliateId: idSchema.optional(),
    productId: idSchema.optional(),
    groupBy: z.enum(["vendor", "product"]).default("vendor"),
  })
  .strict()
  .superRefine((query, context) => {
    const hasDates = query.startDate !== undefined || query.endDate !== undefined;
    if (hasDates && query.period !== "custom") {
      context.addIssue({
        code: "custom",
        path: ["period"],
        message: "Set period=custom when providing startDate or endDate.",
      });
    }
    if (query.period === "custom" && (!query.startDate || !query.endDate)) {
      context.addIssue({
        code: "custom",
        path: ["startDate"],
        message: "Custom period requires both startDate and endDate.",
      });
    }
    if (query.startDate && query.endDate && query.startDate > query.endDate) {
      context.addIssue({
        code: "custom",
        path: ["endDate"],
        message: "endDate must be on or after startDate.",
      });
    }
    if (query.page && Number(query.page) < 1) {
      context.addIssue({ code: "custom", path: ["page"], message: "page must be at least 1." });
    }
    if (query.limit && (Number(query.limit) < 1 || Number(query.limit) > 100)) {
      context.addIssue({ code: "custom", path: ["limit"], message: "limit must be between 1 and 100." });
    }
  });

export const resolveAdminReportQuery = (query, now = new Date()) => {
  const parsed = adminReportQuerySchema.safeParse(query);
  if (!parsed.success) {
    return { error: parsed.error };
  }

  const data = parsed.data;
  const startOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  let start = null;
  let end = null;

  switch (data.period) {
    case "today":
      start = startOfToday;
      end = now;
      break;
    case "last_7_days":
      start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      end = now;
      break;
    case "last_30_days":
      start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      end = now;
      break;
    case "this_month":
      start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
      end = now;
      break;
    case "previous_month":
      start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
      end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
      break;
    case "custom":
      start = new Date(`${data.startDate}T00:00:00.000Z`);
      end = new Date(`${data.endDate}T00:00:00.000Z`);
      end.setUTCDate(end.getUTCDate() + 1);
      break;
    default:
      break;
  }

  return {
    data: {
      ...data,
      page: Number(data.page || 1),
      limit: Number(data.limit || 20),
      skip: (Number(data.page || 1) - 1) * Number(data.limit || 20),
      range: { start, end },
    },
  };
};
