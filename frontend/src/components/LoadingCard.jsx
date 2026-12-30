

export function LoadingCard({ label = "Loading..." }) {
  return <div className="loading-state"><span className="spinner" />{label}</div>;
}
