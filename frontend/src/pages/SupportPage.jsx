import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  FiArrowRight as ArrowRight,
  FiCheck as Check,
  FiMail as Mail,
} from "react-icons/fi";
import { SUPPORT_EMAIL } from "../lib/config.js";
import { Alert } from "../components/Alert.jsx";
import { Field } from "../components/Field.jsx";

export function SupportPage() {
  const [searchParams] = useSearchParams();
  const [form, setForm] = useState({
    name: "",
    email: "",
    subject: searchParams.get("topic") === "vendor" ? "Vendor onboarding" : "Purchase support",
    message: "",
  });
  const [sent, setSent] = useState(false);
  const handleChange = (event) => setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  const submit = (event) => {
    event.preventDefault();
    const subject = encodeURIComponent(`[ProfitLink] ${form.subject}`);
    const body = encodeURIComponent(`Name: ${form.name}\nEmail: ${form.email}\n\n${form.message}`);
    window.location.href = `mailto:${SUPPORT_EMAIL}?subject=${subject}&body=${body}`;
    setSent(true);
  };
  return (
    <div className="page-shell support-page">
      <div className="support-intro" data-scroll-reveal>
        <span className="eyebrow">We’re here to help</span>
        <h1>Let’s figure it<br /><span>out together.</span></h1>
        <p>Tell us what’s going on. We’ll point you in the right direction.</p>
        <div className="support-points"><span><Check size={16} /> Account and login help</span><span><Check size={16} /> Purchase and payment questions</span><span><Check size={16} /> Product access support</span></div>
        <div className="support-direct"><Mail size={17} /><span><small>Prefer email?</small>        <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></span></div>
      </div>
      <form className="support-form" data-scroll-reveal onSubmit={submit}>
        <span className="eyebrow">Send a message</span>
        <h2>How can we help?</h2>
        {sent && <Alert type="success">Your email app should open with the message ready to send.</Alert>}
        <Field label="Your name" name="name" value={form.name} onChange={handleChange} placeholder="Name" autoComplete="name" />
        <Field label="Email address" type="email" name="email" value={form.email} onChange={handleChange} placeholder="you@example.com" autoComplete="email" />
        <label className="form-field"><span>What’s this about?</span><select name="subject" value={form.subject} onChange={handleChange}><option>Purchase support</option><option>Vendor onboarding</option><option>Account access</option><option>Payment question</option><option>Product question</option><option>Something else</option></select></label>
        <label className="form-field"><span>Your message</span><textarea name="message" value={form.message} onChange={handleChange} placeholder="Share a few details so we can help..." rows="5" minLength="10" required /></label>
        <button className="button button-primary button-full">Open email to send <ArrowRight size={16} /></button>
        <p className="support-form-note">Please don’t include your password or full payment card/bank details.</p>
      </form>
    </div>
  );
}
