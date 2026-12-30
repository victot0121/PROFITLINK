import { useEffect, useState } from "react";
import {
  FiAlertCircle as AlertCircle,
  FiArrowRight as ArrowRight,
  FiCheckCircle as CheckCircle,
  FiCopy as Copy,
} from "react-icons/fi";
import {
  PiHandshake as HeartHandshake,
} from "react-icons/pi";
import { useAuth } from "../auth/AuthContext.jsx";
import { apiRequest } from "../lib/api.js";
import { formatDate } from "../lib/format.js";
import { Alert } from "../components/Alert.jsx";
import { CustomerFrame } from "../components/customer/CustomerFrame.jsx";
import { CustomerLoading } from "../components/customer/CustomerLoading.jsx";
import { Field } from "../components/Field.jsx";

export function CustomerAffiliatePage() {
  const { user, token, refreshUser } = useAuth();
  const [affiliate, setAffiliate] = useState(null);
  const [loading, setLoading] = useState(true);
  const [applying, setApplying] = useState(false);
  const [kind, setKind] = useState("main");
  const [referralCode, setReferralCode] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    apiRequest("/affiliates/me", { token, signal: controller.signal })
      .then((result) => setAffiliate(result.data?.affiliate || null))
      .catch((requestError) => {
        if (requestError.name === "AbortError") return;
        if (requestError.status === 404) setAffiliate(null);
        else setError(requestError.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [token, retry]);
  const apply = async (event) => {
    event.preventDefault();
    setApplying(true);
    setError("");
    setNotice("");
    try {
      const result = await apiRequest(kind === "main" ? "/affiliates/main/register" : "/affiliates/sub/register", {
        method: "POST",
        token,
        body: kind === "main" ? {} : { referralCode: referralCode.trim().toUpperCase() },
      });
      setAffiliate(result.data?.affiliate || null);
      setNotice(result.message || "Your affiliate application has been submitted.");
      setRetry((current) => current + 1);
      try {
        await refreshUser();
      } catch {
        setNotice("Your application was submitted. Account details may take a moment to refresh.");
      }
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setApplying(false);
    }
  };
  const referralUrl = affiliate?.referralCode && typeof window !== "undefined"
    ? `${window.location.origin}/r/${encodeURIComponent(affiliate.referralCode)}`
    : "";
  const copyLink = async () => {
    setCopyError("");
    setCopied(false);
    try {
      await navigator.clipboard.writeText(referralUrl);
      setCopied(true);
    } catch {
      setCopyError("Could not copy the link. Select and copy it manually.");
    }
  };
  return (
    <CustomerFrame active="/customer/affiliate" title="Affiliate program" description="Apply to share products, track your referral code, and invite the right people to your network.">
      <section className="customer-panel affiliate-account-panel">
        <div className="customer-panel-heading"><div><span className="eyebrow">Share and grow</span><h2>{affiliate ? "Your affiliate profile" : "Become an affiliate"}</h2></div><span className="read-only-label"><HeartHandshake size={14} /> Affiliate program</span></div>
        <Alert>{error}</Alert>
        {notice && <Alert type="success">{notice}</Alert>}
        {loading ? <CustomerLoading label="Checking affiliate profile..." /> : affiliate ? (
          <div className="affiliate-profile-content">
            <div className="affiliate-status-banner"><span className={`affiliate-status-mark affiliate-${affiliate.status}`}><CheckCircle size={19} /></span><div><strong>Application {affiliate.status}</strong><p>{affiliate.status === "approved" ? "Your affiliate profile is active. Share your referral link to direct people to the marketplace." : affiliate.status === "pending" ? "Your application is awaiting admin review. Referral links are available after approval." : "Your profile is not currently approved. Contact support if you need help."}</p></div></div>
            <div className="affiliate-details-grid"><div><small>Affiliate type</small><strong>{(affiliate.role || "").replaceAll("_", " ")}</strong></div><div><small>Referral code</small><strong>{affiliate.referralCode || "Assigned after review"}</strong></div><div><small>Registered</small><strong>{formatDate(affiliate.registeredAt)}</strong></div></div>
            {affiliate.status === "approved" && referralUrl && <div className="referral-link-box"><label htmlFor="affiliate-referral-link">Your referral link</label><div><input id="affiliate-referral-link" readOnly value={referralUrl} /><button className="button button-primary button-small" type="button" onClick={copyLink}><Copy size={14} />{copied ? "Copied" : "Copy link"}</button></div>{copyError && <small className="referral-copy-error">{copyError}</small>}<p>People who visit this link will be directed to the marketplace with your referral attribution attached.</p></div>}
          </div>
        ) : user?.role !== "customer" ? (
          <div className="customer-empty"><AlertCircle size={24} /><strong>No affiliate profile found</strong><p>This account can’t apply for a new affiliate profile. Contact support if you think this is a mistake.</p></div>
        ) : (
          <form className="affiliate-apply-form" onSubmit={apply}>
            <p>Choose the affiliate path that matches your network. Applications are reviewed before referral links become active.</p>
            <div className="affiliate-choice-grid">
              <label className={`affiliate-choice${kind === "main" ? " selected" : ""}`}><input type="radio" name="affiliateKind" value="main" checked={kind === "main"} onChange={() => setKind("main")} /><span><strong>Main Affiliate</strong><small>Apply to build a main affiliate network.</small></span></label>
              <label className={`affiliate-choice${kind === "sub" ? " selected" : ""}`}><input type="radio" name="affiliateKind" value="sub" checked={kind === "sub"} onChange={() => setKind("sub")} /><span><strong>Sub Affiliate</strong><small>Join under an approved Main Affiliate.</small></span></label>
            </div>
            {kind === "sub" && <Field label="Main Affiliate referral code" name="referralCode" value={referralCode} onChange={(event) => setReferralCode(event.target.value)} placeholder="Enter your sponsor’s code" minLength={6} maxLength={32} hint="Ask your approved Main Affiliate for their referral code." />}
            <button className="button button-primary" type="submit" disabled={applying}>{applying ? "Submitting application..." : "Submit application"} <ArrowRight size={15} /></button>
            <small className="affiliate-application-note">Sub Affiliate applications require a valid approved Main Affiliate referral code. Applications are subject to review.</small>
          </form>
        )}
      </section>
    </CustomerFrame>
  );
}
