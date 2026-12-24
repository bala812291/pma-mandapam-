import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import type { AuthUser, RoleCode } from "../shared/types.js";
import type { DbExecutor } from "./db.js";
import { getSupabaseAdmin } from "./db.js";

declare global {
  namespace Express {
    interface Request {
      adminUser?: AuthUser;
    }
  }
}

function getSigningSecret(): string {
  return (
    process.env.AUTH_TOKEN_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    "pma-local-dev-secret-change-in-production"
  );
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(":");
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function signSessionToken(payload: {
  sub: string;
  email: string;
  exp: number;
}): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(body)
    .digest("base64url");
  return `${body}.${sig}`;
}

export function verifySessionToken(
  token: string
): { sub: string; email: string; exp: number } | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expectedSig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(body)
    .digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!parsed.sub || !parsed.exp || Date.now() / 1000 > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function loadAdminUserById(
  db: DbExecutor,
  userId: string
): Promise<AuthUser | null> {
  const profileRes = await db.query<{
    id: string;
    email: string;
    full_name: string;
    phone: string | null;
    is_active: boolean;
    role_code: RoleCode;
    role_name_en: string;
    role_name_ta: string;
    role_id: string;
  }>(
    `SELECT p.id, p.email, p.full_name, p.phone, p.is_active,
            r.id AS role_id, r.code AS role_code, r.name_en AS role_name_en, r.name_ta AS role_name_ta
     FROM profiles p
     JOIN roles r ON r.id = p.role_id
     WHERE p.id = $1
     LIMIT 1`,
    [userId]
  );

  const row = profileRes.rows[0];
  if (!row || !row.is_active) return null;

  const permRes = await db.query<{ code: string }>(
    `SELECT perm.code
     FROM role_permissions rp
     JOIN permissions perm ON perm.id = rp.permission_id
     WHERE rp.role_id = $1`,
    [row.role_id]
  );

  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    phone: row.phone,
    roleCode: row.role_code,
    roleNameEn: row.role_name_en,
    roleNameTa: row.role_name_ta,
    permissions: permRes.rows.map((p) => p.code),
    isActive: row.is_active
  };
}

export function createAuthMiddleware(db: DbExecutor) {
  return async function requireAuth(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader?.startsWith("Bearer ")) {
        res.status(401).json({ error: "Authentication required" });
        return;
      }

      const token = authHeader.slice(7).trim();
      let userId: string | null = null;

      // 1. Check local HMAC session token first if signed by our server
      const localPayload = verifySessionToken(token);
      if (localPayload) {
        userId = localPayload.sub;
      } else {
        // 2. Verify Supabase Auth JWT
        const supabaseAdmin = getSupabaseAdmin();
        if (supabaseAdmin) {
          const { data, error } = await supabaseAdmin.auth.getUser(token);
          if (!error && data.user) {
            userId = data.user.id;
          }
        }
      }

      if (!userId) {
        res.status(401).json({ error: "Invalid or expired session token" });
        return;
      }

      const adminUser = await loadAdminUserById(db, userId);
      if (!adminUser) {
        res.status(403).json({ error: "Unauthorized or inactive administrator account" });
        return;
      }

      req.adminUser = adminUser;
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requirePermission(...requiredCodes: string[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const user = req.adminUser;
    if (!user) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }
    if (user.roleCode === "super_admin") {
      next();
      return;
    }
    const allowed = requiredCodes.some((code) => user.permissions.includes(code));
    if (!allowed) {
      res.status(403).json({
        error: "Forbidden: insufficient role permissions",
        required: requiredCodes
      });
      return;
    }
    next();
  };
}
