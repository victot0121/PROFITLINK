import { useState } from "react";
import { Link } from "react-router-dom";
import {
  FiArrowRight as ArrowRight,
  FiCheck as Check,
} from "react-icons/fi";
import { apiRequest } from "../lib/api.js";
import { Alert } from "../components/Alert.jsx";
import { Field } from "../components/Field.jsx";

export function VendorRegistrationPage() {
  const [form, setForm] = useState({
    firstName: "",
    lastName: "",
    email: "",
    password: "",
    businessName: "",
    businessEmail: "",
    businessPhone: "",
    businessAddress: "",
    description: "",
    website: "",
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [successMessage, setSuccessMessage] = useState("");

  const handleChange = (event) => {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  };

  const submit = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      const result = await apiRequest("/vendors/register", {
        method: "POST",
        body: form,
      });
      setSubmitted(true);
      setSuccessMessage(result.message || "Your vendor application has been received.");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  };

  if (submitted) {
    return (
      <div className="page-shell vendor-register-page">
        <div className="vendor-register-success">
          <span className="verification-symbol verification-success"><Check size={26} /></span>
          <span className="eyebrow">Application received</span>
          <h1>Your creator journey starts here.</h1>
          <p>{successMessage} You can log in after submitting; product publishing becomes available after approval.</p>
          <Link className="button button-primary" to="/login">Continue to login <ArrowRight size={16} /></Link>
        </div>
      </div>
    );
  }

  return (
    <div className="page-shell vendor-register-page">
      <div className="vendor-register-intro">
        <span className="eyebrow">For independent creators</span>
        <h1>Bring your work<br /><span>to the marketplace.</span></h1>
        <p>Tell us about you and your business. We’ll review your profile before your products go live.</p>
        <div className="vendor-review-steps">
          <span><i>1</i> Create your vendor account</span>
          <span><i>2</i> Share your business details</span>
          <span><i>3</i> Wait for admin approval</span>
        </div>
      </div>
      <form className="vendor-register-form" onSubmit={submit}>
        <span className="eyebrow">Vendor application</span>
        <h2>Your details</h2>
        <div className="form-row">
          <Field label="First name" name="firstName" value={form.firstName} onChange={handleChange} placeholder="First name" autoComplete="given-name" minLength={2} maxLength={50} />
          <Field label="Last name" name="lastName" value={form.lastName} onChange={handleChange} placeholder="Last name" autoComplete="family-name" minLength={2} maxLength={50} />
        </div>
        <Field label="Account email" type="email" name="email" value={form.email} onChange={handleChange} placeholder="you@example.com" autoComplete="email" />
        <Field label="Password" type="password" name="password" value={form.password} onChange={handleChange} placeholder="At least 12 characters" autoComplete="new-password" minLength={12} maxLength={128} />
        <div className="vendor-form-divider"><span>Business information</span></div>
        <Field label="Business name" name="businessName" value={form.businessName} onChange={handleChange} placeholder="Your brand or business" minLength={2} maxLength={100} />
        <Field label="Business email" type="email" name="businessEmail" value={form.businessEmail} onChange={handleChange} placeholder="business@example.com" autoComplete="organization" />
        <Field label="Business phone" type="tel" name="businessPhone" value={form.businessPhone} onChange={handleChange} placeholder="+234..." minLength={7} maxLength={25} />
        <label className="form-field"><span>Business address</span><textarea name="businessAddress" value={form.businessAddress} onChange={handleChange} placeholder="Business address" rows="2" minLength="5" maxLength="300" required /></label>
        <label className="form-field"><span>Short business description <small>(optional)</small></span><textarea name="description" value={form.description} onChange={handleChange} placeholder="What do you create?" rows="3" maxLength="2000" /></label>
        <Field label={<>Website <small>(optional)</small></>} type="url" name="website" value={form.website} onChange={handleChange} placeholder="https://" required={false} maxLength={255} />
        <Alert>{error}</Alert>
        <button className="button button-primary button-full button-large" disabled={loading}>
          {loading ? <><span className="button-spinner" /> Submitting...</> : <>Submit for review <ArrowRight size={17} /></>}
        </button>
        <p className="terms-hint">Already have an account? <Link to="/login">Log in</Link>. Vendor profiles require review before product publishing.</p>
      </form>
    </div>
  );
}
