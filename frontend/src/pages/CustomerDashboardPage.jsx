import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  FiArrowRight as ArrowRight,
  FiBell as Bell,
  FiCheckCircle as CheckCircle,
  FiClock as Clock,
  FiSettings as SettingsIcon,
  FiShoppingBag as ShoppingBag,
} from "react-icons/fi";
import {
  PiHandshake as HeartHandshake,
} from "react-icons/pi";
import { useAuth } from "../auth/AuthContext.jsx";
import { apiRequest } from "../lib/api.js";
import { Alert } from "../components/Alert.jsx";
import { CustomerFrame } from "../components/customer/CustomerFrame.jsx";
import { CustomerLoading } from "../components/customer/CustomerLoading.jsx";
import { PurchaseItem } from "../components/customer/PurchaseItem.jsx";

export function CustomerDashboardPage() {
  const { user, token } = useAuth();
  const [purchases, setPurchases] = useState([]);
  const [purchaseTotal, setPurchaseTotal] = useState(0);
  const [affiliate, setAffiliate] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    Promise.all([
      apiRequest("/purchases/my?page=1&limit=5", { token, signal: controller.signal }),
      apiRequest("/affiliates/me", { token, signal: controller.signal }).catch((requestError) => {
        if (requestError.status === 404) return null;
        throw requestError;
      }),
    ]).then(([purchaseResult, affiliateResult]) => {
      setPurchases(purchaseResult.data?.purchases || []);
      setPurchaseTotal(purchaseResult.data?.pagination?.total || 0);
      setAffiliate(affiliateResult?.data?.affiliate || null);
    }).catch((requestError) => {
      if (requestError.name !== "AbortError") setError(requestError.message);
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [token, refreshKey]);

  const paidCount = purchases.filter((purchase) => purchase.status === "verified").length;
  const pendingCount = purchases.filter((purchase) => purchase.status === "pending").length;

  return (
    <CustomerFrame active="/customer" title={`Welcome back${user?.firstName ? `, ${user.firstName}` : ""}.`} description="Your purchases, downloads, and account updates in one place.">
      <div className="customer-stat-grid">
        <div className="customer-stat-card" data-scroll-reveal><span className="customer-stat-icon"><ShoppingBag size={18} /></span><span><small>Total purchases</small><strong>{loading ? "—" : purchaseTotal}</strong></span></div>
        <div className="customer-stat-card" data-scroll-reveal><span className="customer-stat-icon stat-green"><CheckCircle size={18} /></span><span><small>Paid in latest 5</small><strong>{loading ? "—" : paidCount}</strong></span></div>
        <div className="customer-stat-card" data-scroll-reveal><span className="customer-stat-icon stat-blue"><Clock size={18} /></span><span><small>Pending in latest 5</small><strong>{loading ? "—" : pendingCount}</strong></span></div>
      </div>
      <Alert>{error}</Alert>
      <section className="customer-panel" data-scroll-reveal>
        <div className="customer-panel-heading"><div><span className="eyebrow">Your library</span><h2>Recent purchases</h2></div><Link className="inline-link" to="/customer/purchases">View all <ArrowRight size={15} /></Link></div>
        {loading ? <CustomerLoading label="Loading purchases..." /> : purchases.length ? (
          <div className="purchase-list">{purchases.slice(0, 3).map((purchase) => <PurchaseItem key={purchase.id || purchase._id} purchase={purchase} token={token} onDownloadSuccess={() => setRefreshKey((key) => key + 1)} />)}</div>
        ) : !error ? <div className="customer-empty"><ShoppingBag size={24} /><strong>Your library is waiting</strong><p>Products you purchase will appear here with their payment and download status.</p><Link className="button button-primary" to="/products">Explore products <ArrowRight size={15} /></Link></div> : null}
      </section>
      <section className="customer-panel customer-shortcuts" data-scroll-reveal>
        <div className="customer-panel-heading"><div><span className="eyebrow">Keep moving</span><h2>Quick links</h2></div></div>
        <div className="customer-shortcut-grid">
          <Link to="/customer/affiliate"><span><HeartHandshake size={18} /></span><strong>{affiliate ? "Affiliate profile" : "Become an affiliate"}</strong><small>{affiliate ? `Application ${affiliate.status}` : "Share products and grow your network"}</small><ArrowRight size={15} /></Link>
          <Link to="/customer/settings"><span><SettingsIcon size={18} /></span><strong>Account settings</strong><small>Review your profile and password</small><ArrowRight size={15} /></Link>
          <Link to="/customer/notifications"><span><Bell size={18} /></span><strong>Purchase updates</strong><small>See payment and download activity</small><ArrowRight size={15} /></Link>
        </div>
      </section>
    </CustomerFrame>
  );
}
