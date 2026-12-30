import mongoose from "mongoose";
import AdminAuditLog from "../models/adminAuditLog.model.js";
import Affiliate from "../models/affiliate.model.js";
import AttributedSale from "../models/attributedSale.model.js";
import CommissionLedger from "../models/commissionLedger.model.js";
import Product from "../models/product.model.js";
import Purchase from "../models/purchase.model.js";
import Transaction from "../models/transaction.model.js";
import User from "../models/user.model.js";
import Vendor from "../models/vendor.model.js";
import VendorEarning from "../models/vendorEarning.model.js";
import VendorSettlement from "../models/vendorSettlement.model.js";
import Withdrawal from "../models/withdrawal.model.js";
import RecoveryExposure from "../models/recoveryExposure.model.js";

const AFFILIATE_ROLES = ["main_affiliate", "sub_affiliate", "third_party_affiliate"];
const OPEN_PAYOUT_STATUSES = ["pending", "approved", "processing"];
const COMMISSION_LIABILITY_STATUSES = ["pending", "approved", "available", "processing"];
const paidTransactionStatuses = ["success", "refunded"];
const decimalSum = (field) => ({ $sum: { $toDecimal: `$${field}` } });
const amountString = (value) => (value == null ? "0" : value.toString());
const rangeMatch = (field, range) => {
  if (!range?.start && !range?.end) return {};
  const condition = {};
  if (range.start) condition.$gte = range.start;
  if (range.end) condition.$lt = range.end;
  return { [field]: condition };
};
const objectId = (value) =>
  value ? new mongoose.Types.ObjectId(value) : undefined;

const paidTransactionsPipeline = (range, filters = {}) => [
  {
    $match: {
      status: { $in: paidTransactionStatuses },
      ...rangeMatch("paidAt", range),
      ...(filters.vendorId ? { vendor: objectId(filters.vendorId) } : {}),
      ...(filters.productId ? { product: objectId(filters.productId) } : {}),
    },
  },
  { $sort: { verifiedAt: -1, paidAt: -1, createdAt: -1, _id: -1 } },
  {
    $group: {
      _id: "$purchase",
      transactionId: { $first: "$_id" },
      vendor: { $first: "$vendor" },
      product: { $first: "$product" },
      amount: { $first: "$amount" },
      currency: { $first: "$currency" },
      paidAt: { $first: "$paidAt" },
    },
  },
];

const byStatus = (rows) =>
  Object.fromEntries(rows.map((row) => [row._id, row.count]));

const currencyTotals = (rows) =>
  Object.fromEntries(
    rows.map((row) => [
      row._id,
      { count: row.count, amountMinor: amountString(row.amount) },
    ])
  );

