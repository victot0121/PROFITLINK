import express from "express";
import { protect } from "../middlewares/auth.middleware.js";
import { authorizeRoles } from "../middlewares/role.middleware.js";
import {
  registerMainAffiliate,
  registerSubAffiliate,
  registerThirdPartyAffiliate,
  getMyAffiliateProfile,
  getMyAffiliateNetwork,
  getAffiliateByReferralCode,
} from "../controllers/affiliate.controller.js";
import {
  getMyReferralStatistics,
} from "../controllers/referral-statistics.controller.js";

const router = express.Router();

router.post(
  "/main/register",
  protect,
  registerMainAffiliate
);

router.post(
  "/sub/register",
  protect,
  registerSubAffiliate
);

router.post(
  "/third-party/register",
  protect,
  registerThirdPartyAffiliate
);

router.get("/me", protect, getMyAffiliateProfile);
router.get(
  "/statistics",
  protect,
  authorizeRoles(
    "main_affiliate",
    "sub_affiliate",
    "third_party_affiliate"
  ),
  getMyReferralStatistics
);

router.get(
  "/my-network",
  protect,
  authorizeRoles(
    "main_affiliate",
    "sub_affiliate",
    "third_party_affiliate"
  ),
  getMyAffiliateNetwork
);

router.get("/:referralCode", getAffiliateByReferralCode);

export default router;
