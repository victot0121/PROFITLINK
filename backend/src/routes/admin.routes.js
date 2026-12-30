
import express from "express";

import {
  getAdminAffiliatePerformanceReport,
  getAdminCommissionWithdrawalReport,
  getAdminDashboard,
  getAdminFinancialSummaryReport,
  getAdminPaymentRefundReport,
  getAdminProductPerformanceReport,
  getAdminReconciliationReport,
  getAdminSalesPerformanceReport,
  getAdminVendorPerformanceReport,
  getAdminVendorSettlementReport,
} from "../controllers/admin.controller.js";
import { protect } from "../middlewares/auth.middleware.js";
import { authorizeRoles } from "../middlewares/role.middleware.js";
import {
  getAdminTransactions,
  getAdminTransactionById,
} from "../controllers/payment.controller.js";
import {
  getAdminAffiliates,
  getAdminAffiliateById,
  getAdminAffiliatePerformance,
  updateAffiliateStatus,
  updateAffiliateIndependence,
} from "../controllers/affiliate.controller.js";
import {
  getAdminAuditLogs,
  getAdminUserActivity,
  getAdminUserById,
  getAdminUsers,
  updateAdminUserStatus,
} from "../controllers/user-administration.controller.js";
import {
  getAdminAttributedSales,
} from "../controllers/referral-statistics.controller.js";
import {
  createCommissionRule,
  listCommissionRules,
  updateCommissionRule,
  getAdminCommissions,
  getAdminCommissionById,
  getAdminCommissionSummary,
} from "../controllers/commission.controller.js";
import { reconcileAttributedSales } from "../controllers/commission.controller.js";
import {
  approveWithdrawal,
  getAdminPayoutHistory,
  getAdminWithdrawalById,
  getAdminWithdrawalSummary,
  getAdminWithdrawals,
  processWithdrawal,
  recordWithdrawalFailure,
  recordWithdrawalPayout,
  rejectWithdrawal,
} from "../controllers/withdrawal.controller.js";
import {
  getAdminVendorSettlementById,
  getAdminVendorEarnings,
  getAdminVendorSettlementPayouts,
  getAdminVendorSettlementSummary,
  getAdminVendorSettlements,
  processVendorSettlement,
  reconcileAdminVendorEarnings,
  recordVendorSettlementFailure,
  recordVendorSettlementPaid,
  rejectVendorSettlement,
  reviewVendorSettlement,
} from "../controllers/vendor-settlement.controller.js";
import {
  getAdminUserSessions,
  revokeAdminUserSession,
  revokeAdminUserSessions,
} from "../controllers/session.controller.js";
import { confirmAdminRefund } from "../controllers/refund.controller.js";
import {
  approveAdminRecoveryExposure,
  createAdminRecoveryEntry,
  getAdminRecoveryExposure,
  getAdminRecoveryExposures,
} from "../controllers/recovery.controller.js";

const router = express.Router();

// Admin-only dashboard
router.get(
  "/dashboard",
  protect,
  authorizeRoles("admin"),
  getAdminDashboard
);

router.post(
  "/purchases/:purchaseId/refunds/confirm",
  protect,
  authorizeRoles("admin"),
  confirmAdminRefund
);

router.get(
  "/recovery-exposures",
  protect,
  authorizeRoles("admin"),
  getAdminRecoveryExposures
);
router.get(
  "/recovery-exposures/:id",
  protect,
  authorizeRoles("admin"),
  getAdminRecoveryExposure
);
router.patch(
  "/recovery-exposures/:id/approve",
  protect,
  authorizeRoles("admin"),
  approveAdminRecoveryExposure
);
router.post(
  "/recovery-exposures/:id/entries",
  protect,
  authorizeRoles("admin"),
  createAdminRecoveryEntry
);

router.get(
  "/reports/financial-summary",
  protect,
  authorizeRoles("admin"),
  getAdminFinancialSummaryReport
);
router.get(
  "/reports/sales",
  protect,
  authorizeRoles("admin"),
  getAdminSalesPerformanceReport
);
router.get(
  "/reports/vendors",
  protect,
  authorizeRoles("admin"),
  getAdminVendorPerformanceReport
);
router.get(
  "/reports/affiliates",
  protect,
  authorizeRoles("admin"),
  getAdminAffiliatePerformanceReport
);
router.get(
  "/reports/products",
  protect,
  authorizeRoles("admin"),
  getAdminProductPerformanceReport
);
router.get(
  "/reports/payments-refunds",
  protect,
  authorizeRoles("admin"),
  getAdminPaymentRefundReport
);
router.get(
  "/reports/commissions-withdrawals",
  protect,
  authorizeRoles("admin"),
  getAdminCommissionWithdrawalReport
);
router.get(
  "/reports/vendor-settlements",
  protect,
  authorizeRoles("admin"),
  getAdminVendorSettlementReport
);
router.get(
  "/reports/reconciliation",
  protect,
  authorizeRoles("admin"),
  getAdminReconciliationReport
);

router.get(
  "/users",
  protect,
  authorizeRoles("admin"),
  getAdminUsers
);

router.get(
  "/users/:id/activity",
  protect,
  authorizeRoles("admin"),
  getAdminUserActivity
);

router.get(
  "/users/:id",
  protect,
  authorizeRoles("admin"),
  getAdminUserById
);

