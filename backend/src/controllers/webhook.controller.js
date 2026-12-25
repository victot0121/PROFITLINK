import Purchase from "../models/purchase.model.js";
import Transaction from "../models/transaction.model.js";
import WebhookEvent from "../models/webhook-event.model.js";
import { verifyPaystackWebhookSignature, verifyPaystackTransaction } from "../services/paystack.service.js";
import { createOrFindAttributedSale, reverseAttributedSale } from "../services/attributed-sale.service.js";

const eventIdentifier = (event, data) =>
  `${event}:${data?.reference || data?.id || "unknown"}`;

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

  if (!["charge.success", "refund.processed"].includes(eventName)) {
    return res.status(200).json({ success: true, received: true });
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
      }
      throw error;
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
        Number(verified.amount) !== transaction.amount ||
        String(verified.currency).toUpperCase() !== transaction.currency.toUpperCase()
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
      if (!purchase || ["refunded", "revoked"].includes(purchase.status)) {
        await Transaction.updateOne(
          { _id: transaction._id },
          { $set: { status: "refunded", failureReason: "Purchase is no longer payable." } }
        );
        await WebhookEvent.updateOne(
          { _id: webhookEvent._id },
          { $set: { status: "failed", processedAt: new Date() } }
        );
        return res.status(409).json({ success: false, message: "Purchase is no longer payable." });
      }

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
      await createOrFindAttributedSale({
        purchase,
        transaction,
        verifiedAt: new Date(),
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

      const existingTransaction = await Transaction.findOne({
        providerReference: reference,
      });
      if (!existingTransaction) {
        await WebhookEvent.updateOne(
          { _id: webhookEvent._id },
          { $set: { status: "failed", processedAt: new Date() } }
        );
        return res.status(404).json({
          success: false,
          message: "Transaction not found.",
        });
      }

      const alreadyRefunded =
        Number(existingTransaction.refundedAmount || 0);
      const cumulativeRefund = alreadyRefunded + refundAmountMinor;
      if (cumulativeRefund > existingTransaction.amount) {
        await WebhookEvent.updateOne(
          { _id: webhookEvent._id },
          { $set: { status: "failed", processedAt: new Date() } }
        );
        return res.status(400).json({
          success: false,
          message: "Refund amount exceeds transaction amount.",
        });
      }

      const refundStatus =
        cumulativeRefund >= existingTransaction.amount
          ? "full"
          : "partial";

      const transaction = await Transaction.findOneAndUpdate(
        { providerReference: reference, status: { $ne: "refunded" } },
        {
          $set: {
            status: refundStatus === "full" ? "refunded" : "success",
            failureReason: "Paystack refund processed.",
            refundedAmount: cumulativeRefund,
            refundStatus,
          },
        },
        { returnDocument: "after" }
      );
      if (transaction) {
        await Purchase.updateOne(
          { _id: transaction.purchase, status: { $in: ["pending", "verified"] } },
          {
            $set: {
              status: refundStatus === "full" ? "refunded" : "verified",
              refundedAt: refundStatus === "full" ? new Date() : null,
              refundedAmount: cumulativeRefund,
              refundStatus,
            },
          }
        );
        if (refundStatus === "full") {
          await reverseAttributedSale(transaction.purchase, "refunded");
        }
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
