import express from "express";
import { protect } from "../middlewares/auth.middleware.js";
import {
  authorizeRoles,
  PURCHASER_ROLES,
} from "../middlewares/role.middleware.js";
import {
  createPurchase,
  getMyPurchases,
  downloadPurchasedProduct,
  getPurchaseDownloadHistory,
  changePurchaseStatus,
} from "../controllers/purchase.controller.js";

const router = express.Router();

router.post("/", protect, authorizeRoles(...PURCHASER_ROLES), createPurchase);
router.get("/my", protect, authorizeRoles(...PURCHASER_ROLES), getMyPurchases);

router.patch(
  "/:id/status",
  protect,
  authorizeRoles("admin"),
  changePurchaseStatus
);

router.get(
  "/:id/download",
  protect,
  authorizeRoles(...PURCHASER_ROLES),
  downloadPurchasedProduct
);

router.get(
  "/:id/downloads",
  protect,
  getPurchaseDownloadHistory
);

export default router;
