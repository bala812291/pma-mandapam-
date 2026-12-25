import React, { createContext, useContext, useEffect, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import type { AuthUser } from "../../shared/types";
import {
  apiFetch,
  clearStoredSession,
  getStoredToken,
  getStoredUser,
  setStoredSession
} from "../lib/api";
import { getFirebaseAuth, isFirebaseMode } from "../lib/firebase";

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  hasPermission: (...codes: string[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(() => getStoredUser<AuthUser>());
  const [loading, setLoading] = useState<boolean>(
    isFirebaseMode ? true : Boolean(getStoredToken())
  );

  useEffect(() => {
    if (isFirebaseMode) {
      const auth = getFirebaseAuth();
      const unsub = onAuthStateChanged(auth, async (fbUser) => {
        if (!fbUser) {
          clearStoredSession();
          setUser(null);
          setLoading(false);
          return;
        }
        try {
          const token = await fbUser.getIdToken();
          const res = await apiFetch<{ user: AuthUser }>("/api/auth/me");
          setUser(res.user);
          setStoredSession(token, res.user);
        } catch {
          clearStoredSession();
          setUser(null);
        } finally {
          setLoading(false);
        }
      });
      return () => unsub();
    }

    const token = getStoredToken();
    if (!token) {
      setLoading(false);
      return;
    }
    apiFetch<{ user: AuthUser }>("/api/auth/me")
      .then((res) => {
        setUser(res.user);
        setStoredSession(token, res.user);
      })
      .catch(() => {
        clearStoredSession();
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, []);

  async function login(email: string, password: string) {
    const res = await apiFetch<{ accessToken: string; user: AuthUser }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password })
    });
    setStoredSession(res.accessToken, res.user);
    setUser(res.user);
  }

  async function logout() {
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Ignore logout network error
    }
    clearStoredSession();
    setUser(null);
  }

  function hasPermission(...codes: string[]) {
    if (!user) return false;
    if (user.roleCode === "super_admin") return true;
    return codes.some((c) => user.permissions.includes(c));
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, hasPermission }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
