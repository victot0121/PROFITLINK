

export function PurchaseStatus({ status }) {
  const labels = {
    verified: ["Paid", "success"],
    pending: ["Payment pending", "pending"],
    failed: ["Payment failed", "failure"],
    refunded: ["Refunded", "neutral"],
    revoked: ["Access revoked", "failure"],
  };
  const [label, tone] = labels[status] || ["Status unavailable", "neutral"];
  return <span className={`purchase-status status-${tone}`}><span />{label}</span>;
}
