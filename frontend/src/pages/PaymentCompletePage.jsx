import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  FiArrowRight as ArrowRight,
  FiCheck as Check,
  FiLock as LockKeyhole,
  FiX as X,
} from "react-icons/fi";
import { useAuth } from "../auth/AuthContext.jsx";
import { apiRequest } from "../lib/api.js";

export function PaymentCompletePage() {
  const { token } = useAuth();
  const [search] = useSearchParams();
  const reference = search.get("reference") || search.get("trxref");
  const [status, setStatus] = useState("loading");
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!reference) {
      setStatus("error");
      setMessage("No payment reference was provided. You can return to the marketplace.");
      return undefined;
    }
    if (!token) {
      setStatus("login");
      return undefined;
    }
    const controller = new AbortController();
    apiRequest(`/payments/verify/${encodeURIComponent(reference)}`, { token, signal: controller.signal })
      .then((result) => {
        setStatus("success");
        setMessage(result.message || "Your payment was verified successfully.");
      })
      .catch((error) => {
        if (error.name !== "AbortError") {
          setStatus("error");
          setMessage(error.message);
        }
      });
    return () => controller.abort();
  }, [reference, token]);

  return (
    <div className="page-shell">
      <div className="payment-result">
        <div className={`payment-result-icon ${status === "success" ? "success" : status === "error" ? "failure" : ""}`}>{status === "loading" ? <span className="spinner" /> : status === "success" ? <Check size={29} /> : status === "login" ? <LockKeyhole size={26} /> : <X size={27} />}</div>
        <span className="eyebrow">Payment update</span>
        <h1>{status === "loading" ? "Confirming your payment" : status === "success" ? "You’re all set" : status === "login" ? "Log in to verify payment" : "We couldn’t confirm that"}</h1>
        <p>{message || (status === "loading" ? "Please wait while we confirm your payment securely with the provider." : status === "success" ? "Your purchase is ready. Thank you for supporting a creator." : status === "login" ? "Log in to the account used for checkout, then revisit this page to verify your purchase." : "If you were charged, please contact support and include your payment reference.")}</p>
        {reference && <div className="reference-box"><small>Payment reference</small><code>{reference}</code></div>}
        {status === "success" ? <div className="payment-result-actions"><Link className="button button-primary" to="/customer/purchases">View my purchases <ArrowRight size={16} /></Link><Link className="button button-outline" to="/products">Continue exploring</Link></div> : status === "login" ? <Link className="button button-primary" to="/login" state={{ from: `/payment/complete?reference=${encodeURIComponent(reference || "")}` }}>Log in to continue</Link> : <Link className="button button-outline" to="/support">Contact support <ArrowRight size={16} /></Link>}
      </div>
    </div>
  );
}
