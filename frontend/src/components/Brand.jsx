import { Link } from "react-router-dom";
import logo from "../assets/logo.jpeg";

export function Brand({ compact = false }) {
  return (
    <Link className={`brand${compact ? " brand-compact" : ""}`} to="/" aria-label="BuyMyProducts home">
      <img className="brand-image" src={logo} alt="BuyMyProducts" />
    </Link>
  );
}
