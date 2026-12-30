import { Link, Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";

export function RequireAuth({ children, roles }) {
  const { user } = useAuth();
  const location = useLocation();
  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  if (roles?.length) {
    const normalizeRole = (value) => String(value || "")
      .trim()
      .replace(/([a-z\d])([A-Z])/g, "$1-$2")
      .toLowerCase()
      .replace(/[_\s]+/g, "-");
    const role = normalizeRole(user.role || user.accountType);
    const allowed = roles.map(normalizeRole);

    if (!allowed.includes(role)) {
      return (
        <main className="page-shell permission-page">
          <span className="eyebrow">Access restricted</span>
          <h1>This workspace isn’t available for this account.</h1>
          <p>Your current account role does not have permission to open this area.</p>
          <Link className="button button-primary" to="/">Return to marketplace</Link>
        </main>
      );
    }
  }

  return children;
}
