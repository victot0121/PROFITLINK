import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  FiArrowRight as ArrowRight,
} from "react-icons/fi";
import { useAuth } from "../auth/AuthContext.jsx";
import { Alert } from "../components/Alert.jsx";
import { AuthLayout } from "../components/AuthLayout.jsx";
import { Field } from "../components/Field.jsx";

export function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ firstName: "", lastName: "", email: "", phone: "", password: "", confirmPassword: "" });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const handleChange = (event) => setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  const submit = async (event) => {
    event.preventDefault();
    setError("");
    if (form.password !== form.confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setLoading(true);
    try {
      await register(form);
      navigate("/verify-email?sent=1", { replace: true });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout eyebrow="Your next chapter" title="Create your account" description="Join a community of people learning, creating, and sharing." alternate={<>Already have an account? <Link to="/login">Log in</Link></>}>
      <form className="auth-form" onSubmit={submit}>
        <div className="form-row">
          <Field label="First name" name="firstName" value={form.firstName} onChange={handleChange} placeholder="First name" autoComplete="given-name" minLength={2} maxLength={50} />
          <Field label="Last name" name="lastName" value={form.lastName} onChange={handleChange} placeholder="Last name" autoComplete="family-name" minLength={2} maxLength={50} />
        </div>
        <Field label="Email address" type="email" name="email" value={form.email} onChange={handleChange} placeholder="you@example.com" autoComplete="email" />
        <Field label="Phone number" type="tel" name="phone" value={form.phone} onChange={handleChange} placeholder="Optional" autoComplete="tel" required={false} />
        <Field label="Create password" type="password" name="password" value={form.password} onChange={handleChange} placeholder="At least 8 characters" autoComplete="new-password" minLength={8} maxLength={128} />
        <Field label="Confirm password" type="password" name="confirmPassword" value={form.confirmPassword} onChange={handleChange} placeholder="Enter your password again" autoComplete="new-password" minLength={8} maxLength={128} />
        <p className="terms-hint">By continuing, you agree to our <Link to="/terms">Terms</Link> and <Link to="/privacy">Privacy Policy</Link>.</p>
        <Alert>{error}</Alert>
        <button className="button button-primary button-full button-large" disabled={loading}>{loading ? <><span className="button-spinner" /> Creating account...</> : <>Create account <ArrowRight size={17} /></>}</button>
      </form>
    </AuthLayout>
  );
}
