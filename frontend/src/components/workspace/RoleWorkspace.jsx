import { useEffect, useMemo, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  FiActivity,
  FiArrowDownRight,
  FiArrowUpRight,
  FiBarChart2,
  FiBell,
  FiBriefcase,
  FiCheck,
  FiChevronDown,
  FiClock,
  FiCreditCard,
  FiDownload,
  FiFileText,
  FiFilter,
  FiGrid,
  FiLayers,
  FiLifeBuoy,
  FiLogOut,
  FiMenu,
  FiMoreHorizontal,
  FiPackage,
  FiPlus,
  FiRefreshCw,
  FiSearch,
  FiSettings,
  FiShare2,
  FiShield,
  FiUploadCloud,
  FiUsers,
  FiX,
} from "react-icons/fi";
import { useAuth } from "../../auth/AuthContext.jsx";
import { Brand } from "../Brand.jsx";
import "../../workspace.css";

const icons = {
  overview: FiGrid,
  reports: FiBarChart2,
  vendors: FiBriefcase,
  products: FiPackage,
  categories: FiLayers,
  affiliates: FiShare2,
  users: FiUsers,
  commissions: FiCreditCard,
  transactions: FiActivity,
  refunds: FiRefreshCw,
  withdrawals: FiArrowDownRight,
  settlements: FiCreditCard,
  recovery: FiRefreshCw,
  audit: FiShield,
  upload: FiUploadCloud,
  sales: FiBarChart2,
  profile: FiSettings,
  support: FiLifeBuoy,
  referrals: FiShare2,
  network: FiUsers,
  settings: FiSettings,
};

const roleWorkspaces = {
  admin: {
    name: "Administration",
    base: "/admin",
    description: "Platform operations and marketplace oversight.",
    nav: [
      ["overview", "Overview"], ["reports", "Financial reports"],
      ["vendors", "Vendor approvals"], ["products", "Product approvals"],
      ["categories", "Categories"], ["affiliates", "Affiliate approvals"],
      ["users", "User management"], ["commissions", "Commission rules"],
      ["transactions", "Transactions"], ["refunds", "Refunds"],
      ["withdrawals", "Withdrawals"], ["settlements", "Settlements"],
      ["recovery", "Recovery & reconciliation"], ["audit", "Sessions & audit logs"],
    ],
  },
  vendor: {
    name: "Vendor studio",
    base: "/vendor",
    description: "Manage your products, sales, and earnings.",
    nav: [
      ["overview", "Overview"], ["products", "My products"],
      ["upload", "Upload product"], ["sales", "Sales & earnings"],
      ["settlements", "Settlements"], ["profile", "Profile & settings"],
      ["support", "Support"],
    ],
  },
  affiliate: {
    name: "Affiliate studio",
    base: "/affiliate",
    description: "Track referrals, commissions, and payouts.",
    nav: [
      ["overview", "Overview"], ["referrals", "My referrals"],
      ["network", "Affiliate network"], ["commissions", "Commissions"],
      ["withdrawals", "Withdrawals & bank"], ["settings", "Settings"],
      ["support", "Support"],
    ],
  },
};

