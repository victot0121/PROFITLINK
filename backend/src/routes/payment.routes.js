import express from "express";
import { protect } from "../middlewares/auth.middleware.js";
import { authorizeRoles } from "../middlewares/role.middleware.js";
import {
  initializePayment,
  verifyPayment,
  getMyPayments,
  getPaymentById,
} from "../controllers/payment.controller.js";

const router = express.Router();

router.post("/", protect, authorizeRoles("customer"), initializePayment);
router.get("/my", protect, authorizeRoles("customer"), getMyPayments);
router.get("/verify/:reference", protect, authorizeRoles("customer"), verifyPayment);
router.get("/:id", protect, getPaymentById);

export default router;
