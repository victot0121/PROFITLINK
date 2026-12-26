import express from "express";
import { protect } from "../middlewares/auth.middleware.js";
import { authorizeRoles } from "../middlewares/role.middleware.js";
import {
  cancelMyWithdrawal,
  getMyBankBeneficiary,
  getMyWithdrawalBalance,
  getMyWithdrawalById,
  getMyWithdrawals,
  requestWithdrawal,
  setMyBankBeneficiary,
} from "../controllers/withdrawal.controller.js";

const router = express.Router();
const affiliateOnly = authorizeRoles(
  "main_affiliate",
  "sub_affiliate",
  "third_party_affiliate"
);

router.get("/balance", protect, affiliateOnly, getMyWithdrawalBalance);
router.get("/beneficiary", protect, affiliateOnly, getMyBankBeneficiary);
router.put("/beneficiary", protect, affiliateOnly, setMyBankBeneficiary);
router.post("/", protect, affiliateOnly, requestWithdrawal);
router.get("/", protect, affiliateOnly, getMyWithdrawals);
router.patch("/:id/cancel", protect, affiliateOnly, cancelMyWithdrawal);
router.get("/:id", protect, affiliateOnly, getMyWithdrawalById);

export default router;
