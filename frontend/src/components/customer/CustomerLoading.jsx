

export function CustomerLoading({ label = "Loading your account..." }) {
  return <div className="customer-loading"><span className="spinner" />{label}</div>;
}
