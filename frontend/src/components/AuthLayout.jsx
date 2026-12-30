import { Link } from "react-router-dom";
import {
  FiArrowLeft as ArrowLeft,
  FiLock as LockKeyhole,
} from "react-icons/fi";
import { Brand } from "./Brand.jsx";

export function AuthLayout({ eyebrow, title, description, children, alternate }) {
  return (
    <div className="auth-page">
      <div className="auth-aside">
        <Link to="/" className="auth-back"><ArrowLeft size={15} /> Back to ProfitLink</Link>
        <div className="auth-quote">
          <div className="quote-glyph">“</div>
          <h2>A good idea can change your direction.</h2>
          <p>Find the next resource, skill, or spark that moves you forward.</p>
          <div className="quote-footer"><span className="quote-line" /><span>LEARN · SHARE · EARN</span></div>
        </div>
        <div className="auth-decoration"><div /><div /><div /></div>
      </div>
      <div className="auth-content">
        <div className="auth-card">
          <div className="auth-mobile-brand"><Brand compact /></div>
          <span className="eyebrow">{eyebrow}</span>
          <h1>{title}</h1>
          <p className="auth-description">{description}</p>
          {children}
          {alternate && <div className="auth-alternate">{alternate}</div>}
          <p className="auth-safe"><LockKeyhole size={13} /> Your information is protected</p>
        </div>
      </div>
    </div>
  );
}
