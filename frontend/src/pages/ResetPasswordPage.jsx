import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  FiArrowRight as ArrowRight,
  FiCheck as Check,
} from "react-icons/fi";
import { apiRequest } from "../lib/api.js";
import { Alert } from "../components/Alert.jsx";
import { AuthLayout } from "../components/AuthLayout.jsx";
import { Field } from "../components/Field.jsx";

export function ResetPasswordPage() {
  const [search] = useSearchParams();
  const token = search.get("token") || "";
  const navigate = useNavigate();
  const [form, setForm] = useState({ newPassword: "", confirmPassword: "" });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [complete, setComplete] = useState(false);
  const submit = async (event) => {
    event.preventDefault();
    setError("");
    if (form.newPassword !== form.confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setLoading(true);
    try {
      await apiRequest("/auth/reset-password", { method: "POST", body: { token, ...form } });
      setComplete(true);
      window.setTimeout(() => navigate("/login", { replace: true }), 1800);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  };
  return (
    <AuthLayout eyebrow="Account recovery" title={complete ? "Password updated" : "Choose a new password"} description={complete ? "Your password was reset. Taking you to login..." : "Make it strong and unique to keep your account protected."} alternate={<>Need a fresh link? <Link to="/forgot-password">Request password reset</Link></>}>
      {complete ? <div className="verification-symbol verification-success"><Check size={26} /></div> : !token ? <div><Alert>Your reset link is incomplete. Request a new one to continue.</Alert><Link className="button button-primary button-full" to="/forgot-password">Request a reset link</Link></div> : (
        <form className="auth-form" onSubmit={submit}>
          <Field label="New password" type="password" name="newPassword" value={form.newPassword} onChange={(event) => setForm((current) => ({ ...current, newPassword: event.target.value }))} placeholder="Create a strong password" autoComplete="new-password" minLength={12} maxLength={128} hint="Use 12+ characters with uppercase, lowercase, a number, and a symbol." />
          <Field label="Confirm new password" type="password" name="confirmPassword" value={form.confirmPassword} onChange={(event) => setForm((current) => ({ ...current, confirmPassword: event.target.value }))} placeholder="Enter your new password again" autoComplete="new-password" minLength={12} maxLength={128} />
          <Alert>{error}</Alert>
          <button className="button button-primary button-full button-large" disabled={loading}>{loading ? "Updating password..." : <>Reset password <ArrowRight size={17} /></>}</button>
        </form>
      )}
    </AuthLayout>
  );
}
