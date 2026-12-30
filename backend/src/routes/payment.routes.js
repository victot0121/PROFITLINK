import express from "express";
import { protect } from "../middlewares/auth.middleware.js";
import {
  authorizeRoles,
  PURCHASER_ROLES,
} from "../middlewares/role.middleware.js";
import {
  initializePayment,
  verifyPayment,
  getMyPayments,
  getPaymentById,
} from "../controllers/payment.controller.js";

const router = express.Router();

router.post("/", protect, authorizeRoles(...PURCHASER_ROLES), initializePayment);
router.get("/my", protect, authorizeRoles(...PURCHASER_ROLES), getMyPayments);
router.get("/verify/:reference", protect, authorizeRoles(...PURCHASER_ROLES), verifyPayment);
router.get("/:id", protect, getPaymentById);

export default router;