export const getAdminDashboardReport = async () => {
  const [
    userRoles,
    userStatuses,
    vendorStatuses,
    affiliateStatuses,
    productStatuses,
    purchaseStatuses,
    transactionStatuses,
    attributedSaleStatuses,
    settlementSummary,
    withdrawalSummary,
    commissionSummary,
    paidPurchases,
    recentAudit,
    recentPayments,
  ] = await Promise.all([
    User.aggregate([{ $group: { _id: "$role", count: { $sum: 1 } } }]),
    User.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
    Vendor.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
    Affiliate.aggregate([
      { $group: { _id: { role: "$role", status: "$status" }, count: { $sum: 1 } } },
    ]),
    Product.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
    Purchase.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
    Transaction.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
    AttributedSale.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
    VendorSettlement.aggregate([
      { $match: { status: { $in: [...OPEN_PAYOUT_STATUSES, "paid"] } } },
      { $group: { _id: "$status", count: { $sum: 1 }, amount: decimalSum("amountKobo") } },
    ]),
    Withdrawal.aggregate([
      { $match: { status: { $in: [...OPEN_PAYOUT_STATUSES, "paid"] } } },
      { $group: { _id: "$status", count: { $sum: 1 }, amount: decimalSum("amountKobo") } },
    ]),
    CommissionLedger.aggregate([
      {
        $match: {
          beneficiaryRole: { $in: AFFILIATE_ROLES },
          status: { $in: COMMISSION_LIABILITY_STATUSES },
        },
      },
      { $group: { _id: "$status", count: { $sum: 1 }, amount: decimalSum("commissionAmount") } },
    ]),
    Transaction.aggregate([
      ...paidTransactionsPipeline(null),
      { $count: "count" },
    ]),
    AdminAuditLog.find()
      .sort({ createdAt: -1 })
      .limit(8)
      .select("action createdAt")
      .lean(),
    Transaction.find({ status: { $in: paidTransactionStatuses } })
      .sort({ paidAt: -1, createdAt: -1 })
      .limit(8)
      .select("status currency paidAt createdAt")
      .lean(),
  ]);

  const affiliateRoleStatusCounts = {};
  for (const row of affiliateStatuses) {
    affiliateRoleStatusCounts[row._id.role] ||= {};
    affiliateRoleStatusCounts[row._id.role][row._id.status] = row.count;
  }

  const settlementAmounts = Object.fromEntries(
    settlementSummary.map((row) => [
      row._id,
      { count: row.count, amountKobo: amountString(row.amount) },
    ])
  );
  const withdrawalAmounts = Object.fromEntries(
    withdrawalSummary.map((row) => [
      row._id,
      { count: row.count, amountKobo: amountString(row.amount) },
    ])
  );
  const commissions = Object.fromEntries(
    commissionSummary.map((row) => [
      row._id,
      { count: row.count, amountKobo: amountString(row.amount) },
    ])
  );
  const recentActivity = [
    ...recentAudit.map((item) => ({
      type: "admin_action",
      action: item.action,
      at: item.createdAt,
    })),
    ...recentPayments.map((item) => ({
      type: "payment",
      status: item.status,
      currency: item.currency,
      at: item.paidAt || item.createdAt,
    })),
  ]
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
    .slice(0, 10);

  return {
    users: {
      total: userRoles.reduce((sum, row) => sum + row.count, 0),
      byRole: byStatus(userRoles),
      byStatus: byStatus(userStatuses),
    },
    vendorProfilesByStatus: byStatus(vendorStatuses),
    affiliateProfilesByRoleAndStatus: affiliateRoleStatusCounts,
    products: {
      total: productStatuses.reduce((sum, row) => sum + row.count, 0),
      byStatus: byStatus(productStatuses),
      suspendedStatusSupported: false,
    },
    purchases: {
      total: purchaseStatuses.reduce((sum, row) => sum + row.count, 0),
      byStatus: byStatus(purchaseStatuses),
    },
    payments: {
      transactionAttemptsByStatus: byStatus(transactionStatuses),
      successfulPurchases: paidPurchases[0]?.count || 0,
    },
    vendorSettlements: settlementAmounts,
    affiliateWithdrawals: withdrawalAmounts,
    attributedSales: {
      total: attributedSaleStatuses.reduce((sum, row) => sum + row.count, 0),
      successful: attributedSaleStatuses.find((row) => row._id === "successful")?.count || 0,
      byStatus: byStatus(attributedSaleStatuses),
    },
    pendingAffiliateCommissions: commissions.pending || {
      count: 0,
      amountKobo: "0",
    },
    recentActivity,
  };
};