const sampleRows = {
  admin: {
    vendors: [
      ["Studio North", "hello@studionorth.test", "Pending", "3 products", "Dec 29, 2026"],
      ["Kora Learning", "team@koralearn.test", "Approved", "8 products", "Dec 27, 2026"],
      ["Aster Digital", "ops@asterdigital.test", "Under review", "2 products", "Dec 26, 2026"],
      ["Mosaic Works", "info@mosaicworks.test", "Pending", "5 products", "Dec 24, 2026"],
      ["Brightpath", "contact@brightpath.test", "Approved", "11 products", "Dec 20, 2026"],
      ["Nia Studio", "team@niastudio.test", "Rejected", "1 product", "Dec 18, 2026"],
    ],
    products: [
      ["Creator Launch Kit", "Studio North · Templates", "Pending", "₦18,500", "Dec 29, 2026"],
      ["Brand Story Workbook", "Kora Learning · E-book", "Pending", "₦7,200", "Dec 28, 2026"],
      ["Focus Planner", "Aster Digital · Productivity", "Approved", "₦4,500", "Dec 26, 2026"],
      ["Social Content System", "Mosaic Works · Templates", "Rejected", "₦12,000", "Dec 22, 2026"],
      ["Freelance Finance Guide", "Brightpath · Course", "Pending", "₦9,800", "Dec 21, 2026"],
    ],
    categories: [
      ["Design resources", "86 products", "Active", "—", "Dec 18, 2026"],
      ["Business & finance", "42 products", "Active", "—", "Dec 15, 2026"],
      ["Learning", "31 products", "Active", "—", "Dec 10, 2026"],
      ["Productivity", "28 products", "Active", "—", "Dec 06, 2026"],
    ],
    affiliates: [
      ["Amara Okafor", "Main affiliate · 34 referrals", "Pending", "₦42,500", "Dec 29, 2026"],
      ["Tunde Bello", "Sub-affiliate · 12 referrals", "Approved", "₦18,200", "Dec 27, 2026"],
      ["Zainab Musa", "Main affiliate · 9 referrals", "Pending", "₦11,400", "Dec 25, 2026"],
      ["David James", "Third-party · 5 referrals", "Suspended", "₦3,100", "Dec 22, 2026"],
    ],
    users: [
      ["Ada Nwosu", "ada@example.test · Customer", "Active", "4 purchases", "Dec 29, 2026"],
      ["Ifeanyi Udo", "ifeanyi@example.test · Vendor", "Active", "6 products", "Dec 27, 2026"],
      ["Mariam Yusuf", "mariam@example.test · Affiliate", "Suspended", "Review required", "Dec 26, 2026"],
      ["Kelechi Obi", "kelechi@example.test · Customer", "Active", "2 purchases", "Dec 24, 2026"],
    ],
    transactions: [
      ["PL-20483", "Creator Launch Kit · Ada Nwosu", "Successful", "₦18,500", "Dec 29, 2026"],
      ["PL-20482", "Brand Story Workbook · Kelechi Obi", "Successful", "₦7,200", "Dec 29, 2026"],
      ["PL-20481", "Focus Planner · Sade Ali", "Pending", "₦4,500", "Dec 28, 2026"],
      ["PL-20480", "Content System · Kunle Ojo", "Failed", "₦12,000", "Dec 28, 2026"],
    ],
    withdrawals: [
      ["WD-1182", "Amara Okafor · GTBank", "Pending review", "₦42,500", "Dec 29, 2026"],
      ["WD-1181", "Tunde Bello · Access Bank", "Approved", "₦18,200", "Dec 28, 2026"],
      ["WD-1180", "Brightpath · Zenith Bank", "Processing", "₦86,000", "Dec 27, 2026"],
    ],
    settlements: [
      ["ST-882", "Kora Learning · 8 sales", "Pending review", "₦128,000", "Dec 29, 2026"],
      ["ST-881", "Brightpath · 14 sales", "Processing", "₦206,500", "Dec 27, 2026"],
      ["ST-880", "Mosaic Works · 5 sales", "Paid", "₦74,000", "Dec 22, 2026"],
    ],
    refunds: [
      ["RF-221", "PL-20441 · Duplicate payment", "Pending review", "₦7,200", "Dec 29, 2026"],
      ["RF-220", "PL-20382 · Product issue", "Approved", "₦18,500", "Dec 28, 2026"],
      ["RF-219", "PL-20374 · Customer request", "Rejected", "₦4,500", "Dec 26, 2026"],
    ],
    recovery: [
      ["RC-042", "Payment verification retry", "Needs review", "1 transaction", "Dec 29, 2026"],
      ["RC-041", "Unmatched Paystack event", "Investigating", "2 events", "Dec 28, 2026"],
      ["RC-040", "Download access reconciliation", "Resolved", "3 purchases", "Dec 27, 2026"],
    ],
    audit: [
      ["Admin sign-in", "admin@example.test · New browser", "Review", "Session", "Dec 29, 2026"],
      ["Commission rule updated", "A. Admin · Rate changed", "Logged", "Settings", "Dec 28, 2026"],
      ["Vendor approval", "M. Admin · Kora Learning", "Logged", "Approval", "Dec 27, 2026"],
    ],
    commissions: [
      ["Digital products · Standard", "Main affiliate commission", "Active", "10%", "Dec 26, 2026"],
      ["Sub-affiliate share", "Paid from main affiliate allocation", "Active", "3%", "Dec 26, 2026"],
      ["Launch promotion", "Limited-time rule · Ends Jan 31", "Scheduled", "15%", "Dec 20, 2026"],
    ],
    reports: [
      ["Gross sales report", "All channels · December 2026", "Ready", "₦4.82m", "Dec 30, 2026"],
      ["Commission liability", "Affiliate network · December 2026", "Ready", "₦386,400", "Dec 30, 2026"],
      ["Refund summary", "Approved and pending requests", "Ready", "₦30,200", "Dec 29, 2026"],
    ],
    overview: [],
  },
  vendor: {
    products: [
      ["Creator Launch Kit", "Templates · 82 sales", "Approved", "₦18,500", "Dec 29, 2026"],
      ["Brand Story Workbook", "E-book · 41 sales", "Pending", "₦7,200", "Dec 28, 2026"],
      ["Focus Planner", "Productivity · 19 sales", "Rejected", "₦4,500", "Dec 26, 2026"],
      ["Social Content System", "Templates · 12 sales", "Approved", "₦12,000", "Dec 22, 2026"],
    ],
    sales: [
      ["Creator Launch Kit", "Order PL-20483 · Ada Nwosu", "Successful", "₦18,500", "Dec 29, 2026"],
      ["Brand Story Workbook", "Order PL-20482 · Kelechi Obi", "Successful", "₦7,200", "Dec 29, 2026"],
      ["Focus Planner", "Order PL-20481 · Sade Ali", "Pending", "₦4,500", "Dec 28, 2026"],
    ],
    settlements: [
      ["ST-882", "8 sales · payout evidence required", "Pending review", "₦128,000", "Dec 29, 2026"],
      ["ST-871", "5 sales · bank transfer", "Paid", "₦74,000", "Dec 22, 2026"],
    ],
    overview: [],
    upload: [],
    profile: [],
    support: [],
  },
  affiliate: {
    referrals: [
      ["Ada Nwosu", "Creator Launch Kit · PL-20483", "Converted", "₦1,850", "Dec 29, 2026"],
      ["Kelechi Obi", "Brand Story Workbook · PL-20482", "Converted", "₦720", "Dec 29, 2026"],
      ["Sade Ali", "Focus Planner · Link opened", "Pending", "₦0", "Dec 28, 2026"],
      ["Tobi Akin", "Creator Launch Kit · Link opened", "Pending", "₦0", "Dec 27, 2026"],
    ],
    network: [
      ["Tunde Bello", "Sub-affiliate · 12 referrals", "Active", "₦18,200", "Dec 27, 2026"],
      ["Zainab Musa", "Sub-affiliate · 9 referrals", "Active", "₦11,400", "Dec 25, 2026"],
      ["David James", "Third-party · 5 referrals", "Pending", "₦3,100", "Dec 22, 2026"],
    ],
    commissions: [
      ["Creator Launch Kit", "Order PL-20483 · Main affiliate", "Earned", "₦1,850", "Dec 29, 2026"],
      ["Brand Story Workbook", "Order PL-20482 · Sub-affiliate share", "Earned", "₦720", "Dec 29, 2026"],
      ["Focus Planner", "Awaiting payment verification", "Pending", "₦0", "Dec 28, 2026"],
    ],
    withdrawals: [
      ["WD-1182", "Bank payout · GTBank •••• 0284", "Pending review", "₦42,500", "Dec 29, 2026"],
      ["WD-1104", "Bank payout · GTBank •••• 0284", "Paid", "₦30,000", "Dec 15, 2026"],
    ],
    overview: [],
    settings: [],
    support: [],
  },
};

