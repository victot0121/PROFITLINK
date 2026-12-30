import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  FiBookOpen as BookOpen,
  FiCheck as Check,
  FiChevronDown as ChevronDown,
  FiCompass as Compass,
  FiSearch as Search,
  FiX as X,
} from "react-icons/fi";
import { apiRequest } from "../lib/api.js";
import { Alert } from "../components/Alert.jsx";
import { LoadingCard } from "../components/LoadingCard.jsx";
import { ProductCard } from "../components/ProductCard.jsx";

export function ProductListPage() {
  const [params, setParams] = useSearchParams();
  const searchParam = params.get("search") || "";
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [query, setQuery] = useState(searchParam);
  const [category, setCategory] = useState(params.get("category") || "");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => setQuery(searchParam), [searchParam]);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      apiRequest("/products?page=1&limit=100", { signal: controller.signal }),
      apiRequest("/categories", { signal: controller.signal }),
    ]).then(([productResult, categoryResult]) => {
      setProducts(productResult.data?.products || []);
      setCategories(categoryResult.data?.categories || []);
      setError("");
    }).catch((requestError) => {
      if (requestError.name !== "AbortError") setError(requestError.message);
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, []);

  const visibleProducts = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return products.filter((product) => {
      const matchesCategory = !category || product.category === category;
      const matchesSearch = !needle || [
        product.title,
        product.description,
        product.shortDescription,
        product.category,
        product.vendor?.businessName,
      ].some((value) => value?.toLowerCase().includes(needle));
      return matchesCategory && matchesSearch;
    });
  }, [products, query, category]);

  const updateCategory = (value) => {
    setCategory(value);
    setParams((current) => {
      if (value) current.set("category", value);
      else current.delete("category");
      return current;
    });
  };

  return (
    <div className="page-shell">
      <section className="catalog-hero" data-scroll-reveal>
        <div className="catalog-hero-copy">
          <span className="eyebrow">The ProfitLink marketplace</span>
          <h1>Find something<br /><span>worth learning.</span></h1>
          <p>Explore useful digital products, made with care by independent creators.</p>
        </div>
        <div className="catalog-orb"><BookOpen size={52} strokeWidth={1.3} /><span>Ideas<br />in motion</span></div>
      </section>
      <section className="catalog-section">
        <div className="catalog-toolbar" data-scroll-reveal>
          <div><span className="eyebrow">Explore</span><h2>Digital products</h2><p>Find practical resources for your next step.</p></div>
          <form className="catalog-search" onSubmit={(event) => event.preventDefault()}>
            <Search size={18} />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search products, topics, creators..." aria-label="Search products" />
            {query && <button type="button" className="icon-button clear-search" aria-label="Clear search" onClick={() => setQuery("")}><X size={16} /></button>}
          </form>
        </div>
        <div className="filter-row" data-scroll-reveal>
          <div className="filter-label"><Compass size={16} /> Explore by category</div>
          <div className="category-chips">
            <button className={`category-chip${category === "" ? " active" : ""}`} onClick={() => updateCategory("")}>All products</button>
            {categories.map((item) => <button key={item._id || item.slug} className={`category-chip${category === item.name ? " active" : ""}`} onClick={() => updateCategory(item.name)}>{item.name}</button>)}
          </div>
        </div>
        {error && <Alert>{error}</Alert>}
        <div className="results-line"><span>{loading ? "Finding products..." : `${visibleProducts.length} ${visibleProducts.length === 1 ? "product" : "products"} to explore`}</span><button className="sort-control" type="button">Recently added <ChevronDown size={15} /></button></div>
        {loading ? <LoadingCard label="Finding thoughtful products..." /> : visibleProducts.length ? (
          <div className="product-grid">
            {visibleProducts.map((product) => <ProductCard key={product._id || product.id} product={product} />)}
          </div>
        ) : (
          <div className="empty-state">
            <span className="empty-state-icon"><Search size={24} /></span>
            <h3>No matching products yet</h3>
            <p>{error ? "The catalogue could not be loaded. Please try again in a moment." : "Try another search or choose a different category."}</p>
            {error ? <button className="button button-outline" onClick={() => window.location.reload()}>Try again</button> : <button className="button button-outline" onClick={() => { setQuery(""); updateCategory(""); }}>Clear filters</button>}
          </div>
        )}
        <p className="catalog-count-note">Showing the newest products available. Check back as creators add more.</p>
      </section>
    </div>
  );
}
