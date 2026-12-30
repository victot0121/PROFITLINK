import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  FiArrowRight as ArrowRight,
  FiMenu as Menu,
  FiSearch as Search,
  FiShield as ShieldCheck,
  FiX as X,
} from "react-icons/fi";
import { useAuth } from "../auth/AuthContext.jsx";
import { Brand } from "./Brand.jsx";

export function Header() {
  const { user, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const location = useLocation();
  const navigate = useNavigate();
  const searchInputRef = useRef(null);
  const searchToggleRef = useRef(null);

  useEffect(() => {
    setMenuOpen(false);
    setSearchOpen(false);
    setSearchQuery("");
  }, [location.pathname]);

  useEffect(() => {
    if (searchOpen) searchInputRef.current?.focus();
  }, [searchOpen]);

  const submitSearch = (event) => {
    event.preventDefault();
    const query = searchQuery.trim();
    if (!query) return;
    navigate(`/products?search=${encodeURIComponent(query)}`);
    setMenuOpen(false);
    setSearchOpen(false);
    setSearchQuery("");
  };

  const signOut = async () => {
    setLogoutError("");
    try {
      await logout();
    } catch (error) {
      setLogoutError(error.message);
    }
    setMenuOpen(false);
  };

  return (
    <header className="site-header">
      <div className="header-inner">
        <Brand />
        <button
          className="icon-button mobile-menu-button"
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((value) => !value)}
        >
          <span className={`menu-icon-stage${menuOpen ? " is-open" : ""}`}>
            {menuOpen ? <X size={21} /> : <Menu size={21} />}
          </span>
        </button>
        <nav className={`main-nav${menuOpen ? " nav-open" : ""}`} aria-label="Site navigation">
          <NavLink to="/" end>Home</NavLink>
          <NavLink to="/products">Products</NavLink>
          <NavLink to="/affiliates">Affiliates</NavLink>
          <NavLink to="/about">About</NavLink>
          <NavLink to="/help">Help</NavLink>
          <form className={`header-search${searchOpen ? " is-open" : ""}`} role="search" onSubmit={submitSearch}>
            <input
              ref={searchInputRef}
              type="search"
              aria-label="Search products"
              placeholder="Search products"
              tabIndex={searchOpen ? 0 : -1}
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  setSearchOpen(false);
                  event.currentTarget.blur();
                  searchToggleRef.current?.focus();
                }
              }}
            />
            <button
              type="button"
              ref={searchToggleRef}
              className="header-search-toggle"
              aria-label={searchOpen ? "Close product search" : "Open product search"}
              aria-expanded={searchOpen}
              onClick={() => setSearchOpen((value) => !value)}
            >
              {searchOpen ? <X size={18} /> : <Search size={18} />}
            </button>
          </form>
          {user ? (
            <div className="user-nav">
              <span className="user-avatar">{user.firstName?.[0] || "P"}</span>
              <span className="user-greeting">Hi, {user.firstName}</span>
              <Link className="customer-header-link" to="/customer">Account</Link>
              <button className="text-button" onClick={signOut}>Sign out</button>
            </div>
          ) : (
            <div className="nav-actions">
              <Link className="nav-login" to="/login">Log in</Link>
              <Link className="button button-small button-primary" to="/register">Create account <ArrowRight size={15} /></Link>
            </div>
          )}
        </nav>
      </div>
      {logoutError && <div className="header-alert"><span>{logoutError}</span><button onClick={() => setLogoutError("")} aria-label="Dismiss"><X size={14} /></button></div>}
    </header>
  );
}

export function Footer() {
  const [isVisible, setIsVisible] = useState(false);
  const footerRef = useRef(null);

  useEffect(() => {
    const footer = footerRef.current;
    if (!footer) return undefined;
    if (!("IntersectionObserver" in window)) {
      setIsVisible(true);
      return undefined;
    }

    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setIsVisible(true);
        observer.unobserve(entry.target);
      }
    }, { threshold: 0.01 });

    observer.observe(footer);
    return () => observer.disconnect();
  }, []);

  return (
    <footer ref={footerRef} className={`site-footer${isVisible ? " is-visible" : ""}`}>
      <div className="footer-main">
        <div className="footer-brand-block">
          <Brand />
          <p>A better place to discover digital products and back the people who make them.</p>
        </div>
        <div className="footer-column">
          <strong>Discover</strong>
          <Link to="/products">Browse products</Link>
          <Link to="/about">About ProfitLink</Link>
          <Link to="/help">Help center</Link>
        </div>
        <div className="footer-column">
          <strong>Account</strong>
          <Link to="/login">Log in</Link>
          <Link to="/register">Create account</Link>
          <Link to="/support">Contact support</Link>
        </div>
        <div className="footer-column">
          <strong>Good to know</strong>
          <Link to="/terms">Terms of service</Link>
          <Link to="/privacy">Privacy policy</Link>
          <span className="footer-secure"><ShieldCheck size={15} /> Secure checkout</span>
        </div>
      </div>
      <div className="footer-bottom">
        <span>© {new Date().getFullYear()} BuyMyProducts · A ProfitLink marketplace</span>
        <span>Digital products. Real people. More possibility.</span>
      </div>
    </footer>
  );
}

export function Layout({ children }) {
  const { pathname } = useLocation();
  const mainRef = useRef(null);

  useEffect(() => {
    const main = mainRef.current;
    if (!main) return undefined;

    if (!("IntersectionObserver" in window) || !("MutationObserver" in window)) {
      main.classList.add("scroll-reveal-static");
      return undefined;
    }

    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        entry.target.classList.toggle("is-in-view", entry.isIntersecting);
      });
    }, { threshold: 0.06, rootMargin: "0px 0px -7% 0px" });

    const observeRevealElements = (node) => {
      if (!(node instanceof Element)) return;
      if (node.matches("[data-scroll-reveal]")) observer.observe(node);
      node.querySelectorAll("[data-scroll-reveal]").forEach((element) => observer.observe(element));
    };

    observeRevealElements(main);
    const mutations = new MutationObserver((records) => {
      records.forEach((record) => record.addedNodes.forEach(observeRevealElements));
    });
    mutations.observe(main, { childList: true, subtree: true });

    return () => {
      mutations.disconnect();
      observer.disconnect();
    };
  }, [pathname]);

  if (/^\/(admin|vendor|affiliate)(\/|$)/.test(pathname)) {
    return children;
  }

  return (
    <>
      <Header />
      <main ref={mainRef} key={pathname} className="page-transition">{children}</main>
      <Footer />
    </>
  );
}
