import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  FiArrowRight as ArrowRight,
  FiArrowUpRight as ArrowUpRight,
  FiBookOpen as BookOpen,
  FiCheck as Check,
  FiCompass as Compass,
  FiDownload as Download,
  FiLock as LockKeyhole,
  FiPlay as Play,
  FiSearch as Search,
  FiShield as ShieldCheck,
  FiZap as Zap,
} from "react-icons/fi";
import {
  PiSealCheck as BadgeCheck,
  PiGraduationCap as GraduationCap,
  PiHandshake as HeartHandshake,
  PiSparkle as Sparkles,
} from "react-icons/pi";
import { apiRequest } from "../lib/api.js";
import { Alert } from "../components/Alert.jsx";
import { ProductCard } from "../components/ProductCard.jsx";
import { SectionHeading } from "../components/SectionHeading.jsx";

export function HomePage() {
  const [products, setProducts] = useState([]);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    apiRequest("/products?page=1&limit=4", { signal: controller.signal })
      .then((result) => setProducts(result.data?.products || []))
      .catch((error) => {
        if (error.name !== "AbortError") setLoadError(error.message);
      });
    return () => controller.abort();
  }, []);

  return (
    <>
      <section className="hero-section">
        <div className="hero-glow hero-glow-a" />
        <div className="hero-glow hero-glow-b" />
        <div className="hero-grid">
          <div className="hero-copy">
            <span className="hero-label"><span className="live-dot" /> YOUR NEXT IDEA STARTS HERE</span>
            <h1>Learn. Share.<br /><span>Earn.</span></h1>
            <p className="hero-description">Discover premium digital products, share the ones you love as an affiliate, and earn while helping others find what they need.</p>
            <ul className="hero-benefits">
              <li><span><Check size={13} /></span> Discover courses, resources, and creator-made tools</li>
              <li><span><Check size={13} /></span> Share products with your own affiliate link</li>
              <li><span><Check size={13} /></span> Follow your sales and earnings in one place</li>
            </ul>
            <div className="hero-actions">
              <Link className="button button-primary button-large" to="/affiliates">Join as an Affiliate <ArrowRight size={18} /></Link>
              <Link className="button button-outline button-large" to="/vendors/register">Become a Vendor <ArrowUpRight size={17} /></Link>
            </div>
          </div>
          <div className="landing-art" aria-label="Digital learning and creator products illustration">
            <div className="landing-art-halo landing-art-halo-one" />
            <div className="landing-art-halo landing-art-halo-two" />
            <div className="learning-laptop">
              <div className="laptop-screen">
                <div className="laptop-toolbar"><span className="laptop-brand-dot">B</span><span>CREATOR CLASSROOM</span><span className="laptop-menu-dots">•••</span></div>
                <div className="laptop-course">
                  <div className="laptop-course-copy"><small>FEATURED COURSE</small><strong>Build your next<br />big thing.</strong><span>Learn from people who’ve done it.</span></div>
                  <span className="laptop-play"><Play size={22} fill="currentColor" /></span>
                  <div className="laptop-course-glow" />
                </div>
                <div className="laptop-progress"><span /><i /></div>
                <div className="laptop-screen-footer"><span><GraduationCap size={14} /> Learn on your schedule</span><span>01 / 08</span></div>
              </div>
              <div className="laptop-base"><span /></div>
            </div>
            <div className="landing-float landing-float-course"><span className="landing-float-icon"><BookOpen size={16} /></span><span><b>Made to help you grow</b><small>Courses · Guides · Resources</small></span></div>
            <div className="landing-float landing-float-earn"><span className="landing-float-icon earn-icon"><Sparkles size={17} /></span><span><b>Share what you love</b><small>Earn with affiliate links</small></span></div>
            <span className="landing-art-spark landing-art-spark-one">✦</span>
            <span className="landing-art-spark landing-art-spark-two">✧</span>
          </div>
        </div>
        <div className="hero-bottomline"><span>Discover digital products</span><span className="hero-line" /><span>Promote with your own link</span><span className="hero-line" /><span>Earn as you share</span></div>
      </section>

      <section className="trust-strip" data-scroll-reveal>
        <div><ShieldCheck size={18} /><span>Secure payments</span></div>
        <div><Download size={18} /><span>Digital access</span></div>
        <div><HeartHandshake size={18} /><span>Creator-first marketplace</span></div>
        <div><BadgeCheck size={18} /><span>Reviewed products</span></div>
      </section>

      <section className="section-wrap featured-section" data-scroll-reveal>
        <SectionHeading eyebrow="A good place to start" title="Explore the marketplace" copy="Useful courses, thoughtful resources, and tools to help you do more of what matters." link="Browse all products" />
        {loadError ? <Alert>{loadError} Browse the marketplace to retry.</Alert> : products.length > 0 ? (
          <div className="product-grid">
            {products.map((product) => <ProductCard key={product._id || product.id} product={product} />)}
          </div>
        ) : (
          <div className="empty-feature">
            <div className="empty-feature-icon"><Compass size={23} /></div>
            <div><strong>Discover what’s being made</strong><p>Browse the marketplace to find your next useful resource.</p></div>
            <Link className="button button-dark" to="/products">Explore marketplace <ArrowRight size={16} /></Link>
          </div>
        )}
      </section>

      <section className="how-section" id="how-it-works" data-scroll-reveal>
        <div className="section-wrap">
          <SectionHeading eyebrow="Simple by design" title="Good things start with a first step" copy="Whether you’re here to learn, create, or share, we make it easy to get going." />
          <div className="steps-grid">
            <div className="step-card" data-scroll-reveal><span className="step-number">01</span><span className="step-icon"><Search size={21} /></span><h3>Find your fit</h3><p>Explore creator-made courses, guides, templates, and tools chosen to be genuinely useful.</p><Link to="/products" className="step-link">Browse products <ArrowRight size={15} /></Link></div>
            <div className="step-card" data-scroll-reveal><span className="step-number">02</span><span className="step-icon step-icon-blue"><LockKeyhole size={21} /></span><h3>Check out securely</h3><p>Purchase through a protected checkout and keep access to the digital products you buy.</p><span className="step-note"><ShieldCheck size={14} /> Safe and secure</span></div>
            <div className="step-card" data-scroll-reveal><span className="step-number">03</span><span className="step-icon step-icon-green"><Zap size={21} /></span><h3>Put it to work</h3><p>Learn at your pace and use what you discover to move your projects and skills forward.</p><Link to="/about" className="step-link">Why ProfitLink <ArrowRight size={15} /></Link></div>
          </div>
        </div>
      </section>

      <section className="creator-cta section-wrap" data-scroll-reveal>
        <div className="creator-cta-icon"><HeartHandshake size={27} /></div>
        <div><span className="eyebrow">A community of makers</span><h2>Got something good to share?</h2><p>Meet the people building useful things for the next person on their journey.</p></div>
        <Link to="/register" className="button button-primary">Create your account <ArrowRight size={16} /></Link>
      </section>
    </>
  );
}
