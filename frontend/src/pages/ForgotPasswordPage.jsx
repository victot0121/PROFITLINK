import { useState } from "react";
import { Link } from "react-router-dom";
import {
  FiArrowRight as ArrowRight,
  FiCheck as Check,
  FiMail as Mail,
} from "react-icons/fi";
import { apiRequest } from "../lib/api.js";
import { Alert } from "../components/Alert.jsx";
import { AuthLayout } from "../components/AuthLayout.jsx";
import { Field } from "../components/Field.jsx";

export function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const submit = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      await apiRequest("/auth/forgot-password", { method: "POST", body: { email } });
      setSent(true);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  };
  return (
    <AuthLayout eyebrow="Account recovery" title={sent ? "Check your inbox" : "Forgot your password?"} description={sent ? "If an active account exists for that address, password recovery instructions are on their way." : "Enter the email linked to your account and we’ll send a reset link."} alternate={<>Remembered it? <Link to="/login">Back to login</Link></>}>
      {sent ? <div className="recovery-sent"><span><Mail size={24} /></span><strong>Recovery instructions requested</strong><p>For your privacy, we don’t reveal whether an email address has an account.</p><button className="text-link-button" onClick={() => setSent(false)}>Try another email</button></div> : (
        <form className="auth-form" onSubmit={submit}>
          <Field label="Email address" type="email" name="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" autoComplete="email" />
          <Alert>{error}</Alert>
          <button className="button button-primary button-full button-large" disabled={loading}>{loading ? "Sending..." : <>Send reset link <ArrowRight size={17} /></>}</button>
        </form>
      )}
    </AuthLayout>
  );
}