export const getAdminFinancialSummary = async (range) => {
  const [
    paidTotals,
    refunds,
    vendorEarnings,
    commissions,
    settlements,
    withdrawals,
  ] = await Promise.all([
    Transaction.aggregate([
      ...paidTransactionsPipeline(range),
      { $group: { _id: "$currency", count: { $sum: 1 }, amount: decimalSum("amount") } },
    ]),
    Transaction.aggregate([
      {
        $match: {
          status: { $in: paidTransactionStatuses },
          refundedAmount: { $gt: 0 },
          ...rangeMatch("updatedAt", range),
        },
      },
      { $sort: { updatedAt: -1, verifiedAt: -1, _id: -1 } },
      {
        $group: {
          _id: "$purchase",
          refundedAmount: { $first: "$refundedAmount" },
          currency: { $first: "$currency" },
        },
      },
      {
        $group: {
          _id: "$currency",
          count: { $sum: 1 },
          amount: decimalSum("refundedAmount"),
        },
      },
    ]),
    VendorEarning.aggregate([
      { $match: rangeMatch("createdAt", range) },
      {
        $group: {
          _id: "$kind",
          count: { $sum: 1 },
          amount: decimalSum("amountKobo"),
        },
      },
    ]),
    CommissionLedger.aggregate([
      { $match: rangeMatch("createdAt", range) },
      {
        $group: {
          _id: { role: "$beneficiaryRole", status: "$status" },
          count: { $sum: 1 },
          amount: decimalSum("commissionAmount"),
        },
      },
    ]),
    VendorSettlement.aggregate([
      { $match: rangeMatch("createdAt", range) },
      {
        $group: {
          _id: "$status",
          count: { $sum: 1 },
          amount: decimalSum("amountKobo"),
        },
      },
    ]),
    Withdrawal.aggregate([
      { $match: rangeMatch("createdAt", range) },
      {
        $group: {
          _id: "$status",
          count: { $sum: 1 },
          amount: decimalSum("amountKobo"),
        },
      },
    ]),
  ]);

  const earningTotals = Object.fromEntries(
    vendorEarnings.map((row) => [
      row._id,
      { count: row.count, amountKobo: amountString(row.amount) },
    ])
  );
  const commissionTotals = {};
  for (const row of commissions) {
    commissionTotals[row._id.role] ||= {};
    commissionTotals[row._id.role][row._id.status] = {
      count: row.count,
      amountKobo: amountString(row.amount),
    };
  }
  const payoutTotals = (rows) =>
    Object.fromEntries(
      rows.map((row) => [
        row._id,
        { count: row.count, amountKobo: amountString(row.amount) },
      ])
    );

  return {
    period: range,
    grossTransactionVolumeByCurrency: currencyTotals(paidTotals),
    successfulPaymentTotalsByCurrency: currencyTotals(paidTotals),
    cumulativeRefundsByCurrency: currencyTotals(refunds),
    vendorEarningsLedger: {
      saleGross: earningTotals.sale_gross || { count: 0, amountKobo: "0" },
      refundReversals: earningTotals.refund_reversal || { count: 0, amountKobo: "0" },
      netRecordedKobo:
        (
          BigInt(earningTotals.sale_gross?.amountKobo || "0") -
          BigInt(earningTotals.refund_reversal?.amountKobo || "0")
        ).toString(),
    },
    affiliateCommissionLedgerByRoleAndStatus: commissionTotals,
    vendorSettlementStatuses: payoutTotals(settlements),
    affiliateWithdrawalStatuses: payoutTotals(withdrawals),
    platformRevenue: {
      recognizedAmount: null,
      reason: "No platform revenue-recognition ledger or confirmed revenue rule is available.",
      recordedPlatformCommissionByStatus: commissionTotals.platform || {},
    },
    liabilityNotes: [
      "Settlement and withdrawal amounts are reserved portions of their underlying earning and commission ledgers; do not add them to ledger totals.",
      "Only paid transaction records are used for gross transaction volume; a purchase is counted once across payment attempts.",
      "Refund values are cumulative transaction snapshots grouped once per purchase, not refund-event totals.",
      "Currency totals use the amount's stored minor unit; NGN values are kobo.",
    ],
  };
};

const pageResult = async (Model, pipeline, { page, limit }) => {
  const [result] = await Model.aggregate([
    ...pipeline,
    {
      $facet: {
        rows: [{ $skip: (page - 1) * limit }, { $limit: limit }],
        total: [{ $count: "count" }],
      },
    },
  ]);
  return {
    rows: result?.rows || [],
    pagination: {
      page,
      limit,
      total: result?.total[0]?.count || 0,
      pages: Math.ceil((result?.total[0]?.count || 0) / limit),
    },
  };
};

const groupReportOrder = (sortBy, sortOrder, fallback) => ({
  [sortBy || fallback]: sortOrder === "asc" ? 1 : -1,
  _id: 1,
});

