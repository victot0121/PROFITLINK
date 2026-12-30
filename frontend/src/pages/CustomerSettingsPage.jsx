import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  FiArrowRight as ArrowRight,
  FiRefreshCw as Refresh,
  FiShield as ShieldCheck,
  FiUser as UserIcon,
} from "react-icons/fi";
import { useAuth } from "../auth/AuthContext.jsx";
import { apiRequest } from "../lib/api.js";
import { Alert } from "../components/Alert.jsx";
import { CustomerFrame } from "../components/customer/CustomerFrame.jsx";
import { CustomerLoading } from "../components/customer/CustomerLoading.jsx";
import { Field } from "../components/Field.jsx";

export function CustomerSettingsPage() {
  const { user, token, refreshUser, clearSession } = useAuth();
  const navigate = useNavigate();
  const [profile, setProfile] = useState(user);
  const [form, setForm] = useState({ currentPassword: "", newPassword: "", confirmPassword: "" });
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    apiRequest("/auth/me", { token, signal: controller.signal })
      .then((result) => setProfile(result.user))
      .catch((requestError) => {
        if (requestError.name !== "AbortError") setError(requestError.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingProfile(false);
      });
    return () => controller.abort();
  }, [token]);
  const handleChange = (event) => setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  const submit = async (event) => {
    event.preventDefault();
    setError("");
    setNotice("");
    if (form.newPassword !== form.confirmPassword) {
      setError("The new password and confirmation do not match.");
      return;
    }
    setSaving(true);
    try {
      const result = await apiRequest("/auth/password", { method: "PATCH", token, body: form });
      setNotice(result.message || "Password changed. Please log in again.");
      setForm({ currentPassword: "", newPassword: "", confirmPassword: "" });
      clearSession();
      navigate("/login", { replace: true, state: { message: result.message || "Password changed. Please log in again." } });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  };
  const refreshProfile = async () => {
    setError("");
    try {
      const next = await refreshUser();
      if (next) setProfile(next);
    } catch (requestError) {
      setError(requestError.message);
    }
  };
  return (
    <CustomerFrame active="/customer/settings" title="Account settings" description="Review your account details and keep your sign-in secure.">
      <div className="settings-stack">
        <section className="customer-panel">
          <div className="customer-panel-heading"><div><span className="eyebrow">Personal information</span><h2>Profile</h2></div><span className="read-only-label"><UserIcon size={14} /> Account details</span></div>
          <p className="settings-intro">These account details are currently read-only. Contact support if you need to change your name or email address.</p>
          <Alert>{error}</Alert>
          {loadingProfile ? <CustomerLoading label="Loading profile..." /> : (
            <div className="profile-details">
              <div><small>First name</small><strong>{profile?.firstName || "—"}</strong></div>
              <div><small>Last name</small><strong>{profile?.lastName || "—"}</strong></div>
              <div><small>Email address</small><strong>{profile?.email || "—"}</strong></div>
              <div><small>Phone number</small><strong>{profile?.phone || "Not provided"}</strong></div>
              <div><small>Account role</small><strong>{(profile?.role || "customer").replaceAll("_", " ")}</strong></div>
              <div><small>Email verification</small><strong className={profile?.emailVerified ? "verified-value" : ""}>{profile?.emailVerified ? "Verified" : "Not verified"}</strong></div>
              <button className="text-link-button profile-refresh" type="button" onClick={refreshProfile}><Refresh size={14} /> Refresh account details</button>
            </div>
          )}
        </section>
        <section className="customer-panel">
          <div className="customer-panel-heading"><div><span className="eyebrow">Sign-in security</span><h2>Change password</h2></div><span className="read-only-label"><ShieldCheck size={14} /> Secure account</span></div>
          <form className="settings-password-form" onSubmit={submit}>
            <Field label="Current password" type="password" name="currentPassword" value={form.currentPassword} onChange={handleChange} placeholder="Enter your current password" autoComplete="current-password" />
            <Field label="New password" type="password" name="newPassword" value={form.newPassword} onChange={handleChange} placeholder="Create a strong password" autoComplete="new-password" minLength={12} maxLength={128} hint="Use at least 12 characters." />
            <Field label="Confirm new password" type="password" name="confirmPassword" value={form.confirmPassword} onChange={handleChange} placeholder="Enter your new password again" autoComplete="new-password" minLength={12} maxLength={128} />
            <p className="settings-intro">You’ll be asked to log in again after changing your password.</p>
            <button className="button button-primary" type="submit" disabled={saving}>{saving ? "Updating password..." : "Update password"} <ArrowRight size={15} /></button>
          </form>
        </section>
      </div>
    </CustomerFrame>
  );
}
