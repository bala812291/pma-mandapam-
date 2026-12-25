import { isFirebaseMode } from "./firebase";
import { firebaseApiRequest } from "./firebaseApi";

const TOKEN_KEY = "pma_admin_token";
const USER_KEY = "pma_admin_user";

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredSession(token: string, user: unknown): void {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearStoredSession(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export function getStoredUser<T>(): T | null {
  const raw = localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  if (isFirebaseMode) {
    try {
      return await firebaseApiRequest<T>(path, options);
    } catch (err: any) {
      if (err?.status === 401 && !path.includes("/auth/login")) {
        clearStoredSession();
        window.location.href = "/login";
      }
      throw new ApiError(err?.message || "Firebase request failed", err?.status || 500);
    }
  }

  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  if (!headers.has("Content-Type") && options.body) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const res = await fetch(path.startsWith("/api") ? path : `/api${path}`, {
    ...options,
    headers
  });

  if (res.status === 401 && !path.includes("/auth/login")) {
    clearStoredSession();
    window.location.href = "/login";
    throw new ApiError("Session expired. Please sign in again.", 401);
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(data.error || `Request failed (${res.status})`, res.status);
  }
  return data as T;
}