export const getAdminSalesReport = async (query) => {
  const entity = query.groupBy;
  const groupField = entity === "product" ? "$product" : "$vendor";
  const filter = {
    ...(query.vendorId ? { vendorId: query.vendorId } : {}),
    ...(query.productId ? { productId: query.productId } : {}),
  };
  const pipeline = [
    ...paidTransactionsPipeline(query.range, filter),
    {
      $group: {
        _id: { entity: groupField, currency: "$currency" },
        saleCount: { $sum: 1 },
        grossAmountMinor: decimalSum("amount"),
      },
    },
    {
      $lookup: {
        from: entity === "product" ? Product.collection.name : Vendor.collection.name,
        localField: "_id.entity",
        foreignField: "_id",
        as: "entity",
      },
    },
    { $unwind: { path: "$entity", preserveNullAndEmptyArrays: true } },
    {
      $project: {
        _id: 0,
        entityId: "$_id.entity",
        currency: "$_id.currency",
        name: entity === "product" ? "$entity.title" : "$entity.businessName",
        status: "$entity.status",
        saleCount: 1,
        grossAmountMinor: 1,
      },
    },
    {
      $sort: groupReportOrder(
        query.sortBy === "grossAmountMinor" ? "grossAmountMinor" : query.sortBy === "count" ? "saleCount" : null,
        query.sortOrder,
        "grossAmountMinor"
      ),
    },
    {
      $facet: {
        rows: [{ $skip: query.skip }, { $limit: query.limit }],
        total: [{ $count: "count" }],
      },
    },
  ];
  const [result] = await Transaction.aggregate(pipeline);
  const total = result?.total[0]?.count || 0;
  return {
    groupBy: entity,
    rows: (result?.rows || []).map((row) => ({
      ...row,
      grossAmountMinor: amountString(row.grossAmountMinor),
    })),
    pagination: { page: query.page, limit: query.limit, total, pages: Math.ceil(total / query.limit) },
  };
};

export const getAdminVendorPerformanceReport = async (query) => {
  const pipeline = [
    ...paidTransactionsPipeline(query.range, {
      ...(query.vendorId ? { vendorId: query.vendorId } : {}),
    }),
    { $match: { currency: "NGN" } },
    {
      $lookup: {
        from: VendorEarning.collection.name,
        let: { transactionId: "$transactionId" },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ["$transaction", "$$transactionId"] },
                  { $in: ["$kind", ["sale_gross", "refund_reversal"]] },
                ],
              },
            },
          },
          {
            $group: {
              _id: null,
              saleGrossKobo: {
                $sum: {
                  $cond: [
                    { $eq: ["$kind", "sale_gross"] },
                    { $toDecimal: "$amountKobo" },
                    mongoose.Types.Decimal128.fromString("0"),
                  ],
                },
              },
              refundReversalKobo: {
                $sum: {
                  $cond: [
                    { $eq: ["$kind", "refund_reversal"] },
                    { $toDecimal: "$amountKobo" },
                    mongoose.Types.Decimal128.fromString("0"),
                  ],
                },
              },
            },
          },
        ],
        as: "earning",
      },
    },
    {
      $set: {
        earning: {
          $ifNull: [
            { $arrayElemAt: ["$earning", 0] },
            {
              saleGrossKobo: mongoose.Types.Decimal128.fromString("0"),
              refundReversalKobo: mongoose.Types.Decimal128.fromString("0"),
            },
          ],
        },
      },
    },
    {
      $group: {
        _id: "$vendor",
        saleCount: { $sum: 1 },
        saleGrossKobo: { $sum: "$earning.saleGrossKobo" },
        refundReversalKobo: { $sum: "$earning.refundReversalKobo" },
      },
    },
    {
      $lookup: {
        from: Vendor.collection.name,
        localField: "_id",
        foreignField: "_id",
        as: "vendor",
      },
    },
    { $unwind: { path: "$vendor", preserveNullAndEmptyArrays: true } },
    {
      $project: {
        _id: 0,
        vendorId: "$_id",
        businessName: "$vendor.businessName",
        vendorStatus: "$vendor.status",
        saleCount: 1,
        saleGrossKobo: 1,
        refundReversalKobo: 1,
        netRecordedKobo: { $subtract: ["$saleGrossKobo", "$refundReversalKobo"] },
      },
    },
    { $sort: groupReportOrder(query.sortBy === "count" ? "saleCount" : null, query.sortOrder, "saleGrossKobo") },
  ];
  const result = await pageResult(Transaction, pipeline, query);
  return {
    ...result,
    rows: result.rows.map((row) => ({
      ...row,
      saleGrossKobo: amountString(row.saleGrossKobo),
      refundReversalKobo: amountString(row.refundReversalKobo),
      netRecordedKobo: amountString(row.netRecordedKobo),
    })),
  };
};

