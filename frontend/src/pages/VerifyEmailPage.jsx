import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  FiArrowRight as ArrowRight,
  FiCheck as Check,
  FiMail as Mail,
} from "react-icons/fi";
import { apiRequest } from "../lib/api.js";
import { Alert } from "../components/Alert.jsx";
import { AuthLayout } from "../components/AuthLayout.jsx";
import { Field } from "../components/Field.jsx";

export function VerifyEmailPage() {
  const [search] = useSearchParams();
  const token = search.get("token");
  const sent = search.get("sent") === "1";
  const [status, setStatus] = useState(sent ? "sent" : token ? "loading" : "missing");
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  const [resending, setResending] = useState(false);

  useEffect(() => {
    if (!token) return undefined;
    const controller = new AbortController();
    apiRequest("/auth/verify-email", { method: "POST", body: { token }, signal: controller.signal })
      .then((result) => {
        setStatus("verified");
        setMessage(result.message || "Your email is verified. You can now log in.");
      })
      .catch((error) => {
        if (error.name !== "AbortError") {
          setStatus("error");
          setMessage(error.message);
        }
      });
    return () => controller.abort();
  }, [token]);

  const resend = async (event) => {
    event.preventDefault();
    setResending(true);
    setMessage("");
    try {
      const result = await apiRequest("/auth/resend-verification", { method: "POST", body: { email } });
      setMessage(result.message || "If an active account needs verification, an email will be sent.");
      setStatus("sent");
    } catch (error) {
      setStatus("error");
      setMessage(error.message);
    } finally {
      setResending(false);
    }
  };

  return (
    <AuthLayout eyebrow="Account security" title={status === "verified" ? "You’re verified" : status === "loading" ? "Checking your link" : "Verify your email"} description={status === "verified" ? message : "We use email verification to help keep your account safe."} alternate={<>Ready to continue? <Link to="/login">Log in</Link></>}>
      <div className={`verification-symbol${status === "verified" ? " verification-success" : ""}`}>{status === "loading" ? <span className="spinner" /> : status === "verified" ? <Check size={26} /> : <Mail size={25} />}</div>
      {status === "sent" && <Alert type="success">Your account is ready. Check your inbox for the verification link.</Alert>}
      {status === "error" && <Alert>{message}</Alert>}
      {status === "missing" && <p className="form-intro">Open the verification link from your email. If it expired, request a fresh one below.</p>}
      {(status === "sent" || status === "error" || status === "missing") && (
        <form className="auth-form resend-form" onSubmit={resend}>
          <Field label="Email address" type="email" name="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" autoComplete="email" />
          <button className="button button-primary button-full" disabled={resending}>{resending ? "Sending..." : "Resend verification email"}</button>
        </form>
      )}
      {status === "verified" && <Link className="button button-primary button-full button-large" to="/login">Continue to login <ArrowRight size={17} /></Link>}
    </AuthLayout>
  );
}
