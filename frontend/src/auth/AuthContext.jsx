import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { apiRequest } from "../lib/api.js";

const AuthContext = createContext(null);
const STORAGE_KEY = "profitlink.session";

function getTokenExpiration(token) {
  try {
    const encodedPayload = token.split(".")[1];
    if (!encodedPayload) return null;
    const normalized = encodedPayload.replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=")));
    return Number.isFinite(payload.exp) ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

function readSession() {
  try {
    const stored = sessionStorage.getItem(STORAGE_KEY);
    return stored ? JSON.parse(stored) : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(readSession);

  const saveSession = useCallback((payload) => {
    const next = {
      token: payload.token,
      refreshToken: payload.refreshToken,
      user: payload.user,
    };
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    setSession(next);
  }, []);

  const clearSession = useCallback(() => {
    sessionStorage.removeItem(STORAGE_KEY);
    setSession(null);
  }, []);

  useEffect(() => {
    const expiresAt = session?.token ? getTokenExpiration(session.token) : null;
    if (!expiresAt) return undefined;

    let timeout;
    const checkExpiration = () => {
      const delay = expiresAt - Date.now();
      if (delay <= 0) {
        clearSession();
        return;
      }
      timeout = window.setTimeout(checkExpiration, Math.min(delay, 2_147_000_000));
    };

    checkExpiration();
    return () => window.clearTimeout(timeout);
  }, [session?.token, clearSession]);

  const refreshUser = useCallback(async () => {
    if (!session?.token) return null;
    const result = await apiRequest("/auth/me", { token: session.token });
    const next = { ...session, user: result.user };
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    setSession(next);
    return result.user;
  }, [session]);

  const login = useCallback(async (credentials) => {
    const result = await apiRequest("/auth/login", {
      method: "POST",
      body: credentials,
    });
    saveSession(result);
    return result;
  }, [saveSession]);

  const register = useCallback(async (details) => {
    const result = await apiRequest("/auth/register", {
      method: "POST",
      body: details,
    });
    saveSession(result);
    return result;
  }, [saveSession]);

  const logout = useCallback(async () => {
    const current = session;
    try {
      if (current?.token) {
        await apiRequest("/auth/logout", {
          method: "POST",
          token: current.token,
        });
      }
    } finally {
      clearSession();
    }
  }, [clearSession, session]);

  const value = useMemo(() => ({
    user: session?.user || null,
    token: session?.token || null,
    login,
    register,
    logout,
    refreshUser,
    clearSession,
  }), [session, login, register, logout, refreshUser, clearSession]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used within AuthProvider.");
  return value;
}