const stats = {
  admin: [
    ["Gross sales", "₦4.82m", "+12.8%", "up"],
    ["Platform revenue", "₦612k", "+8.4%", "up"],
    ["Pending approvals", "18", "Needs attention", "neutral"],
    ["Active customers", "2,408", "+6.2%", "up"],
  ],
  vendor: [
    ["Net earnings", "₦384,500", "+14.2%", "up"],
    ["Product sales", "126", "+9 this month", "up"],
    ["Published products", "8", "2 in review", "neutral"],
    ["Available balance", "₦128,000", "Ready for settlement", "neutral"],
  ],
  affiliate: [
    ["Total earnings", "₦86,420", "+18.4%", "up"],
    ["Conversions", "47", "+6 this month", "up"],
    ["Network referrals", "126", "Across 8 affiliates", "neutral"],
    ["Available balance", "₦42,500", "Ready to withdraw", "neutral"],
  ],
};

const chartBars = [48, 65, 53, 78, 62, 91, 73, 84, 58, 76, 96, 68];
const chartLabels = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function getSectionRows(area, section) {
  const rows = sampleRows[area][section] || sampleRows[area].overview;
  return rows.map(([name, details, status, value, date], index) => ({
    id: `${area}-${section}-${index}`,
    name,
    details,
    status,
    value,
    date,
  }));
}

