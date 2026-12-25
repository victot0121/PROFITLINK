
import express from "express";

import { getAdminDashboard } from "../controllers/admin.controller.js";
import { protect } from "../middlewares/auth.middleware.js";
import { authorizeRoles } from "../middlewares/role.middleware.js";
import {
  getAdminTransactions,
  getAdminTransactionById,
} from "../controllers/payment.controller.js";
import {
  getAdminAffiliates,
  getAdminAffiliateById,
  updateAffiliateStatus,
  updateAffiliateIndependence,
} from "../controllers/affiliate.controller.js";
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

const router = express.Router();

// Admin-only dashboard
router.get(
  "/dashboard",
  protect,
  authorizeRoles("admin"),
  getAdminDashboard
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

export default router;
