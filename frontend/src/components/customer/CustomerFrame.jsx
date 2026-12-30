import { Link, NavLink } from "react-router-dom";
import {
  FiArrowRight as ArrowRight,
  FiArrowUpRight as ArrowUpRight,
  FiBell as Bell,
  FiChevronRight as ChevronRight,
  FiHome as HomeIcon,
  FiPackage as Package,
  FiSettings as SettingsIcon,
} from "react-icons/fi";
import {
  PiHandshake as HeartHandshake,
} from "react-icons/pi";
import { useAuth } from "../../auth/AuthContext.jsx";

const customerLinks = [
  { to: "/customer", label: "Overview", icon: HomeIcon, end: true },
  { to: "/customer/purchases", label: "My purchases", icon: Package },
  { to: "/customer/notifications", label: "Updates", icon: Bell },
  { to: "/customer/affiliate", label: "Affiliate program", icon: HeartHandshake },
  { to: "/customer/settings", label: "Account settings", icon: SettingsIcon },
];

export function CustomerFrame({ active, title, description, children }) {
  const { user } = useAuth();
  return (
    <div className="page-shell customer-page">
      <div className="customer-heading">
        <div>
          <span className="eyebrow">Your ProfitLink account</span>
          <h1>{title}</h1>
          <p>{description}</p>
        </div>
        <Link className="button button-outline customer-browse-link" to="/products">Browse products <ArrowRight size={15} /></Link>
      </div>
      <div className="customer-layout">
        <aside className="customer-sidebar">
          <div className="customer-sidebar-user">
            <span className="customer-avatar">{user?.firstName?.[0] || "P"}</span>
            <span><strong>{user?.firstName} {user?.lastName}</strong><small>{user?.email}</small></span>
          </div>
          <nav aria-label="Customer account">
            {customerLinks.map(({ to, label, icon: Icon, end }) => (
              <NavLink key={to} to={to} end={end} className={({ isActive }) => `customer-nav-link${isActive || active === to ? " active" : ""}`}>
                <Icon size={17} /> {label}<ChevronRight size={14} className="customer-nav-arrow" />
              </NavLink>
            ))}
          </nav>
          <div className="customer-sidebar-help">
            <span>Need a hand?</span>
            <Link to="/support">Contact support <ArrowUpRight size={13} /></Link>
          </div>
        </aside>
        <section className="customer-content">{children}</section>
      </div>
    </div>
  );
}
