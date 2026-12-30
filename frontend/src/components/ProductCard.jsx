import { Link } from "react-router-dom";
import { money } from "../lib/format.js";
import { ProductArtwork } from "./ProductArtwork.jsx";

export function ProductCard({ product }) {
  const typeLabel = product.productType
    ? product.productType.charAt(0).toUpperCase() + product.productType.slice(1)
    : "Digital product";
  return (
    <article className="product-card" data-scroll-reveal>
      <Link to={`/products/${product._id || product.id}`} className="product-card-art" aria-label={`View ${product.title}`}>
        <ProductArtwork product={product} />
        <span className="product-type-pill">{typeLabel}</span>
      </Link>
      <div className="product-card-body">
        <div className="product-card-category">{product.category || "Creator-made"}</div>
        <Link to={`/products/${product._id || product.id}`} className="product-card-title">{product.title}</Link>
        <p>{product.shortDescription || product.description || "A practical resource to help you take your next step."}</p>
        <div className="product-card-bottom">
          <span className="product-price">{money(product.price)}</span>
          <span className="product-vendor">{product.vendor?.businessName || "Independent creator"}</span>
        </div>
      </div>
    </article>
  );
}
