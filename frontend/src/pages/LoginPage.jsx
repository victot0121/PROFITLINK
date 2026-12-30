import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  FiArrowRight as ArrowRight,
} from "react-icons/fi";
import { useAuth } from "../auth/AuthContext.jsx";
import { Alert } from "../components/Alert.jsx";
import { AuthLayout } from "../components/AuthLayout.jsx";
import { Field } from "../components/Field.jsx";

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ email: "", password: "" });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleChange = (event) => setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  const submit = async (event) => {
    event.preventDefault();
    setError("");
    setLoading(true);
    try {
      await login(form);
      navigate(location.state?.from || "/products", { replace: true });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout eyebrow="Welcome back" title="Log in to ProfitLink" description="Pick up where you left off. Your next good idea is waiting." alternate={<>New to ProfitLink? <Link to="/register">Create an account</Link></>}>
      {location.state?.message && <Alert type="success">{location.state.message}</Alert>}
      <form className="auth-form" onSubmit={submit}>
        <Field label="Email address" type="email" name="email" value={form.email} onChange={handleChange} placeholder="you@example.com" autoComplete="email" />
        <Field label="Password" type="password" name="password" value={form.password} onChange={handleChange} placeholder="Enter your password" autoComplete="current-password" />
        <div className="form-meta"><span>Use your ProfitLink account</span><Link to="/forgot-password">Forgot password?</Link></div>
        <Alert>{error}</Alert>
        <button className="button button-primary button-full button-large" disabled={loading}>{loading ? <><span className="button-spinner" /> Logging in...</> : <>Log in <ArrowRight size={17} /></>}</button>
      </form>
    </AuthLayout>
  );
}
