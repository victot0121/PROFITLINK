import express from "express";
import { protect } from "../middlewares/auth.middleware.js";
import { authorizeRoles } from "../middlewares/role.middleware.js";
import {
  getMyCommissions,
  getMyCommissionSummary,
} from "../controllers/commission.controller.js";

const router = express.Router();

router.get(
  "/my",
  protect,
  authorizeRoles(
    "main_affiliate",
    "sub_affiliate",
    "third_party_affiliate"
  ),
  getMyCommissions
);

router.get(
  "/my/summary",
  protect,
  authorizeRoles(
    "main_affiliate",
    "sub_affiliate",
    "third_party_affiliate"
  ),
  getMyCommissionSummary
);

export default router;
