import {
  getAdminAffiliatePerformanceReport as affiliatePerformanceReport,
  getAdminCommissionWithdrawalReport as commissionWithdrawalReport,
  getAdminDashboardReport,
  getAdminFinancialSummary,
  getAdminPaymentRefundReport as paymentRefundReport,
  getAdminProductPerformanceReport as productPerformanceReport,
  getAdminReconciliationReport as reconciliationReport,
  getAdminSalesReport as salesReport,
  getAdminVendorPerformanceReport as vendorPerformanceReport,
  getAdminVendorSettlementReport as vendorSettlementReport,
} from "../services/admin-reporting.service.js";
import { resolveAdminReportQuery } from "../validators/admin-reporting.validator.js";

const validationResponse = (res, error) =>
  res.status(400).json({
    success: false,
    message: "Invalid report query.",
    errors: error.issues.map((issue) => ({
      field: issue.path.join("."),
      message: issue.message,
    })),
  });

const reportHandler = (getReport, { keys = [], statuses, sortFields } = {}) => async (req, res, next) => {
  const allowedKeys = new Set([
    "period",
    "startDate",
    "endDate",
    ...keys,
  ]);
  const unsupported = Object.keys(req.query).filter((key) => !allowedKeys.has(key));
  if (unsupported.length) {
    return res.status(400).json({
      success: false,
      message: "Invalid report query.",
      errors: unsupported.map((field) => ({
        field,
        message: "This filter is not supported by the requested report.",
      })),
    });
  }
  const parsed = resolveAdminReportQuery(req.query);
  if (parsed.error) return validationResponse(res, parsed.error);
  if (parsed.data.status && statuses && !statuses.includes(parsed.data.status)) {
    return res.status(400).json({
      success: false,
      message: "Invalid report query.",
      errors: [{
        field: "status",
        message: "This status is not supported by the requested report.",
      }],
    });
  }
  if (parsed.data.sortBy && sortFields && !sortFields.includes(parsed.data.sortBy)) {
    return res.status(400).json({
      success: false,
      message: "Invalid report query.",
      errors: [{
        field: "sortBy",
        message: "This sort field is not supported by the requested report.",
      }],
    });
  }
  try {
    const data = await getReport(parsed.data);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
};

export const getAdminDashboard = async (req, res, next) => {
  try {
    const data = await getAdminDashboardReport();
    return res.status(200).json({
      success: true,
      message: "Admin dashboard",
      user: {
        id: req.user._id,
        firstName: req.user.firstName,
        lastName: req.user.lastName,
        email: req.user.email,
        role: req.user.role,
        status: req.user.status,
      },
      data,
    });
  } catch (error) {
    return next(error);
  }
};

export const getAdminFinancialSummaryReport = reportHandler(({ range }) =>
  getAdminFinancialSummary(range)
);
export const getAdminSalesPerformanceReport = reportHandler(salesReport, {
  keys: ["page", "limit", "sortBy", "sortOrder", "groupBy", "vendorId", "productId"],
  sortFields: ["count", "grossAmountMinor"],
});
export const getAdminVendorPerformanceReport = reportHandler(vendorPerformanceReport, {
  keys: ["page", "limit", "sortBy", "sortOrder", "vendorId"],
  sortFields: ["count", "saleGrossKobo"],
});
export const getAdminAffiliatePerformanceReport = reportHandler(affiliatePerformanceReport, {
  keys: ["page", "limit", "sortBy", "sortOrder", "affiliateId"],
  sortFields: ["count"],
});
export const getAdminProductPerformanceReport = reportHandler(productPerformanceReport, {
  keys: ["page", "limit", "sortBy", "sortOrder", "productId"],
  sortFields: ["count", "grossAmountMinor"],
});
export const getAdminPaymentRefundReport = reportHandler(paymentRefundReport, {
  keys: ["page", "limit", "sortOrder", "status"],
  statuses: ["pending", "success", "failed", "abandoned", "refunded"],
});
export const getAdminCommissionWithdrawalReport = reportHandler(commissionWithdrawalReport, {
  keys: ["page", "limit", "sortOrder", "status"],
  statuses: ["pending", "approved", "available", "processing", "paid", "reversed", "cancelled", "failed"],
});
export const getAdminVendorSettlementReport = reportHandler(vendorSettlementReport, {
  keys: ["page", "limit", "sortOrder", "sortBy", "status", "vendorId"],
  statuses: ["pending", "approved", "processing", "paid", "rejected", "failed", "cancelled"],
  sortFields: ["amountKobo", "status", "createdAt"],
});
export const getAdminReconciliationReport = reportHandler(({ range }) =>
  reconciliationReport(range)
);
