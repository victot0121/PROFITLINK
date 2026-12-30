import mongoose from "mongoose";
import Purchase from "../models/purchase.model.js";
import Product from "../models/product.model.js";
import Transaction from "../models/transaction.model.js";
import { initializePaymentSchema } from "../validators/payment.validator.js";
import {
  createPaymentReference,
  initializePaystackTransaction,
  verifyPaystackTransaction,
} from "../services/paystack.service.js";
import {
  createOrFindAttributedSale,
} from "../services/attributed-sale.service.js";
import { recordVendorSaleEarning } from "../services/vendor-settlement.service.js";
import { amountToKobo } from "../utils/financial-amount.js";
import { getFinancialCurrency } from "../config/financial-currency.js";
import {
  validatePurchaseTransaction,
} from "../services/payment-validation.service.js";

const parsePagination = (query) => {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 20));
  return { page, limit, skip: (page - 1) * limit };
};

const transactionResponse = (transaction) => ({
  id: transaction._id,
  providerReference: transaction.providerReference,
  status: transaction.status,
  amount: transaction.amount,
  currency: transaction.currency,
  channel: transaction.channel,
  paidAt: transaction.paidAt,
  verifiedAt: transaction.verifiedAt,
  createdAt: transaction.createdAt,
});

export const initializePayment = async (req, res, next) => {
  try {
    const parsed = initializePaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid payment details.",
        errors: parsed.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    const currency = getFinancialCurrency();
    if (!currency) {
      return res.status(503).json({
        success: false,
        message: "Purchase and payment currency configuration is invalid.",
      });
    }

    if (!mongoose.isValidObjectId(parsed.data.purchaseId)) {
      return res.status(400).json({ success: false, message: "Invalid purchase ID." });
    }

    const purchase = await Purchase.findOne({
      _id: parsed.data.purchaseId,
      customer: req.user._id,
      status: "pending",
    });
    if (!purchase) {
      return res.status(404).json({ success: false, message: "Pending purchase not found." });
    }
    if (purchase.currency !== currency) {
      return res.status(409).json({
        success: false,
        message: "Purchase currency does not match the configured payment currency.",
      });
    }

    const product = await Product.findOne({
      _id: purchase.product,
      status: "approved",
      vendor: purchase.vendor,
    }).select("_id");
    if (!product) {
      return res.status(404).json({ success: false, message: "Approved product not found." });
    }

    const active = await Transaction.findOne({
      purchase: purchase._id,
      status: "pending",
    });
    if (active) {
      return res.status(409).json({
        success: false,
        message: "An active payment transaction already exists.",
        data: { transaction: transactionResponse(active) },
      });
    }

    if (!process.env.PAYSTACK_SECRET_KEY?.trim()) {
      return res.status(503).json({ success: false, message: "Paystack is not configured." });
    }

    const reference = createPaymentReference();
    let amount;
    try {
      amount = amountToKobo(purchase.amount);
      if (amount <= 0) throw new Error("Invalid purchase amount.");
    } catch {
      return res.status(400).json({ success: false, message: "Invalid purchase amount." });
    }

    let transaction;
    try {
      transaction = await Transaction.create({
        customer: req.user._id,
        purchase: purchase._id,
        product: product._id,
        vendor: purchase.vendor,
        provider: "paystack",
        providerReference: reference,
        amount,
        currency,
        status: "pending",
      });
    } catch (error) {
      if (error?.code === 11000) {
        return res.status(409).json({ success: false, message: "A payment transaction already exists." });
      }
      throw error;
    }

    try {
      const initialized = await initializePaystackTransaction({
        email: req.user.email,
        amount,
        currency,
        reference,
        callbackUrl: process.env.PAYSTACK_CALLBACK_URL?.trim() || null,
      });
      transaction.authorizationUrl = initialized.authorizationUrl;
      transaction.accessCode = initialized.accessCode;
      await transaction.save();

      return res.status(201).json({
        success: true,
        data: {
          authorizationUrl: initialized.authorizationUrl,
          reference,
          status: "pending",
        },
      });
    } catch {
      const transactionUpdate = await Transaction.updateOne(
        { _id: transaction._id, status: "pending" },
        { $set: { status: "failed", failureReason: "Paystack initialization failed." } }
      );
      return res.status(502).json({ success: false, message: "Payment initialization failed." });
    }
  } catch (error) {
    next(error);
  }
};

const validateVerifiedPayment = (data, transaction) => {
  if (!data || data.status !== "success") return "Payment was not successful.";
  if (data.reference !== transaction.providerReference) return "Payment reference mismatch.";
  if (
    !Number.isSafeInteger(Number(data.amount)) ||
    Number(data.amount) !== transaction.amount
  ) return "Payment amount mismatch.";
  if (
    String(data.currency).trim().toUpperCase() !== "NGN" ||
    String(data.currency).trim().toUpperCase() !== transaction.currency.toUpperCase()
  ) {
    return "Payment currency mismatch.";
  }
  return null;
};

