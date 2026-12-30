import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  FiArrowRight as ArrowRight,
  FiPackage as Package,
} from "react-icons/fi";
import { useAuth } from "../auth/AuthContext.jsx";
import { apiRequest } from "../lib/api.js";
import { Alert } from "../components/Alert.jsx";
import { CustomerFrame } from "../components/customer/CustomerFrame.jsx";
import { CustomerLoading } from "../components/customer/CustomerLoading.jsx";
import { PurchaseItem } from "../components/customer/PurchaseItem.jsx";

export function CustomerPurchasesPage() {
  const { token } = useAuth();
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [refreshKey, setRefreshKey] = useState(0);
  const [result, setResult] = useState({ purchases: [], pagination: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ page: String(page), limit: "10" });
    if (status) params.set("status", status);
    setLoading(true);
    setError("");
    apiRequest(`/purchases/my?${params}`, { token, signal: controller.signal })
      .then((response) => setResult({ purchases: response.data?.purchases || [], pagination: response.data?.pagination || null }))
      .catch((requestError) => {
        if (requestError.name !== "AbortError") setError(requestError.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [token, status, page, refreshKey]);

  const setFilter = (value) => {
    setStatus(value);
    setPage(1);
  };

  return (
    <CustomerFrame active="/customer/purchases" title="My purchases" description="Payment confirmations, purchased products, and download limits.">
      <section className="customer-panel">
        <div className="customer-panel-heading purchase-history-heading"><div><span className="eyebrow">Purchase history</span><h2>Your digital library</h2></div><span className="purchase-count">{result.pagination?.total ?? 0} total</span></div>
        <div className="purchase-filter-row" aria-label="Filter purchases">
          {[["", "All"], ["verified", "Paid"], ["pending", "Pending"], ["failed", "Failed"], ["refunded", "Refunded"]].map(([value, label]) => <button key={value || "all"} type="button" className={`purchase-filter${status === value ? " active" : ""}`} onClick={() => setFilter(value)}>{label}</button>)}
        </div>
        <Alert>{error}</Alert>
        {loading ? <CustomerLoading label="Loading purchase history..." /> : result.purchases.length ? <div className="purchase-list">{result.purchases.map((purchase) => <PurchaseItem key={purchase.id || purchase._id} purchase={purchase} token={token} onDownloadSuccess={() => setRefreshKey((key) => key + 1)} />)}</div> : !error ? <div className="customer-empty"><Package size={24} /><strong>No purchases found</strong><p>{status ? "There are no purchases with this status." : "After checkout, your purchases and download limits will appear here."}</p>{!status && <Link className="button button-primary" to="/products">Browse products <ArrowRight size={15} /></Link>}</div> : null}
        {result.pagination?.pages > 1 && <div className="purchase-pagination"><button className="button button-outline button-small" disabled={page <= 1 || loading} onClick={() => setPage((current) => current - 1)}>Previous</button><span>Page {page} of {result.pagination.pages}</span><button className="button button-outline button-small" disabled={page >= result.pagination.pages || loading} onClick={() => setPage((current) => current + 1)}>Next</button></div>}
      </section>
    </CustomerFrame>
  );
}
