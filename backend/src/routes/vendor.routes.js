
import express from "express";

import {
  registerVendor,
  getMyVendorProfile,
  updateMyVendorProfile,
  getAllVendors,
  reviewVendor,
} from "../controllers/vendor.controller.js";

import { protect } from "../middlewares/auth.middleware.js";
import { authorizeRoles } from "../middlewares/role.middleware.js";
import { requireVendorProfileStatus } from "../middlewares/vendor.middleware.js";
import {
  cancelMyVendorSettlement,
  createMyVendorSettlement,
  getMyVendorEarnings,
  getMyVendorSettlementById,
  getMyVendorSettlements,
} from "../controllers/vendor-settlement.controller.js";

const router = express.Router();

// Public vendor registration
router.post("/register", registerVendor);

// Vendor-only routes
router.get(
  "/me",
  protect,
  authorizeRoles("vendor"),
  requireVendorProfileStatus("pending", "approved", "rejected"),
  getMyVendorProfile
);
router.patch(
  "/me",
  protect,
  authorizeRoles("vendor"),
  requireVendorProfileStatus("pending", "approved", "rejected"),
  updateMyVendorProfile
);
router.get(
  "/me/earnings",
  protect,
  authorizeRoles("vendor"),
  requireVendorProfileStatus("approved"),
  getMyVendorEarnings
);
router.post(
  "/me/settlements",
  protect,
  authorizeRoles("vendor"),
  requireVendorProfileStatus("approved"),
  createMyVendorSettlement
);
router.get(
  "/me/settlements",
  protect,
  authorizeRoles("vendor"),
  requireVendorProfileStatus("approved"),
  getMyVendorSettlements
);
router.get(
  "/me/settlements/:id",
  protect,
  authorizeRoles("vendor"),
  requireVendorProfileStatus("approved"),
  getMyVendorSettlementById
);
router.patch(
  "/me/settlements/:id/cancel",
  protect,
  authorizeRoles("vendor"),
  requireVendorProfileStatus("approved"),
  cancelMyVendorSettlement
);

// Admin-only routes
router.get("/", protect, authorizeRoles("admin"), getAllVendors);
router.patch("/:id/review", protect, authorizeRoles("admin"), reviewVendor);

export default router;
