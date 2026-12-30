import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  FiArrowRight as ArrowRight,
  FiX as X,
} from "react-icons/fi";
import { apiRequest } from "../lib/api.js";
import { REFERRAL_STORAGE_KEY } from "../lib/referralAttribution.js";

export function ReferralLandingPage() {
  const { referralCode } = useParams();
  const navigate = useNavigate();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    apiRequest(`/referrals/${encodeURIComponent(referralCode)}?landingPath=%2Fproducts`, { signal: controller.signal })
      .then((result) => {
        const { attributionToken, expiresIn } = result.data || {};
        if (!attributionToken || !Number.isFinite(expiresIn) || expiresIn <= 0) {
          throw new Error("This referral link could not be verified.");
        }
        localStorage.setItem(REFERRAL_STORAGE_KEY, JSON.stringify({
          token: attributionToken,
          expiresAt: Date.now() + expiresIn * 1000,
        }));
        navigate("/products", { replace: true });
      })
      .catch((requestError) => {
        if (requestError.name !== "AbortError") setError(requestError.message);
      });
    return () => controller.abort();
  }, [referralCode, navigate]);
  return <div className="page-shell"><div className="payment-result"><div className="payment-result-icon">{error ? <X size={25} /> : <span className="spinner" />}</div><span className="eyebrow">Affiliate referral</span><h1>{error ? "Link unavailable" : "Opening the marketplace"}</h1><p>{error || "Verifying this referral link before you continue."}</p>{error && <Link className="button button-primary" to="/products">Browse products <ArrowRight size={15} /></Link>}</div></div>;
}
