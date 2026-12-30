import mongoose from "mongoose";
import {
  confirmManualRefund,
  RefundProcessingError,
} from "../services/refund.service.js";
import { adminRefundConfirmationSchema } from "../validators/refund.validator.js";

export const confirmAdminRefund = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.purchaseId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid purchase ID.",
      });
    }
    const parsed = adminRefundConfirmationSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid refund confirmation.",
        errors: parsed.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    const result = await confirmManualRefund({
      purchaseId: req.params.purchaseId,
      ...parsed.data,
      processedAt: new Date(parsed.data.processedAt),
      adminUserId: req.user._id,
    });
    return res.status(result.duplicate ? 200 : 201).json({
      success: true,
      duplicate: result.duplicate,
      data: {
        refund: {
          id: result.refund._id,
          providerRefundReference: result.refund.providerRefundReference,
          amountKobo: result.refund.amountKobo,
          currency: result.refund.currency,
          processedAt: result.refund.processedAt,
          source: result.refund.source,
          refundStatus: result.refundStatus,
        },
      },
    });
  } catch (error) {
    if (error instanceof RefundProcessingError) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }
    if (Number.isInteger(error.statusCode) && error.statusCode >= 400) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }
    return next(error);
  }
};
