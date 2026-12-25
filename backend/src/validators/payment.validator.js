import { z } from "zod";

export const initializePaymentSchema = z.object({
  purchaseId: z.string().trim().length(24),
}).strict();