router.patch(
  "/users/:id/status",
  protect,
  authorizeRoles("admin"),
  updateAdminUserStatus
);

router.get(
  "/users/:userId/sessions",
  protect,
  authorizeRoles("admin"),
  getAdminUserSessions
);

router.delete(
  "/users/:userId/sessions/:sessionId",
  protect,
  authorizeRoles("admin"),
  revokeAdminUserSession
);

router.delete(
  "/users/:userId/sessions",
  protect,
  authorizeRoles("admin"),
  revokeAdminUserSessions
);

router.get(
  "/audit-logs",
  protect,
  authorizeRoles("admin"),
  getAdminAuditLogs
);

router.get(
  "/transactions",
  protect,
  authorizeRoles("admin"),
  getAdminTransactions
);

router.get(
  "/transactions/:id",
  protect,
  authorizeRoles("admin"),
  getAdminTransactionById
);

router.get(
  "/affiliates",
  protect,
  authorizeRoles("admin"),
  getAdminAffiliates
);

router.get(
  "/affiliates/:id/performance",
  protect,
  authorizeRoles("admin"),
  getAdminAffiliatePerformance
);

router.get(
  "/affiliates/:id",
  protect,
  authorizeRoles("admin"),
  getAdminAffiliateById
);

router.patch(
  "/affiliates/:id/status",
  protect,
  authorizeRoles("admin"),
  updateAffiliateStatus
);

router.patch(
  "/affiliates/:id/independence",
  protect,
  authorizeRoles("admin"),
  updateAffiliateIndependence
);

router.get(
  "/attributions",
  protect,
  authorizeRoles("admin"),
  getAdminAttributedSales
);

router.get(
  "/commissions",
  protect,
  authorizeRoles("admin"),
  getAdminCommissions
);

router.get(
  "/commissions/summary",
  protect,
  authorizeRoles("admin"),
  getAdminCommissionSummary
);

router.get(
  "/commissions/:id",
  protect,
  authorizeRoles("admin"),
  getAdminCommissionById
);

router.get(
  "/commission-rules",
  protect,
  authorizeRoles("admin"),
  listCommissionRules
);

router.post(
  "/commission-rules",
  protect,
  authorizeRoles("admin"),
  createCommissionRule
);

router.patch(
  "/commission-rules/:id",
  protect,
  authorizeRoles("admin"),
  updateCommissionRule
);

router.post(
  "/commissions/reconcile",
  protect,
  authorizeRoles("admin"),
  reconcileAttributedSales
);

router.get(
  "/withdrawals",
  protect,
  authorizeRoles("admin"),
  getAdminWithdrawals
);

router.get(
  "/withdrawals/summary",
  protect,
  authorizeRoles("admin"),
  getAdminWithdrawalSummary
);

router.get(
  "/withdrawals/payouts",
  protect,
  authorizeRoles("admin"),
  getAdminPayoutHistory
);

router.get(
  "/withdrawals/:id",
  protect,
  authorizeRoles("admin"),
  getAdminWithdrawalById
);

router.patch(
  "/withdrawals/:id/approve",
  protect,
  authorizeRoles("admin"),
  approveWithdrawal
);

router.patch(
  "/withdrawals/:id/reject",
  protect,
  authorizeRoles("admin"),
  rejectWithdrawal
);

router.patch(
  "/withdrawals/:id/processing",
  protect,
  authorizeRoles("admin"),
  processWithdrawal
);

router.patch(
  "/withdrawals/:id/paid",
  protect,
  authorizeRoles("admin"),
  recordWithdrawalPayout
);

router.patch(
  "/withdrawals/:id/failed",
  protect,
  authorizeRoles("admin"),
  recordWithdrawalFailure
);

router.get(
  "/vendor-settlements",
  protect,
  authorizeRoles("admin"),
  getAdminVendorSettlements
);

router.get(
  "/vendor-settlements/summary",
  protect,
  authorizeRoles("admin"),
  getAdminVendorSettlementSummary
);

router.get(
  "/vendor-settlements/earnings",
  protect,
  authorizeRoles("admin"),
  getAdminVendorEarnings
);

router.get(
  "/vendor-settlements/payouts",
  protect,
  authorizeRoles("admin"),
  getAdminVendorSettlementPayouts
);

router.post(
  "/vendor-settlements/reconcile-earnings",
  protect,
  authorizeRoles("admin"),
  reconcileAdminVendorEarnings
);

router.get(
  "/vendor-settlements/:id",
  protect,
  authorizeRoles("admin"),
  getAdminVendorSettlementById
);

router.patch(
  "/vendor-settlements/:id/approve",
  protect,
  authorizeRoles("admin"),
  reviewVendorSettlement
);

router.patch(
  "/vendor-settlements/:id/reject",
  protect,
  authorizeRoles("admin"),
  rejectVendorSettlement
);

router.patch(
  "/vendor-settlements/:id/processing",
  protect,
  authorizeRoles("admin"),
  processVendorSettlement
);

router.patch(
  "/vendor-settlements/:id/paid",
  protect,
  authorizeRoles("admin"),
  recordVendorSettlementPaid
);

router.patch(
  "/vendor-settlements/:id/failed",
  protect,
  authorizeRoles("admin"),
  recordVendorSettlementFailure
);

export default router;
