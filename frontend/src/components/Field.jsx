import { useState } from "react";
import {
  FiEye as Eye,
  FiEyeOff as EyeOff,
  FiLock as LockKeyhole,
  FiMail as Mail,
} from "react-icons/fi";

export function Field({ label, type = "text", name, value, onChange, placeholder, autoComplete, required = true, hint, minLength, maxLength }) {
  const [show, setShow] = useState(false);
  const isPassword = type === "password";
  return (
    <label className="form-field">
      <span>{label}</span>
      <div className="input-wrap">
        {type === "email" && <Mail size={17} />}
        {isPassword && <LockKeyhole size={17} />}
        <input
          type={isPassword ? (show ? "text" : "password") : type}
          name={name}
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          autoComplete={autoComplete}
          required={required}
          minLength={minLength}
          maxLength={maxLength}
        />
        {isPassword && <button className="password-toggle" type="button" onClick={() => setShow((current) => !current)} aria-label={show ? "Hide password" : "Show password"}>{show ? <EyeOff size={17} /> : <Eye size={17} />}</button>}
      </div>
      {hint && <small className="field-hint">{hint}</small>}
    </label>
  );
}
