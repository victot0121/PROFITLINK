import Purchase from "../models/purchase.model.js";
import Transaction from "../models/transaction.model.js";
import WebhookEvent from "../models/webhook-event.model.js";
import { verifyPaystackWebhookSignature, verifyPaystackTransaction } from "../services/paystack.service.js";
import { createOrFindAttributedSale, reverseAttributedSale } from "../services/attributed-sale.service.js";
import {
  recordVendorSaleEarning,
} from "../services/vendor-settlement.service.js";
import {
  processPaystackRefund,
  RefundProcessingError,
} from "../services/refund.service.js";
import {
  validatePurchaseTransaction,
} from "../services/payment-validation.service.js";

const eventIdentifier = (event, data) =>
  event === "refund.processed"
    ? `${event}:${data?.reference || "unknown"}:${data?.id || "unknown"}`
    : `${event}:${data?.reference || data?.id || "unknown"}`;

export const handlePaystackWebhook = async (req, res) => {
  const rawBody = req.rawBody;
  const valid = verifyPaystackWebhookSignature({
    rawBody,
    signatureHeader: req.get("Paystack-Signature"),
    legacySignatureHeader: req.get("X-Paystack-Signature"),
  });

  if (!valid) {
    return res.status(401).json({
      success: false,
      message: "Invalid webhook signature.",
    });
  }

  let payload;
  try {
    payload =
      typeof req.body === "object" && req.body
        ? req.body
        : JSON.parse(rawBody?.toString("utf8") || "{}");
  } catch {
    return res.status(400).json({
      success: false,
      message: "Invalid webhook payload.",
    });
  }

  const eventName = String(payload.event || "");
  const data = payload.data || {};
  const reference = data.reference || null;
  const refundEventId =
    data.id === undefined || data.id === null ? "" : String(data.id).trim();

  if (!["charge.success", "refund.processed"].includes(eventName)) {
    return res.status(200).json({ success: true, received: true });
  }
  if (
    eventName === "refund.processed" &&
    (!refundEventId || refundEventId.length > 255)
  ) {
    return res.status(400).json({
      success: false,
      message: "A valid refund event ID is required.",
    });
  }

  try {
    let webhookEvent;
    try {
      webhookEvent = await WebhookEvent.create({
        eventId: eventIdentifier(eventName, data),
        event: eventName,
        reference,
        status: "received",
      });
    } catch (error) {
      if (error?.code === 11000) {
        webhookEvent = await WebhookEvent.findOne({
          eventId: eventIdentifier(eventName, data),
        });
        if (!webhookEvent) {
          return res.status(500).json({
            success: false,
            message: "Webhook event could not be reconciled.",
          });
        }
        if (webhookEvent.status === "processed") {
          return res.status(200).json({ success: true, duplicate: true });
        }
        await WebhookEvent.updateOne(
          { _id: webhookEvent._id },
          { $set: { status: "received", processedAt: null } }
        );
      } else {
        throw error;
      }
    }

    if (eventName === "charge.success") {
      if (!reference) {
        await WebhookEvent.updateOne(
          { _id: webhookEvent._id },
          { $set: { status: "failed", processedAt: new Date() } }
        );
        return res.status(400).json({ success: false, message: "Missing reference." });
      }

      const transaction = await Transaction.findOne({
        providerReference: reference,
      });
      if (!transaction) {
        await WebhookEvent.updateOne(
          { _id: webhookEvent._id },
          { $set: { status: "failed", processedAt: new Date() } }
        );
        return res.status(404).json({ success: false, message: "Transaction not found." });
      }

      if (transaction.status === "success") {
        const existingPurchase = await Purchase.findById(transaction.purchase);
        if (
          existingPurchase &&
          existingPurchase.status === "verified"
        ) {
          await recordVendorSaleEarning({
            purchaseId: existingPurchase._id,
            transactionId: transaction._id,
          });
          await createOrFindAttributedSale({
            purchase: existingPurchase,
            transaction,
            verifiedAt: transaction.verifiedAt || existingPurchase.verifiedAt,
          });
          await WebhookEvent.updateOne(
            { _id: webhookEvent._id },
            { $set: { status: "processed", processedAt: new Date() } }
          );
          return res.status(200).json({
            success: true,
            duplicate: true,
            processed: true,
          });
        }
      }

      let verified;
      try {
        verified = await verifyPaystackTransaction(reference);
      } catch {
        await WebhookEvent.updateOne(
          { _id: webhookEvent._id },
          { $set: { status: "failed", processedAt: new Date() } }
        );
        return res.status(502).json({ success: false, message: "Paystack verification failed." });
      }

      if (
        verified.reference !== reference ||
        verified.status !== "success" ||
        !Number.isSafeInteger(Number(verified.amount)) ||
        Number(verified.amount) !== transaction.amount ||
        String(verified.currency).trim().toUpperCase() !== "NGN" ||
        String(verified.currency).trim().toUpperCase() !==
          transaction.currency.trim().toUpperCase()
      ) {
        const transactionUpdate = await Transaction.updateOne(
          { _id: transaction._id, status: "pending" },
          { $set: { status: "failed", failureReason: "Webhook payment validation failed." } }
        );
        await WebhookEvent.updateOne(
          { _id: webhookEvent._id },
          { $set: { status: "failed", processedAt: new Date() } }
        );
        return res.status(400).json({ success: false, message: "Webhook payment validation failed." });
      }

      let purchase = await Purchase.findById(transaction.purchase);
      if (purchase) {
        const purchaseMismatch = validatePurchaseTransaction(
          purchase,
          transaction
        );
        if (purchaseMismatch) {
          await WebhookEvent.updateOne(
            { _id: webhookEvent._id },
            { $set: { status: "failed", processedAt: new Date() } }
          );
          return res.status(400).json({
            success: false,
            message: `Webhook payment and purchase details do not match: ${purchaseMismatch}`,
          });
        }
      }
      if (!purchase || ["refunded", "revoked"].includes(purchase.status)) {
        await Transaction.updateOne(
          { _id: transaction._id, status: "pending" },
          {
            $set: {
              status: "success",
              providerTransactionId: String(verified.id || ""),
              channel: verified.channel || null,
              gatewayResponse: verified.gateway_response || null,
              paidAt: verified.paid_at ? new Date(verified.paid_at) : new Date(),
              verifiedAt: new Date(),
              failureReason:
                "Payment completed after the purchase became unavailable; refund confirmation is required.",
            },
          }
        );
        await WebhookEvent.updateOne(
          { _id: webhookEvent._id },
          { $set: { status: "failed", processedAt: new Date() } }
        );
        return res.status(409).json({ success: false, message: "Purchase is no longer payable." });
      }

      transaction.status = "pending";
      const verifiedPurchase = await Purchase.findOneAndUpdate(
        { _id: purchase._id, status: "pending" },
        { $set: { status: "verified", verifiedAt: new Date(), paymentReference: reference } },
        { returnDocument: "after" }
      );
      if (!verifiedPurchase) {
        await WebhookEvent.updateOne(
          { _id: webhookEvent._id },
          { $set: { status: "failed", processedAt: new Date() } }
        );
        return res.status(409).json({
          success: false,
          message: "Purchase is no longer eligible for verification.",
        });
      }
      purchase = verifiedPurchase;

      const transactionUpdate = await Transaction.updateOne(
        { _id: transaction._id, status: { $in: ["pending", "success"] } },
        {
          $set: {
            status: "success",
            providerTransactionId: String(verified.id || ""),
            channel: verified.channel || null,
            gatewayResponse: verified.gateway_response || null,
            paidAt: verified.paid_at ? new Date(verified.paid_at) : new Date(),
            verifiedAt: new Date(),
          },
        }
      );
      if (transactionUpdate.modifiedCount !== 1) {
        const current = await Transaction.findById(transaction._id);
        if (!current || current.status !== "success") {
          await Purchase.updateOne(
            { _id: purchase._id, status: "verified", paymentReference: reference },
            { $set: { status: "pending", verifiedAt: null, paymentReference: null } }
          );
          await WebhookEvent.updateOne(
            { _id: webhookEvent._id },
            { $set: { status: "failed", processedAt: new Date() } }
          );
          return res.status(409).json({
            success: false,
            message: "Payment transaction status changed.",
          });
        }
      }
      transaction.status = "success";
      await recordVendorSaleEarning({
        purchaseId: purchase._id,
        transactionId: transaction._id,
      });
      await createOrFindAttributedSale({
        purchase,
        transaction,
        verifiedAt: transaction.verifiedAt || purchase.verifiedAt,
      });
    }

    if (eventName === "refund.processed") {
      if (!reference) {
        await WebhookEvent.updateOne(
          { _id: webhookEvent._id },
          { $set: { status: "failed", processedAt: new Date() } }
        );
        return res.status(400).json({ success: false, message: "Missing reference." });
      }

      const refundAmountMinor =
        Number.isSafeInteger(Number(data.amount))
          ? Number(data.amount)
          : null;
      if (refundAmountMinor === null || refundAmountMinor <= 0) {
        await WebhookEvent.updateOne(
          { _id: webhookEvent._id },
          { $set: { status: "failed", processedAt: new Date() } }
        );
        return res.status(400).json({
          success: false,
          message: "Valid refund amount is required.",
        });
      }

      const providerProcessedAt =
        data.refunded_at || data.processed_at || data.created_at;
      const processedAt = providerProcessedAt
        ? new Date(providerProcessedAt)
        : new Date();
      try {
        await processPaystackRefund({
          providerReference: reference,
          providerRefundReference: refundEventId,
          amountKobo: refundAmountMinor,
          currency: String(data.currency || "").toUpperCase(),
          processedAt,
        });
      } catch (error) {
        await WebhookEvent.updateOne(
          { _id: webhookEvent._id },
          { $set: { status: "failed", processedAt: new Date() } }
        );
        if (error instanceof RefundProcessingError) {
          return res.status(error.statusCode).json({
            success: false,
            message: error.message,
          });
        }
        throw error;
      }
    }

    await WebhookEvent.updateOne(
      { _id: webhookEvent._id },
      { $set: { status: "processed", processedAt: new Date() } }
    );
    return res.status(200).json({ success: true, processed: true });
  } catch {
    return res.status(500).json({ success: false, message: "Webhook processing failed." });
  }
};
