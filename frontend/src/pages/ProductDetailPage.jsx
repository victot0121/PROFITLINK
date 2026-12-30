import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  FiArrowLeft as ArrowLeft,
  FiArrowRight as ArrowRight,
  FiCheck as Check,
  FiHelpCircle as CircleHelp,
  FiDownload as Download,
  FiLock as LockKeyhole,
  FiShield as ShieldCheck,
  FiShoppingBag as ShoppingBag,
} from "react-icons/fi";
import {
  PiSealCheck as BadgeCheck,
} from "react-icons/pi";
import { useAuth } from "../auth/AuthContext.jsx";
import { apiRequest } from "../lib/api.js";
import { money } from "../lib/format.js";
import { readReferralToken } from "../lib/referralAttribution.js";
import { getPreviewSource } from "../lib/productPreview.js";
import { Alert } from "../components/Alert.jsx";
import { LoadingCard } from "../components/LoadingCard.jsx";
import { ProductArtwork } from "../components/ProductArtwork.jsx";

export function ProductDetailPage() {
  const { id } = useParams();
  const { user, token } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [product, setProduct] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [buying, setBuying] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setProduct(null);
    setError("");
    setLoading(true);
    apiRequest(`/products/${encodeURIComponent(id)}`, { signal: controller.signal })
      .then((result) => setProduct(result.data?.product || null))
      .catch((requestError) => {
        if (requestError.name !== "AbortError") setError(requestError.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [id]);

  const preview = product ? getPreviewSource(product.videoUrl) : null;

  const startCheckout = async () => {
    if (!user) {
      navigate("/login", { state: { from: location.pathname } });
      return;
    }
    setBuying(true);
    setError("");
    try {
      const referralToken = readReferralToken();
      const purchase = await apiRequest("/purchases", {
        method: "POST",
        token,
        body: {
          productId: product._id || product.id,
          ...(referralToken ? { referralToken } : {}),
        },
      });
      const purchaseId = purchase.data?.purchase?.id || purchase.data?.purchase?._id;
      if (!purchaseId) throw new Error("The purchase was created, but its ID was not returned. Check your purchases before trying again.");
      const payment = await apiRequest("/payments", {
        method: "POST",
        token,
        body: { purchaseId },
      });
      const url = payment.data?.authorizationUrl;
      if (!url) throw new Error("Payment checkout could not be opened.");
      window.location.assign(url);
    } catch (requestError) {
      setError(requestError.message);
      setBuying(false);
    }
  };

  if (loading) return <div className="page-shell"><LoadingCard label="Loading product..." /></div>;
  if (!product) return <div className="page-shell"><div className="empty-state"><span className="empty-state-icon"><ShoppingBag size={24} /></span><h2>Product unavailable</h2><p>{error || "This product may have been removed or is no longer available."}</p><Link className="button button-primary" to="/products">Back to products</Link></div></div>;

  return (
    <div className="page-shell detail-page">
      <Link className="back-link" to="/products"><ArrowLeft size={16} /> Back to marketplace</Link>
      <div className="detail-layout">
        <div className="detail-main">
          <div className="detail-art-wrap" data-scroll-reveal>
            <ProductArtwork product={product} large />
            <span className="detail-type"><BadgeCheck size={15} /> Reviewed product</span>
          </div>
          {preview && (
            <section className="detail-preview" data-scroll-reveal>
              <span className="eyebrow">A first look</span>
              <h2>Product preview</h2>
              {preview.type === "youtube" ? (
                <iframe
                  src={preview.src}
                  title={`${product.title} preview`}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                />
              ) : (
                <video controls preload="metadata" src={preview.src}>Your browser does not support video playback.</video>
              )}
            </section>
          )}
          <section className="detail-description" data-scroll-reveal>
            <span className="eyebrow">About this product</span>
            <h2>What you’ll discover</h2>
            <p>{product.description}</p>
          </section>
          <div className="detail-trust" data-scroll-reveal><ShieldCheck size={18} /><span>Secure payment through Paystack</span><span className="trust-divider" /><Download size={17} /><span>Digital access after successful payment</span></div>
        </div>
        <aside className="detail-aside" data-scroll-reveal>
          <span className="product-card-category">{product.category || "Digital product"}</span>
          <h1>{product.title}</h1>
          <p className="detail-short">{product.shortDescription || "A thoughtful resource to help you take your next step."}</p>
          <div className="detail-creator"><span className="creator-avatar">{(product.vendor?.businessName || "C")[0]}</span><span><small>Created by</small><strong>{product.vendor?.businessName || "Independent creator"}</strong></span></div>
          <div className="detail-price">{money(product.price)} <small>one-time purchase</small></div>
          <button className="button button-primary button-full button-large" disabled={buying} onClick={startCheckout}>
            {buying ? <><span className="button-spinner" /> Preparing checkout...</> : <>Get this product <ArrowRight size={17} /></>}
          </button>
          <p className="checkout-caption"><LockKeyhole size={14} /> Secure checkout powered by Paystack</p>
          <Alert>{error}</Alert>
          <div className="includes-card"><strong>What’s included</strong><div><Check size={15} /> Digital product access</div><div><Check size={15} /> Secure payment</div><div><Check size={15} /> Support the creator</div></div>
          <div className="help-note"><CircleHelp size={17} /><span>Questions before you buy?<br /><Link to="/support">Talk to our support team</Link></span></div>
        </aside>
      </div>
    </div>
  );
}