function titleCase(value) {
  return value.replace(/-/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function StatusBadge({ children }) {
  const status = String(children || "Active").toLowerCase();
  const tone = /approved|active|paid|success|converted|earned|logged/.test(status)
    ? "positive"
    : /reject|suspend|fail|error/.test(status)
      ? "negative"
      : /pending|review|processing|investigat|scheduled|needs/.test(status)
        ? "warning"
        : "neutral";
  return <span className={`workspace-status ${tone}`}><i />{children}</span>;
}

function MetricChart({ area }) {
  return (
    <section className="workspace-card workspace-chart-card">
      <div className="workspace-card-head">
        <div><span className="workspace-kicker">Performance</span><h2>{area === "admin" ? "Marketplace volume" : area === "vendor" ? "Sales activity" : "Commission activity"}</h2></div>
        <select aria-label="Chart range" defaultValue="12 months"><option>12 months</option><option>30 days</option><option>7 days</option></select>
      </div>
      <div className="workspace-chart">
        {chartBars.map((height, index) => (
          <div className="workspace-chart-column" key={chartLabels[index]}>
            <div className="workspace-chart-bar-wrap"><span style={{ height: `${height}%` }} className={index === 10 ? "highlight" : ""} /></div>
            <small>{chartLabels[index]}</small>
          </div>
        ))}
      </div>
      <div className="workspace-chart-foot"><span><i />This year</span><strong>{area === "admin" ? "₦4,820,400" : area === "vendor" ? "₦384,500" : "₦86,420"}</strong></div>
    </section>
  );
}

function WorkspaceTable({ rows, onAction, onExport, onRefresh, loading, query, setQuery, status, setStatus }) {
  const [page, setPage] = useState(1);
  const filtered = useMemo(() => rows.filter((row) => {
    const matchesQuery = Object.values(row).join(" ").toLowerCase().includes(query.toLowerCase());
    const matchesStatus = status === "All statuses" || row.status.toLowerCase().includes(status.toLowerCase());
    return matchesQuery && matchesStatus;
  }), [rows, query, status]);
  const pageSize = 5;
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const visible = filtered.slice((page - 1) * pageSize, page * pageSize);

  useEffect(() => setPage(1), [query, status]);

  return (
    <section className="workspace-card workspace-table-card">
      <div className="workspace-card-head table-card-head">
        <div><span className="workspace-kicker">Workspace records</span><h2>Recent activity</h2></div>
        <div className="workspace-table-tools">
          <label className="workspace-filter-select"><FiFilter size={14} /><select value={status} onChange={(event) => setStatus(event.target.value)} aria-label="Filter by status"><option>All statuses</option><option>Pending</option><option>Approved</option><option>Paid</option><option>Rejected</option></select></label>
          <button className="workspace-icon-button" onClick={onRefresh} aria-label="Refresh records"><FiRefreshCw size={15} /></button>
          <button className="workspace-button secondary export-button" onClick={onExport}><FiDownload size={15} /> Export</button>
        </div>
      </div>
      {loading ? (
        <div className="workspace-state"><span className="workspace-spinner" /> Loading workspace records…</div>
      ) : visible.length === 0 ? (
        <div className="workspace-state empty"><FiFileText size={23} /><strong>No matching records</strong><span>Try changing the search or status filter.</span></div>
      ) : (
        <>
          <div className="workspace-table-scroll">
            <table className="workspace-table">
              <thead><tr><th>Item</th><th>Details</th><th>Status</th><th>Amount / count</th><th>Updated</th><th aria-label="Actions" /></tr></thead>
              <tbody>
                {visible.map((row) => (
                  <tr key={row.id}>
                    <td><strong>{row.name}</strong><small>{row.id.toUpperCase()}</small></td>
                    <td className="workspace-detail-cell">{row.details}</td>
                    <td><StatusBadge>{row.status}</StatusBadge></td>
                    <td className="workspace-value">{row.value}</td>
                    <td className="workspace-date">{row.date}</td>
                    <td><button className="workspace-icon-button row-action" aria-label={`Manage ${row.name}`} onClick={() => onAction(row)}><FiMoreHorizontal size={17} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="workspace-table-footer"><span>Showing {Math.min((page - 1) * pageSize + 1, filtered.length)}–{Math.min(page * pageSize, filtered.length)} of {filtered.length}</span><div><button disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</button><span>Page {page} of {totalPages}</span><button disabled={page >= totalPages} onClick={() => setPage((value) => value + 1)}>Next</button></div></div>
        </>
      )}
    </section>
  );
}

export function RoleWorkspace({ area }) {
  const config = roleWorkspaces[area];
  const location = useLocation();
  const navigate = useNavigate();
  const { user, clearSession } = useAuth();
  const normalizedRole = String(user?.role || "")
    .replace(/([a-z\d])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .replace(/[_\s]+/g, "-");
  const sectionSlug = location.pathname.slice(config.base.length).split("/").filter(Boolean)[0] || "overview";
  const activeSection = config.nav.find(([slug]) => slug === sectionSlug) || config.nav[0];
  const section = activeSection[0];
  const [records, setRecords] = useState(() => Object.fromEntries(config.nav.map(([slug]) => [slug, getSectionRows(area, slug)])));
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("All statuses");
  const [menuOpen, setMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [dialog, setDialog] = useState(null);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [selectedUser, setSelectedUser] = useState(null);
  const [dialogValue, setDialogValue] = useState("");
  const [toast, setToast] = useState(null);
  const [loading, setLoading] = useState(false);
  const [formError, setFormError] = useState("");
  const [product, setProduct] = useState({ title: "", description: "", price: "", category: "" });
  const [productFile, setProductFile] = useState(null);
  const [supportMessage, setSupportMessage] = useState("");

  const pageTitle = section === "overview" ? `${config.name} overview` : titleCase(section);
  const pageDescription = section === "overview"
    ? config.description
    : `${config.nav.find(([slug]) => slug === section)?.[1] || pageTitle} and related ${area} workspace activity.`;

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const showToast = (message, type = "success") => setToast({ message, type });
  const rows = records[section] || [];

  const handleExport = () => {
    const exportRows = section === "overview"
      ? records[area === "admin" ? "transactions" : area === "vendor" ? "sales" : "commissions"] || []
      : rows;
    if (!exportRows.length) {
      showToast("There are no records on this page to export.", "error");
      return;
    }
    const headings = ["Item", "Details", "Status", "Amount or count", "Updated"];
    const csvRows = [headings, ...exportRows.map(({ name, details, status, value, date }) => [name, details, status, value, date])];
    const csv = csvRows.map((row) => row.map((field) => `"${String(field).replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `profitlink-${area}-${section}-demo.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
    showToast("Demo data exported as CSV.");
  };

  const refreshRecords = () => {
    setLoading(true);
    window.setTimeout(() => {
      setLoading(false);
      showToast("Demo workspace refreshed.");
    }, 350);
  };

  const handleRowAction = (row) => {
    if (area === "vendor" && section === "products") {
      setSelectedProduct(row);
      return;
    }
    if (area === "admin" && section === "users") {
      setSelectedUser(row);
      return;
    }
    setDialog({ kind: "row", row, title: `Manage ${row.name}` });
  };

  const replaceProductFile = (row, file) => {
    if (!file) return;
    setRecords((current) => ({
      ...current,
      products: current.products.map((item) => item.id === row.id
        ? { ...item, details: `${item.details} · Replacement: ${file.name}`, status: "Pending approval" }
        : item),
    }));
    setSelectedProduct(null);
    setSelectedUser(null);
    setDialog(null);
    showToast("Replacement is reflected in the local preview only; no file was uploaded.");
  };

  const updateRowStatus = (row, nextStatus) => {
    setRecords((current) => ({
      ...current,
      [section]: current[section].map((item) => item.id === row.id ? { ...item, status: nextStatus } : item),
    }));
    setSelectedProduct(null);
    setSelectedUser(null);
    setDialog(null);
    showToast(`${row.name} marked ${nextStatus.toLowerCase()}. Demo change only.`);
  };

  const openCreateDialog = () => {
    setFormError("");
    setDialogValue("");
    setDialog({ kind: "create", title: section === "withdrawals" ? "Request a withdrawal" : section === "settlements" ? "Request a settlement" : `Add ${titleCase(section).toLowerCase()}` });
  };

  const saveGenericDialog = (event) => {
    event.preventDefault();
    if (!dialogValue.trim()) {
      setFormError("Enter a name or reference before continuing.");
      return;
    }
    const newRow = {
      id: `${area}-${section}-${Date.now()}`,
      name: dialogValue.trim(),
      details: "Added in this browser demo",
      status: section === "withdrawals" || section === "settlements" ? "Pending review" : "Pending",
      value: "—",
      date: new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date()),
    };
    setRecords((current) => ({ ...current, [section]: [newRow, ...(current[section] || [])] }));
    setDialog(null);
    setDialogValue("");
    setFormError("");
    showToast("Added to the local demo list; not sent to the platform.");
  };

  const saveProduct = (event) => {
    event.preventDefault();
    if (!product.title.trim() || !product.description.trim() || !product.price || !product.category || !productFile) {
      setFormError("Complete each field and choose a product file to continue.");
      return;
    }
    const newProduct = {
      id: `vendor-products-${Date.now()}`,
      name: product.title.trim(),
      details: `${product.category} · ${productFile.name}`,
      status: "Pending approval",
      value: `₦${Number(product.price).toLocaleString("en-NG")}`,
      date: new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date()),
    };
    setRecords((current) => ({ ...current, products: [newProduct, ...(current.products || [])] }));
    setProduct({ title: "", description: "", price: "", category: "" });
    setProductFile(null);
    setFormError("");
    showToast("Product added to the local demo list. It was not uploaded or submitted.");
  };

  const copyReferral = async () => {
    const code = user?.referralCode || "DEMO-LINK";
    const url = `${window.location.origin}/r/${code}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast("Referral link copied.");
    } catch {
      showToast("Clipboard access is unavailable. Select and copy the link manually.", "error");
    }
  };

  const logout = () => {
    clearSession();
    navigate("/login", { replace: true });
  };

  const openPrimary = () => {
    if (area === "vendor" && section === "products") {
      navigate("/vendor/upload");
      return;
    }
    if (area === "vendor" && section === "upload") {
      document.getElementById("vendor-product-title")?.focus();
      return;
    }
    if (section === "support") {
      if (!supportMessage.trim()) {
        setFormError("Write a message before sending.");
        return;
      }
      setSupportMessage("");
      setFormError("");
      showToast("Message saved in this demo only. It was not sent to support.");
      return;
    }
    openCreateDialog();
  };

  const primaryLabel = section === "overview"
    ? (area === "admin" ? "View reports" : area === "vendor" ? "View sales" : "View commissions")
    : area === "admin" && section === "categories" ? "Add category"
    : area === "admin" && ["vendors", "products", "affiliates"].includes(section) ? "Show pending"
      : ["withdrawals", "settlements"].includes(section) ? "Request payout"
        : area === "vendor" && section === "products" ? "Upload product"
          : area === "vendor" && section === "upload" ? "Start product details"
            : section === "support" ? "Send message"
              : ["reports", "transactions", "audit", "recovery", "sales", "commissions", "network"].includes(section) ? "Export report"
                : section === "referrals" ? "Copy referral link"
                  : ["profile", "settings"].includes(section) ? "Save settings"
                    : `Add ${titleCase(section).toLowerCase()}`;

  const onPrimaryClick = () => {
    if (section === "overview") {
      navigate(`${config.base}/${area === "admin" ? "reports" : area === "vendor" ? "sales" : "commissions"}`);
      return;
    }
    if (area === "admin" && ["vendors", "products", "affiliates"].includes(section)) {
      setStatusFilter("Pending");
      return;
    }
    if (section === "referrals" && area === "affiliate") {
      copyReferral();
      return;
    }
    if (["reports", "transactions", "audit", "recovery", "sales", "commissions", "network"].includes(section)) {
      handleExport();
      return;
    }
    if (["profile", "settings"].includes(section)) {
      showToast("Use the form below to save a local preview.");
      return;
    }
    openPrimary();
  };

  return (
    <div className="workspace-app">
      {menuOpen && <button className="workspace-scrim" aria-label="Close navigation" onClick={() => setMenuOpen(false)} />}
      <aside className={`workspace-sidebar${menuOpen ? " open" : ""}`}>
        <div className="workspace-brand-row"><Brand /><button className="workspace-icon-button workspace-mobile-close" aria-label="Close navigation" onClick={() => setMenuOpen(false)}><FiX /></button></div>
        <div className="workspace-account">
          <span className="workspace-avatar">{(user?.firstName || user?.name || "P").slice(0, 1).toUpperCase()}</span>
          <span><strong>{[user?.firstName, user?.lastName].filter(Boolean).join(" ") || user?.name || "ProfitLink member"}</strong><small>{config.name}</small></span>
        </div>
        <span className="workspace-nav-label">WORKSPACE</span>
        <nav className="workspace-nav" aria-label={`${config.name} navigation`}>
          {config.nav.map(([slug, label]) => {
            const Icon = icons[slug] || FiGrid;
            const to = slug === "overview" ? config.base : `${config.base}/${slug}`;
            return <NavLink key={slug} to={to} end={slug === "overview"} onClick={() => setMenuOpen(false)} className={({ isActive }) => `workspace-nav-link${isActive ? " active" : ""}`}><Icon size={17} /><span>{label}</span>{slug === "vendors" && area === "admin" && <em>4</em>}</NavLink>;
          })}
        </nav>
        <div className="workspace-sidebar-bottom">
          <Link to="/support"><FiLifeBuoy size={16} />Help & support</Link>
          <button onClick={logout}><FiLogOut size={16} />Sign out</button>
          <small>ProfitLink workspace · UI preview</small>
        </div>
      </aside>
      <div className="workspace-main">
        <header className="workspace-topbar">
          <div className="workspace-topbar-left"><button className="workspace-icon-button workspace-mobile-menu" onClick={() => setMenuOpen(true)} aria-label="Open navigation"><FiMenu size={19} /></button><div className="workspace-breadcrumb"><span>{config.name}</span><b>/</b><strong>{activeSection[1]}</strong></div></div>
          <div className="workspace-top-actions">
            <label className="workspace-search"><FiSearch size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search this page…" aria-label="Search current page" /><kbd>⌘ K</kbd></label>
            <div className="workspace-popover-wrap">
              <button className={`workspace-icon-button notification-button${notificationsOpen ? " selected" : ""}`} aria-label="Notifications" onClick={() => { setNotificationsOpen((open) => !open); setAccountOpen(false); }}><FiBell size={18} /><i /></button>
              {notificationsOpen && <div className="workspace-popover"><strong>Notifications</strong><p><FiClock /> 4 vendor applications are waiting for review.</p><p><FiActivity /> Your latest workspace activity is demo data.</p><button onClick={() => setNotificationsOpen(false)}>Close</button></div>}
            </div>
            <div className="workspace-popover-wrap">
              <button className="workspace-account-menu" onClick={() => { setAccountOpen((open) => !open); setNotificationsOpen(false); }} aria-expanded={accountOpen}><span className="workspace-avatar small">{(user?.firstName || user?.name || "P").slice(0, 1).toUpperCase()}</span><span className="workspace-account-name">{user?.firstName || user?.name || "Account"}</span><FiChevronDown size={14} /></button>
              {accountOpen && <div className="workspace-popover account-popover"><strong>{user?.email || "Signed-in account"}</strong><Link to={area === "vendor" ? "/vendor/profile" : area === "affiliate" ? "/affiliate/settings" : "/admin/users"} onClick={() => setAccountOpen(false)}>Account settings</Link><button onClick={logout}><FiLogOut />Sign out</button></div>}
            </div>
          </div>
        </header>

        <main className="workspace-content">
          <div className="workspace-page-heading">
            <div><div className="workspace-heading-kicker"><span className="workspace-live-dot" />{config.name}</div><h1>{pageTitle}</h1><p>{pageDescription}</p></div>
            <div className="workspace-heading-actions"><button className="workspace-button secondary" onClick={refreshRecords}><FiRefreshCw size={15} />Refresh</button><button className="workspace-button primary" onClick={onPrimaryClick}>{section === "upload" ? <FiUploadCloud size={16} /> : <FiPlus size={16} />}{primaryLabel}<FiArrowUpRight size={14} /></button></div>
          </div>

          <div className="workspace-demo-note"><FiShield size={15} /><span><strong>Frontend preview:</strong> Sample figures and actions are local to this browser and are not saved to the platform.</span><button aria-label="Dismiss notice" onClick={(event) => event.currentTarget.parentElement.remove()}><FiX size={15} /></button></div>

          {(section === "overview" || section === "reports") && <>
            <div className="workspace-metrics">{stats[area].map(([label, value, change, tone]) => <article className="workspace-metric" key={label}><div><span>{label}</span><button className="workspace-icon-button" aria-label={`More about ${label}`} onClick={() => showToast(`${label}: illustrative demo metric.`)}><FiMoreHorizontal size={17} /></button></div><strong>{value}</strong><small className={tone === "up" ? "metric-up" : ""}>{tone === "up" ? <FiArrowUpRight size={13} /> : <FiClock size={13} />}{change}</small></article>)}</div>
            <div className="workspace-overview-grid"><MetricChart area={area} /><section className="workspace-card workspace-quick-card"><div className="workspace-card-head"><div><span className="workspace-kicker">Shortcuts</span><h2>Quick actions</h2></div></div>{config.nav.filter(([slug]) => slug !== "overview").slice(0, 5).map(([slug, label]) => { const Icon = icons[slug] || FiGrid; const to = slug === "overview" ? config.base : `${config.base}/${slug}`; return <Link key={slug} to={to}><span className="quick-icon"><Icon size={16} /></span><span><strong>{label}</strong><small>Open workspace</small></span><FiArrowUpRight size={15} /></Link>; })}</section></div>
          </>}

          {area === "vendor" && section === "upload" && <section className="workspace-card workspace-form-card">
            <div className="workspace-card-head"><div><span className="workspace-kicker">Product listing</span><h2>Product details</h2><p>Enter the product information and choose a file to preview the upload flow.</p></div></div>
            {formError && <div className="workspace-inline-error" role="alert">{formError}</div>}
            <form className="workspace-product-form" onSubmit={saveProduct}>
              <label>Product title<input id="vendor-product-title" value={product.title} onChange={(event) => setProduct({ ...product, title: event.target.value })} placeholder="e.g. Creator Launch Kit" required /></label>
              <label>Category<select value={product.category} onChange={(event) => setProduct({ ...product, category: event.target.value })} required><option value="">Choose a category</option><option>Design resources</option><option>Business & finance</option><option>Learning</option><option>Productivity</option></select></label>
              <label className="wide">Description<textarea value={product.description} onChange={(event) => setProduct({ ...product, description: event.target.value })} rows="4" placeholder="Describe what customers receive…" required /></label>
              <label>Price (NGN)<input type="number" min="1" value={product.price} onChange={(event) => setProduct({ ...product, price: event.target.value })} placeholder="15000" required /></label>
              <label className="workspace-file-drop" onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); setProductFile(event.dataTransfer.files?.[0] || null); }}><FiUploadCloud size={21} /><strong>{productFile ? productFile.name : "Choose or drop your product file"}</strong><small>ZIP, PDF, video, or other digital file</small><input type="file" onChange={(event) => setProductFile(event.target.files?.[0] || null)} /><span>Browse files</span></label>
              <div className="workspace-form-actions"><button type="button" className="workspace-button secondary" onClick={() => { setProduct({ title: "", description: "", price: "", category: "" }); setProductFile(null); }}>Clear form</button><button type="submit" className="workspace-button primary"><FiUploadCloud size={16} />Preview submission</button></div>
            </form>
          </section>}

          {area === "affiliate" && section === "referrals" && <section className="workspace-card workspace-referral-card"><div><span className="workspace-kicker">Your referral link</span><h2>Share a product. Earn a commission.</h2><p>This sample link is shown for UI preview. Real referral attribution requires an active platform link.</p></div><div className="workspace-referral-control"><input readOnly value={`${window.location.origin}/r/${user?.referralCode || "DEMO-LINK"}`} aria-label="Referral link" /><button className="workspace-button primary" onClick={copyReferral}><FiShare2 size={15} />Copy link</button></div></section>}

          {area === "affiliate" && section === "network" && <section className="workspace-network-grid"><article><span className="workspace-network-node main">You · Main affiliate</span><div className="network-branch"><span /><span /></div><div className="network-children"><span>Sub-affiliate · Tunde Bello</span><span>Sub-affiliate · Zainab Musa</span><span>Third-party affiliate · David James</span></div><p>Network hierarchy preview. Names and counts are sample data.</p></article><article className="workspace-card"><span className="workspace-kicker">Network summary</span><h2>Growing together</h2><div className="workspace-network-stats"><span><strong>8</strong>Active affiliates</span><span><strong>126</strong>Total referrals</span><span><strong>₦31,200</strong>Network commissions</span></div></article></section>}

          {["withdrawals", "settlements"].includes(section) && <section className="workspace-card workspace-payout-card"><div><span className="workspace-kicker">Payout setup</span><h2>{area === "vendor" ? "Settlement preferences" : area === "admin" ? "Payout review" : "Withdrawal details"}</h2><p>Manage payout requests and attach evidence in this interface preview. Changes are not submitted to the platform.</p></div><div className="workspace-payout-info"><span><FiCreditCard />Example bank</span><strong>GTBank ·•••• 0284</strong><button className="workspace-button secondary" onClick={() => showToast("This masked beneficiary is sample data. Use the beneficiary form below to preview account details.")}>Details</button></div><label className="workspace-evidence"><FiUploadCloud size={17} />Attach payout evidence<input type="file" onChange={(event) => showToast(event.target.files?.[0] ? `${event.target.files[0].name} selected for this preview.` : "No file selected.", event.target.files?.[0] ? "success" : "error")} /></label></section>}

          {area === "vendor" && section === "profile" && <section className="workspace-card workspace-form-card"><div className="workspace-card-head"><div><span className="workspace-kicker">Account</span><h2>Vendor profile & settings</h2><p>Update a local preview of your public vendor profile.</p></div></div><form className="workspace-product-form" onSubmit={(event) => { event.preventDefault(); showToast("Profile changes are local to this preview and were not saved."); }}><label>Display name<input defaultValue={user?.firstName ? `${user.firstName} Studio` : "My digital studio"} required /></label><label>Contact email<input type="email" defaultValue={user?.email || ""} required /></label><label className="wide">About your store<textarea rows="4" defaultValue="Digital products created with care." /></label><div className="workspace-form-actions"><button className="workspace-button primary" type="submit"><FiCheck size={15} />Save preview</button></div></form></section>}

          {(area === "affiliate" && section === "settings") && <section className="workspace-card workspace-form-card"><div className="workspace-card-head"><div><span className="workspace-kicker">Affiliate account</span><h2>Profile and preferences</h2><p>Manage how your affiliate profile appears in this local preview.</p></div></div><form className="workspace-product-form" onSubmit={(event) => { event.preventDefault(); showToast("Settings are local to this preview and were not saved."); }}><label>Display name<input defaultValue={user?.firstName || ""} required /></label><label>Contact email<input type="email" defaultValue={user?.email || ""} required /></label><label>Withdrawal frequency<select defaultValue="Monthly"><option>Weekly</option><option>Monthly</option><option>Manual request</option></select></label><label>Preferred currency<select defaultValue="NGN"><option>NGN</option><option>USD</option></select></label><div className="workspace-form-actions"><button className="workspace-button primary" type="submit"><FiCheck size={15} />Save preview</button></div></form></section>}

          {area === "affiliate" && section === "settings" && !["affiliate", "main-affiliate"].includes(normalizedRole) && <section className="workspace-card workspace-upgrade-card"><div><span className="workspace-kicker">Grow your network</span><h2>Upgrade to a main affiliate</h2><p>Request a review for main-affiliate access. This preview does not submit an application.</p></div><button className="workspace-button primary" onClick={() => { setDialogValue(""); setDialog({ kind: "create", title: "Request main affiliate upgrade" }); }}><FiArrowUpRight size={15} />Request upgrade</button></section>}

          {area === "affiliate" && section === "withdrawals" && <section className="workspace-card workspace-form-card"><div className="workspace-card-head"><div><span className="workspace-kicker">Beneficiary</span><h2>Bank account details</h2><p>Demo form only: information entered here is not saved or sent anywhere.</p></div></div><form className="workspace-product-form" onSubmit={(event) => { event.preventDefault(); showToast("Beneficiary form validated in the browser only; nothing was saved."); }}><label>Bank<select defaultValue=""><option value="" disabled>Select bank</option><option>GTBank</option><option>Access Bank</option><option>Zenith Bank</option><option>First Bank</option></select></label><label>Account holder<input placeholder="Beneficiary name" required /></label><label className="wide">Account number<input inputMode="numeric" minLength="10" maxLength="10" pattern="[0-9]{10}" placeholder="10-digit account number" required /></label><div className="workspace-form-actions"><button className="workspace-button primary" type="submit"><FiCheck size={15} />Validate details</button></div></form></section>}

          {section === "support" && <section className="workspace-card workspace-form-card"><div className="workspace-card-head"><div><span className="workspace-kicker">We’re here to help</span><h2>Contact support</h2><p>This frontend-only form demonstrates validation; it does not send a message.</p></div></div>{formError && <div className="workspace-inline-error" role="alert">{formError}</div>}<form className="workspace-product-form" onSubmit={(event) => { event.preventDefault(); openPrimary(); }}><label>Topic<select defaultValue=""><option value="" disabled>Choose a topic</option><option>Account</option><option>Payments</option><option>Product listing</option><option>Other</option></select></label><label className="wide">Message<textarea rows="5" value={supportMessage} onChange={(event) => setSupportMessage(event.target.value)} placeholder="How can we help?" required /></label><div className="workspace-form-actions"><button className="workspace-button primary" type="submit"><FiLifeBuoy size={15} />Send preview</button></div></form></section>}

          {!["overview", "upload", "profile", "settings", "support", "network"].includes(section) && <WorkspaceTable rows={rows} onAction={handleRowAction} onExport={handleExport} onRefresh={refreshRecords} loading={loading} query={query} setQuery={setQuery} status={statusFilter} setStatus={setStatusFilter} />}

          {selectedProduct && <section className="workspace-card workspace-product-review">
            <div><span className="workspace-kicker">Product maintenance</span><h2>{selectedProduct.name}</h2><p>Replace the product file or resubmit this listing for review. These changes remain in the browser preview.</p></div>
            <label className="workspace-button secondary"><FiUploadCloud size={15} />Replace file<input type="file" onChange={(event) => replaceProductFile(selectedProduct, event.target.files?.[0])} /></label>
            <button className="workspace-button primary" onClick={() => updateRowStatus(selectedProduct, "Pending approval")}><FiRefreshCw size={15} />Resubmit for review</button>
            <button className="workspace-icon-button" aria-label="Close product maintenance" onClick={() => setSelectedProduct(null)}><FiX /></button>
          </section>}

          {selectedUser && <section className="workspace-card workspace-product-review">
            <div><span className="workspace-kicker">User access</span><h2>{selectedUser.name}</h2><p>{selectedUser.details} · Current status: {selectedUser.status}. This is a local preview action.</p></div>
            <button className="workspace-button secondary" onClick={() => setSelectedUser(null)}>Cancel</button>
            <button className="workspace-button primary" onClick={() => updateRowStatus(selectedUser, selectedUser.status === "Suspended" ? "Active" : "Suspended")}>{selectedUser.status === "Suspended" ? "Restore access" : "Suspend account"}</button>
          </section>}

          {section === "overview" && <WorkspaceTable rows={records[area === "admin" ? "transactions" : area === "vendor" ? "sales" : "commissions"] || []} onAction={handleRowAction} onExport={handleExport} onRefresh={refreshRecords} loading={loading} query={query} setQuery={setQuery} status={statusFilter} setStatus={setStatusFilter} />}

          {toast && <div className={`workspace-toast ${toast.type}`} role={toast.type === "error" ? "alert" : "status"}><span>{toast.type === "error" ? <FiX /> : <FiCheck />}</span>{toast.message}<button aria-label="Dismiss message" onClick={() => setToast(null)}><FiX size={14} /></button></div>}
        </main>
      </div>

      {dialog && <div className="workspace-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) { setDialog(null); setFormError(""); } }}><section className="workspace-modal" role="dialog" aria-modal="true" aria-labelledby="workspace-dialog-title"><div className="workspace-modal-head"><div><span className="workspace-kicker">Confirm workspace action</span><h2 id="workspace-dialog-title">{dialog.title}</h2></div><button className="workspace-icon-button" aria-label="Close dialog" onClick={() => { setDialog(null); setFormError(""); }}><FiX /></button></div>{dialog.kind === "row" ? <><p className="workspace-modal-copy">Choose a local demo action for <strong>{dialog.row.name}</strong>. This will not update the platform.</p><div className="workspace-modal-actions"><button className="workspace-button secondary" onClick={() => setDialog(null)}>Cancel</button><button className="workspace-button secondary" onClick={() => updateRowStatus(dialog.row, "Rejected")}>Reject</button><button className="workspace-button primary" onClick={() => updateRowStatus(dialog.row, "Approved")}><FiCheck size={15} />Approve</button></div></> : <form onSubmit={saveGenericDialog}><p className="workspace-modal-copy">This creates a temporary row in this browser preview only.</p><label className="workspace-dialog-label">Name or reference<input autoFocus value={dialogValue} onChange={(event) => setDialogValue(event.target.value)} placeholder="Enter a name or reference" /></label>{formError && <div className="workspace-inline-error" role="alert">{formError}</div>}<div className="workspace-modal-actions"><button type="button" className="workspace-button secondary" onClick={() => { setDialog(null); setFormError(""); }}>Cancel</button><button type="submit" className="workspace-button primary"><FiCheck size={15} />Confirm preview</button></div></form>}</section></div>}
    </div>
  );
}