export const getAdminAffiliatePerformanceReport = async (query) => {
  const match = {
    status: { $in: ["successful", "refunded"] },
    ...rangeMatch("verifiedAt", query.range),
    ...(query.affiliateId ? { affiliate: objectId(query.affiliateId) } : {}),
  };
  const pipeline = [
    { $match: match },
    {
      $group: {
        _id: "$affiliate",
        attributedSales: { $sum: 1 },
        successfulSales: { $sum: { $cond: [{ $eq: ["$status", "successful"] }, 1, 0] } },
        refundedSales: { $sum: { $cond: [{ $eq: ["$status", "refunded"] }, 1, 0] } },
      },
    },
    {
      $lookup: {
        from: Affiliate.collection.name,
        localField: "_id",
        foreignField: "_id",
        as: "affiliate",
      },
    },
    { $unwind: { path: "$affiliate", preserveNullAndEmptyArrays: true } },
    {
      $project: {
        _id: 0,
        affiliateId: "$_id",
        role: "$affiliate.role",
        status: "$affiliate.status",
        attributedSales: 1,
        successfulSales: 1,
        refundedSales: 1,
      },
    },
    { $sort: groupReportOrder(query.sortBy === "count" ? "successfulSales" : null, query.sortOrder, "successfulSales") },
    {
      $facet: {
        rows: [{ $skip: query.skip }, { $limit: query.limit }],
        total: [{ $count: "count" }],
      },
    },
  ];
  const [result] = await AttributedSale.aggregate(pipeline);
  const total = result?.total[0]?.count || 0;
  return {
    rows: result?.rows || [],
    pagination: { page: query.page, limit: query.limit, total, pages: Math.ceil(total / query.limit) },
    note: "Sales are counted from attributed-sale records; amounts are not converted from major units. Commission kobo amounts are reported separately in financial-summary.",
  };
};

export const getAdminProductPerformanceReport = async (query) =>
  getAdminSalesReport({ ...query, groupBy: "product" });

export const getAdminPaymentRefundReport = async (query) => {
  const match = {
    ...rangeMatch("createdAt", query.range),
    ...(query.status ? { status: query.status } : {}),
  };
  const [paymentStatuses, refundTotals, recent] = await Promise.all([
    Transaction.aggregate([
      { $match: match },
      {
        $group: {
          _id: { status: "$status", currency: "$currency" },
          count: { $sum: 1 },
          amountMinor: decimalSum("amount"),
        },
      },
    ]),
    Transaction.aggregate([
      {
        $match: {
          ...rangeMatch("updatedAt", query.range),
          ...(query.status ? { status: query.status } : {}),
          refundedAmount: { $gt: 0 },
        },
      },
      { $sort: { updatedAt: -1, verifiedAt: -1, _id: -1 } },
      {
        $group: {
          _id: "$purchase",
          refundedAmount: { $first: "$refundedAmount" },
          currency: { $first: "$currency" },
        },
      },
      {
        $group: {
          _id: "$currency",
          purchases: { $sum: 1 },
          amountMinor: decimalSum("refundedAmount"),
        },
      },
    ]),
    Transaction.find(match)
      .sort({ createdAt: query.sortOrder === "asc" ? 1 : -1 })
      .skip(query.skip)
      .limit(query.limit)
      .select("status currency amount refundedAmount refundStatus paidAt createdAt")
      .lean(),
  ]);
  const total = await Transaction.countDocuments(match);
  return {
    attemptsByStatusAndCurrency: paymentStatuses.map((row) => ({
      status: row._id.status,
      currency: row._id.currency,
      count: row.count,
      amountMinor: amountString(row.amountMinor),
    })),
    cumulativeRefundsByCurrency: refundTotals.map((row) => ({
      currency: row._id,
      distinctPurchases: row.purchases,
      amountMinor: amountString(row.amountMinor),
    })),
    rows: recent,
    pagination: { page: query.page, limit: query.limit, total, pages: Math.ceil(total / query.limit) },
  };
};

