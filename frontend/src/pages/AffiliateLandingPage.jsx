import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  FiArrowRight as ArrowRight,
} from "react-icons/fi";
import {
  PiHandshake as HeartHandshake,
} from "react-icons/pi";
import { useAuth } from "../auth/AuthContext.jsx";
import { apiRequest } from "../lib/api.js";
import { Alert } from "../components/Alert.jsx";

export function AffiliateLandingPage() {
  const { user, token } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const joinAffiliateProgram = async () => {
    if (!user) {
      navigate("/register", { state: { from: "/affiliates" } });
      return;
    }
    if (user.role !== "customer") {
      setError("Affiliate applications are currently available to customer accounts.");
      return;
    }
    setLoading(true);
    setError("");
    setSuccess("");
    try {
      const result = await apiRequest("/affiliates/main/register", {
        method: "POST",
        token,
        body: {},
      });
      setSuccess(result.message || "Your affiliate application has been submitted for review.");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="page-shell affiliate-page">
      <section className="affiliate-hero" data-scroll-reveal>
        <div>
          <span className="eyebrow">The affiliate community</span>
          <h1>Share good finds.<br /><span>Grow together.</span></h1>
          <p>Recommend digital products you believe in. Your personal referral link helps people find useful resources and helps creators reach a wider audience.</p>
          <Alert>{error}</Alert>
          {success && <Alert type="success">{success}</Alert>}
          <div className="hero-actions">
            <button className="button button-primary button-large" disabled={loading} onClick={joinAffiliateProgram}>
              {loading ? "Submitting application..." : user ? "Apply to be an Affiliate" : "Join as an Affiliate"}
              {!loading && <ArrowRight size={17} />}
            </button>
            <Link className="button button-outline button-large" to="/products">Browse products</Link>
          </div>
        </div>
        <div className="affiliate-promo-card">
          <span className="affiliate-promo-icon"><HeartHandshake size={26} /></span>
          <span className="eyebrow">Made to share</span>
          <h2>Your recommendation<br />can be someone’s<br />next big step.</h2>
          <div className="affiliate-promo-rule"><span /><span /><span /></div>
          <small>Discover · Recommend · Grow</small>
        </div>
      </section>
      <section className="affiliate-steps" data-scroll-reveal>
        <div data-scroll-reveal><span>01</span><strong>Find products you trust</strong><p>Explore the marketplace and choose resources that make sense for your audience.</p></div>
        <div data-scroll-reveal><span>02</span><strong>Share your referral link</strong><p>Referral attribution connects your recommendations with eligible purchases.</p></div>
        <div data-scroll-reveal><span>03</span><strong>Track your results</strong><p>Commission eligibility and rates depend on the program rules and product.</p></div>
      </section>
      <p className="affiliate-disclosure" data-scroll-reveal>Affiliate participation and commissions are subject to approval and the current ProfitLink program terms.</p>
    </div>
  );
}
