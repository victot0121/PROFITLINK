import express from "express";
import { resolveReferralLink } from "../controllers/referral.controller.js";

const router = express.Router();

router.get("/:referralCode", resolveReferralLink);

export default router;