export const getAdminCommissionWithdrawalReport = async (query) => {
  const [
    commissionRows,
    withdrawalRows,
    commissionEntries,
    withdrawalEntries,
    commissionCount,
    withdrawalCount,
  ] =
    await Promise.all([
      CommissionLedger.aggregate([
        {
          $match: {
            ...rangeMatch("createdAt", query.range),
            ...(query.status ? { status: query.status } : {}),
          },
        },
        {
          $group: {
            _id: { role: "$beneficiaryRole", status: "$status" },
            count: { $sum: 1 },
            amountKobo: decimalSum("commissionAmount"),
          },
        },
      ]),
      Withdrawal.aggregate([
        { $match: { ...rangeMatch("createdAt", query.range), ...(query.status ? { status: query.status } : {}) } },
        { $group: { _id: "$status", count: { $sum: 1 }, amountKobo: decimalSum("amountKobo") } },
      ]),
      CommissionLedger.find({
        ...rangeMatch("createdAt", query.range),
        ...(query.status ? { status: query.status } : {}),
      })
        .sort({ createdAt: query.sortOrder === "asc" ? 1 : -1 })
        .skip(query.skip)
        .limit(query.limit)
        .select("beneficiaryRole status commissionAmount currency createdAt")
        .lean(),
      Withdrawal.find({
        ...rangeMatch("createdAt", query.range),
        ...(query.status ? { status: query.status } : {}),
      })
        .sort({ createdAt: query.sortOrder === "asc" ? 1 : -1 })
        .skip(query.skip)
        .limit(query.limit)
        .select("status amountKobo currency createdAt approvedAt paidAt failedAt")
        .lean(),
      Withdrawal.countDocuments({
        ...rangeMatch("createdAt", query.range),
        ...(query.status ? { status: query.status } : {}),
      }),
      CommissionLedger.countDocuments({
        ...rangeMatch("createdAt", query.range),
        ...(query.status ? { status: query.status } : {}),
      }),
    ]);
  return {
    commissionLedgerByRoleAndStatus: commissionRows.map((row) => ({
      role: row._id.role,
      status: row._id.status,
      count: row.count,
      amountKobo: amountString(row.amountKobo),
    })),
    withdrawalStatuses: withdrawalRows.map((row) => ({
      status: row._id,
      count: row.count,
      amountKobo: amountString(row.amountKobo),
    })),
    commissions: {
      rows: commissionEntries.map((row) => ({ ...row, commissionAmount: amountString(row.commissionAmount) })),
      pagination: {
        page: query.page,
        limit: query.limit,
        total: commissionCount,
        pages: Math.ceil(commissionCount / query.limit),
      },
    },
    withdrawals: {
      rows: withdrawalEntries.map((row) => ({ ...row, amountKobo: amountString(row.amountKobo) })),
      pagination: {
        page: query.page,
        limit: query.limit,
        total: withdrawalCount,
        pages: Math.ceil(withdrawalCount / query.limit),
      },
    },
    note: "An affiliate withdrawal reserves commission ledger funds; commission and withdrawal totals overlap and must not be added together.",
  };
};

export const getAdminVendorSettlementReport = async (query) => {
  const match = {
    ...rangeMatch("createdAt", query.range),
    ...(query.status ? { status: query.status } : {}),
    ...(query.vendorId ? { vendor: objectId(query.vendorId) } : {}),
  };
  const [summary, rows, total] = await Promise.all([
    VendorSettlement.aggregate([
      { $match: match },
      { $group: { _id: "$status", count: { $sum: 1 }, amountKobo: decimalSum("amountKobo") } },
    ]),
    VendorSettlement.find(match)
      .sort({
        [query.sortBy === "amountKobo"
          ? "amountKobo"
          : query.sortBy === "status"
            ? "status"
            : "createdAt"]: query.sortOrder === "asc" ? 1 : -1,
        _id: 1,
      })
      .skip(query.skip)
      .limit(query.limit)
      .select("vendor reference amountKobo currency status createdAt approvedAt processingAt paidAt failedAt")
      .populate("vendor", "businessName")
      .lean(),
    VendorSettlement.countDocuments(match),
  ]);
  return {
    statuses: summary.map((row) => ({
      status: row._id,
      count: row.count,
      amountKobo: amountString(row.amountKobo),
    })),
    rows: rows.map((row) => ({ ...row, amountKobo: amountString(row.amountKobo) })),
    pagination: { page: query.page, limit: query.limit, total, pages: Math.ceil(total / query.limit) },
  };
};

