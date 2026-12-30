import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  FiArrowRight as ArrowRight,
  FiBell as Bell,
  FiChevronRight as ChevronRight,
} from "react-icons/fi";
import { useAuth } from "../auth/AuthContext.jsx";
import { apiRequest } from "../lib/api.js";
import { money, formatDate } from "../lib/format.js";
import { Alert } from "../components/Alert.jsx";
import { CustomerFrame } from "../components/customer/CustomerFrame.jsx";
import { CustomerLoading } from "../components/customer/CustomerLoading.jsx";

export function CustomerNotificationsPage() {
  const { token } = useAuth();
  const [purchases, setPurchases] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    apiRequest("/purchases/my?page=1&limit=100", { token, signal: controller.signal })
      .then((result) => setPurchases(result.data?.purchases || []))
      .catch((requestError) => {
        if (requestError.name !== "AbortError") setError(requestError.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [token]);
  const updates = purchases.map((purchase) => ({
    id: purchase.id || purchase._id,
    title: purchase.status === "verified" ? "Payment successful" : purchase.status === "pending" ? "Payment is processing" : purchase.status === "refunded" ? "Purchase refunded" : purchase.status === "revoked" ? "Purchase access updated" : "Payment needs attention",
    detail: `${purchase.product?.title || "Your product"} · ${money(purchase.amount, purchase.currency)}`,
    date: purchase.verifiedAt || purchase.refundedAt || purchase.revokedAt || purchase.createdAt,
    status: purchase.status,
  }));
  return (
    <CustomerFrame active="/customer/notifications" title="Updates" description="Recent payment and purchase activity from your account.">
      <section className="customer-panel">
        <div className="customer-panel-heading"><div><span className="eyebrow">Account activity</span><h2>Purchase updates</h2></div><span className="activity-label"><Bell size={14} /> Latest activity</span></div>
        <p className="activity-note">This list is built from your purchase records. Saved or read/unread notifications aren’t available yet.</p>
        <Alert>{error}</Alert>
        {loading ? <CustomerLoading label="Loading account updates..." /> : updates.length ? <div className="activity-list">{updates.map((item) => <article key={item.id} className="activity-item"><span className={`activity-icon activity-${item.status}`}><Bell size={16} /></span><div><strong>{item.title}</strong><p>{item.detail}</p><small>{formatDate(item.date)}</small></div><Link aria-label={`View ${item.detail}`} to="/customer/purchases"><ChevronRight size={17} /></Link></article>)}</div> : !error ? <div className="customer-empty"><Bell size={24} /><strong>No account updates yet</strong><p>Payment confirmations and purchase updates will show here.</p><Link className="button button-primary" to="/products">Browse products <ArrowRight size={15} /></Link></div> : null}
      </section>
    </CustomerFrame>
  );
}
