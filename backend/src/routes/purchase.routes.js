import express from "express";
import { protect } from "../middlewares/auth.middleware.js";
import { authorizeRoles } from "../middlewares/role.middleware.js";
import {
  createPurchase,
  verifyPurchaseForTesting,
  getMyPurchases,
  downloadPurchasedProduct,
  getPurchaseDownloadHistory,
  changePurchaseStatus,
} from "../controllers/purchase.controller.js";

const router = express.Router();

router.post("/", protect, authorizeRoles("customer"), createPurchase);
router.get("/my", protect, authorizeRoles("customer"), getMyPurchases);

router.patch(
  "/:id/verify",
  protect,
  authorizeRoles("admin"),
  verifyPurchaseForTesting
);

router.patch(
  "/:id/status",
  protect,
  authorizeRoles("admin"),
  changePurchaseStatus
);

router.get(
  "/:id/download",
  protect,
  authorizeRoles("customer"),
  downloadPurchasedProduct
);

router.get(
  "/:id/downloads",
  protect,
  getPurchaseDownloadHistory
);

export default router;