export const getAdminReconciliationReport = async (range) => {
  const paid = {
    status: { $in: paidTransactionStatuses },
    currency: "NGN",
    ...rangeMatch("paidAt", range),
  };
  const [
    duplicateGroups,
    vendorEarningChecks,
    missingAttributions,
    missingCommissionLedgers,
    refundCommissionMismatches,
    withdrawalReservationMismatches,
    settlementReservationMismatches,
    payoutRecoveryMismatches,
  ] = await Promise.all([
    Transaction.aggregate([
      { $match: paid },
      {
        $group: {
          _id: "$purchase",
          count: { $sum: 1 },
          transactionIds: { $push: "$_id" },
        },
      },
      { $match: { count: { $gt: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 100 },
    ]),
    Transaction.aggregate([
      { $match: paid },
      { $sort: { verifiedAt: -1, paidAt: -1, _id: -1 } },
      {
        $group: {
          _id: "$purchase",
          transactionId: { $first: "$_id" },
          amount: { $first: "$amount" },
        },
      },
      {
        $lookup: {
          from: VendorEarning.collection.name,
          let: { transactionId: "$transactionId" },
          pipeline: [
            {
              $match: {
                $expr: { $and: [{ $eq: ["$transaction", "$$transactionId"] }, { $eq: ["$kind", "sale_gross"] }] },
              },
            },
            { $group: { _id: null, amountKobo: decimalSum("amountKobo"), count: { $sum: 1 } } },
          ],
          as: "earning",
        },
      },
      {
        $set: {
          recorded: { $ifNull: [{ $arrayElemAt: ["$earning.amountKobo", 0] }, mongoose.Types.Decimal128.fromString("0")] },
          earningCount: { $ifNull: [{ $arrayElemAt: ["$earning.count", 0] }, 0] },
          expected: { $toDecimal: "$amount" },
        },
      },
      {
        $match: {
          $expr: { $or: [{ $ne: ["$recorded", "$expected"] }, { $ne: ["$earningCount", 1] }] },
        },
      },
      { $sort: { _id: 1 } },
      { $limit: 100 },
      {
        $project: {
          _id: 0,
          purchaseId: "$_id",
          transactionId: 1,
          expectedVendorEarningKobo: { $toString: "$expected" },
          recordedVendorEarningKobo: { $toString: "$recorded" },
          earningEntryCount: "$earningCount",
        },
      },
    ]),
    Purchase.aggregate([
      {
        $match: {
          status: { $in: ["verified", "refunded"] },
          "attribution.affiliate": { $ne: null },
          ...rangeMatch("verifiedAt", range),
        },
      },
      {
        $lookup: {
          from: AttributedSale.collection.name,
          localField: "_id",
          foreignField: "purchase",
          as: "attributedSale",
        },
      },
      { $match: { attributedSale: { $eq: [] } } },
      { $sort: { verifiedAt: -1, _id: 1 } },
      { $limit: 100 },
      { $project: { _id: 1 } },
    ]),
    AttributedSale.aggregate([
      { $match: { status: "successful" } },
      {
        $lookup: {
          from: CommissionLedger.collection.name,
          localField: "_id",
          foreignField: "attributedSale",
          as: "ledger",
        },
      },
      { $match: { ledger: { $eq: [] } } },
      { $sort: { verifiedAt: -1, _id: 1 } },
      { $limit: 100 },
      { $project: { _id: 1, purchase: 1 } },
    ]),
    Purchase.aggregate([
      { $match: { status: "refunded", refundStatus: "full" } },
      {
        $lookup: {
          from: AttributedSale.collection.name,
          localField: "_id",
          foreignField: "purchase",
          as: "attributedSale",
        },
      },
      { $unwind: "$attributedSale" },
      {
        $lookup: {
          from: CommissionLedger.collection.name,
          localField: "attributedSale._id",
          foreignField: "attributedSale",
          as: "ledger",
        },
      },
      {
        $match: {
          "ledger.0": { $exists: true },
          ledger: { $elemMatch: { status: { $ne: "reversed" } } },
        },
      },
      { $sort: { refundedAt: -1, _id: 1 } },
      { $limit: 100 },
      { $project: { _id: 1, ledgerStatuses: "$ledger.status" } },
    ]),
    Withdrawal.aggregate([
      { $match: { status: { $in: OPEN_PAYOUT_STATUSES } } },
      { $unwind: "$allocations" },
      {
        $group: {
          _id: "$_id",
          amountKobo: { $first: "$amountKobo" },
          allocatedKobo: { $sum: "$allocations.amountKobo" },
        },
      },
      { $match: { $expr: { $ne: ["$allocatedKobo", "$amountKobo"] } } },
      { $limit: 100 },
      {
        $project: {
          _id: 1,
          amountKobo: 1,
          allocatedKobo: 1,
        },
      },
    ]),
    VendorSettlement.aggregate([
      { $match: { status: { $in: OPEN_PAYOUT_STATUSES } } },
      { $unwind: "$allocations" },
      {
        $group: {
          _id: "$_id",
          amountKobo: { $first: "$amountKobo" },
          allocatedKobo: { $sum: "$allocations.amountKobo" },
        },
      },
      { $match: { $expr: { $ne: ["$allocatedKobo", "$amountKobo"] } } },
      { $limit: 100 },
      {
        $project: {
          _id: 1,
          amountKobo: 1,
          allocatedKobo: 1,
        },
      },
    ]),
    RecoveryExposure.aggregate([
      {
        $match: {
          $expr: { $lt: ["$exposureKobo", "$recoveredKobo"] },
        },
      },
      { $sort: { updatedAt: -1, _id: 1 } },
      { $limit: 100 },
      {
        $project: {
          _id: 1,
          payoutType: 1,
          payout: 1,
          exposureKobo: 1,
          recoveredKobo: 1,
          status: 1,
        },
      },
    ]),
  ]);
  return {
    scope: "Read-only; no financial records are repaired or changed.",
    checks: {
      duplicateSuccessfulPaymentAttempts: {
        groups: duplicateGroups.length,
        rows: duplicateGroups.map((row) => ({
          purchaseId: row._id,
          attemptCount: row.count,
          transactionIds: row.transactionIds,
        })),
        truncated: duplicateGroups.length === 100,
      },
      vendorEarningLedgerMismatches: {
        rows: vendorEarningChecks,
        truncated: vendorEarningChecks.length === 100,
      },
      missingAttributedSaleRecords: {
        rows: missingAttributions.map((row) => ({ purchaseId: row._id })),
        truncated: missingAttributions.length === 100,
      },
      missingCommissionLedgerRecords: {
        rows: missingCommissionLedgers.map((row) => ({
          attributedSaleId: row._id,
          purchaseId: row.purchase,
        })),
        truncated: missingCommissionLedgers.length === 100,
      },
      fullRefundCommissionReversalMismatches: {
        rows: refundCommissionMismatches.map((row) => ({
          purchaseId: row._id,
          ledgerStatuses: row.ledgerStatuses,
        })),
        truncated: refundCommissionMismatches.length === 100,
      },
      withdrawalReservationMismatches: {
        rows: withdrawalReservationMismatches,
        truncated: withdrawalReservationMismatches.length === 100,
      },
      vendorSettlementReservationMismatches: {
        rows: settlementReservationMismatches,
        truncated: settlementReservationMismatches.length === 100,
      },
      payoutRecoveryMismatches: {
        rows: payoutRecoveryMismatches,
        truncated: payoutRecoveryMismatches.length === 100,
      },
    },
    caveats: [
      "Duplicate payment-attempt groups are reported, but sales summaries count a purchase only once.",
      "Vendor earning comparisons use the canonical latest successful transaction per purchase and NGN kobo values.",
      "The attribution check uses verified/refunded purchases with a recorded affiliate attribution; commission eligibility and rules are not inferred.",
      "Commission, payout reservation and recovery checks are read-only discrepancy indicators; they do not infer unresolved business policy or repair records.",
    ],
  };
};
