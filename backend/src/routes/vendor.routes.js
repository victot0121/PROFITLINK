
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

// Admin-only routes
router.get("/", protect, authorizeRoles("admin"), getAllVendors);
router.patch("/:id/review", protect, authorizeRoles("admin"), reviewVendor);

export default router;