export const verifyPayment = async (req, res, next) => {
  try {
    const reference = String(req.params.reference || "").trim();
    if (!reference || reference.length > 255) {
      return res.status(400).json({ success: false, message: "Invalid payment reference." });
    }

    const transaction = await Transaction.findOne({
      providerReference: reference,
      customer: req.user._id,
    });
    if (!transaction) {
      return res.status(404).json({ success: false, message: "Payment transaction not found." });
    }
    if (transaction.status === "success") {
      let purchase = await Purchase.findById(transaction.purchase);
      if (!purchase || ["refunded", "revoked"].includes(purchase.status)) {
        return res.status(409).json({
          success: false,
          message: "Purchase is no longer payable.",
        });
      }
      const integrityMismatch = validatePurchaseTransaction(purchase, transaction);
      if (integrityMismatch) {
        return res.status(409).json({
          success: false,
          message: `Payment integrity check failed: ${integrityMismatch}`,
        });
      }
      if (purchase.status === "pending") {
        purchase = await Purchase.findOneAndUpdate(
          { _id: purchase._id, status: "pending" },
          {
            $set: {
              status: "verified",
              verifiedAt: new Date(),
              paymentReference: transaction.providerReference,
            },
          },
          { returnDocument: "after" }
        );
      }
      if (purchase?.status === "verified") {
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
      return res.status(200).json({
        success: true,
        data: { transaction: transactionResponse(transaction) },
      });
    }
    if (["failed", "abandoned", "refunded"].includes(transaction.status)) {
      return res.status(409).json({ success: false, message: "This payment cannot be verified." });
    }

    let verified;
    try {
      verified = await verifyPaystackTransaction(reference);
    } catch {
      return res.status(502).json({ success: false, message: "Unable to verify payment with Paystack." });
    }

    const mismatch = validateVerifiedPayment(verified, transaction);
    if (mismatch) {
      const transactionUpdate = await Transaction.updateOne(
        { _id: transaction._id, status: "pending" },
        { $set: { status: "failed", failureReason: mismatch } }
      );
      return res.status(400).json({ success: false, message: mismatch });
    }

    let purchase = await Purchase.findById(transaction.purchase);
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
      return res.status(409).json({ success: false, message: "Purchase is no longer payable." });
    }
    const integrityMismatch = validatePurchaseTransaction(purchase, transaction);
    if (integrityMismatch) {
      return res.status(409).json({
        success: false,
        message: `Payment integrity check failed: ${integrityMismatch}`,
      });
    }

    const verifiedPurchase = await Purchase.findOneAndUpdate(
      { _id: purchase._id, status: "pending" },
      { $set: { status: "verified", verifiedAt: new Date(), paymentReference: reference } },
      { returnDocument: "after" }
    );
    if (!verifiedPurchase) {
      return res.status(409).json({
        success: false,
        message: "Purchase is no longer eligible for verification.",
      });
    }
    purchase = verifiedPurchase;

    const transactionUpdate = await Transaction.updateOne(
      { _id: transaction._id, status: "pending" },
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
        return res.status(409).json({
          success: false,
          message: "Payment transaction status changed.",
        });
      }
    }

    const updated = await Transaction.findById(transaction._id);
    await recordVendorSaleEarning({
      purchaseId: purchase._id,
      transactionId: updated._id,
    });
    await createOrFindAttributedSale({
      purchase,
      transaction: updated,
      verifiedAt: updated.verifiedAt || purchase.verifiedAt,
    });
    return res.status(200).json({
      success: true,
      data: { transaction: transactionResponse(updated) },
    });
  } catch (error) {
    next(error);
  }
};

export const getMyPayments = async (req, res, next) => {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const [transactions, total] = await Promise.all([
      Transaction.find({ customer: req.user._id })
        .populate("purchase", "status amount currency")
        .populate("product", "title slug status")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .select("-authorizationUrl -accessCode -gatewayResponse"),
      Transaction.countDocuments({ customer: req.user._id }),
    ]);
    return res.status(200).json({
      success: true,
      data: {
        transactions,
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getPaymentById = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid transaction ID." });
    }
    const transaction = await Transaction.findById(req.params.id)
      .populate("purchase", "status amount currency")
      .populate("product", "title slug status")
      .select("-authorizationUrl -accessCode");
    if (!transaction) {
      return res.status(404).json({ success: false, message: "Transaction not found." });
    }
    if (
      String(transaction.customer) !== String(req.user._id) &&
      req.user.role !== "admin"
    ) {
      return res.status(403).json({ success: false, message: "Access denied." });
    }
    return res.status(200).json({ success: true, data: { transaction } });
  } catch (error) {
    next(error);
  }
};

export const getAdminTransactions = async (req, res, next) => {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const filter = {};
    if (
      ["pending", "success", "failed", "abandoned", "refunded"].includes(
        req.query.status
      )
    ) {
      filter.status = req.query.status;
    }
    if (req.query.reference) {
      filter.providerReference = req.query.reference.trim();
    }
    if (req.query.from || req.query.to) {
      filter.createdAt = {};
      if (req.query.from) {
        const from = new Date(req.query.from);
        if (!Number.isNaN(from.getTime())) filter.createdAt.$gte = from;
      }
      if (req.query.to) {
        const to = new Date(req.query.to);
        if (!Number.isNaN(to.getTime())) filter.createdAt.$lte = to;
      }
    }

    const [transactions, total] = await Promise.all([
      Transaction.find(filter)
        .populate("customer", "firstName lastName email")
        .populate("product", "title slug")
        .populate("vendor", "businessName")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .select("-authorizationUrl -accessCode -gatewayResponse"),
      Transaction.countDocuments(filter),
    ]);
    return res.status(200).json({
      success: true,
      data: {
        transactions,
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getAdminTransactionById = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid transaction ID." });
    }
    const transaction = await Transaction.findById(req.params.id)
      .populate("customer", "firstName lastName email")
      .populate("product", "title slug")
      .populate("vendor", "businessName")
      .select("-authorizationUrl -accessCode");
    if (!transaction) {
      return res.status(404).json({ success: false, message: "Transaction not found." });
    }
    return res.status(200).json({ success: true, data: { transaction } });
  } catch (error) {
    next(error);
  }
};
