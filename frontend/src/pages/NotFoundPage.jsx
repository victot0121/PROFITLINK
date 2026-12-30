import { Link } from "react-router-dom";
import {
  FiArrowRight as ArrowRight,
  FiCompass as Compass,
} from "react-icons/fi";

export function NotFoundPage() {
  return <div className="page-shell"><div className="empty-state"><span className="empty-state-icon"><Compass size={24} /></span><span className="eyebrow">That page wandered off</span><h1>Let’s get you back.</h1><p>The link may be old, or the page may have moved.</p><Link className="button button-primary" to="/">Back to home <ArrowRight size={16} /></Link></div></div>;
}
