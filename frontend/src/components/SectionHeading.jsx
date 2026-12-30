import { Link } from "react-router-dom";
import {
  FiArrowRight as ArrowRight,
} from "react-icons/fi";

export function SectionHeading({ eyebrow, title, copy, link, to = "/products" }) {
  return (
    <div className="section-heading">
      <div>
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        <h2>{title}</h2>
        {copy && <p>{copy}</p>}
      </div>
      {link && <Link className="inline-link" to={to}>{link}<ArrowRight size={16} /></Link>}
    </div>
  );
}
