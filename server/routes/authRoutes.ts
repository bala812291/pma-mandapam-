import { Router } from "express";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { DbExecutor } from "../db.js";
import {
  loadAdminUserById,
  signSessionToken,
  verifyPassword,
  requirePermission
} from "../auth.js";
import { writeAuditLog } from "../utils/codes.js";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6)
});

export function createAuthRoutes(db: DbExecutor, requireAuth: ReturnType<typeof import("../auth.js").createAuthMiddleware>) {
  const router = Router();

  // Strictly admin-only login. NO public registration endpoint exists.
  router.post("/login", async (req, res, next) => {
    try {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid email or password format" });
        return;
      }
      const { email, password } = parsed.data;
      const normalizedEmail = email.trim().toLowerCase();
      const ip =
        (req.headers["x-forwarded-for"] as string | undefined)?.split(",")[0]?.trim() ||
        req.socket?.remoteAddress ||
        null;
      const userAgent = req.headers["user-agent"] || null;

      // Look up active admin profile
      const profileRes = await db.query<{
        id: string;
        email: string;
        password_hash: string | null;
        is_active: boolean;
      }>(
        `SELECT id, email, password_hash, is_active FROM profiles WHERE LOWER(email) = $1 LIMIT 1`,
        [normalizedEmail]
      );
      const profile = profileRes.rows[0];

      let authenticatedUserId: string | null = null;
      let accessToken: string | null = null;

      // 1. Try Supabase Auth if configured
      const supabaseUrl = process.env.SUPABASE_URL;
      const supabaseAnonKey = process.env.SUPABASE_ANON_KEY;
      if (supabaseUrl && supabaseAnonKey && !supabaseUrl.includes("your-project-ref")) {
        const sb = createClient(supabaseUrl, supabaseAnonKey, {
          auth: { autoRefreshToken: false, persistSession: false }
        });
        const { data, error } = await sb.auth.signInWithPassword({
          email: normalizedEmail,
          password
        });
        if (!error && data.user && data.session) {
          authenticatedUserId = data.user.id;
          accessToken = data.session.access_token;
        }
      }

      // 2. Fallback / Local PostgreSQL scrypt password verification (if profile has password_hash)
      if (!authenticatedUserId && profile?.password_hash) {
        if (verifyPassword(password, profile.password_hash)) {
          authenticatedUserId = profile.id;
          const ttl = Number(process.env.SESSION_EXPIRY_SECONDS || 28800);
          accessToken = signSessionToken({
            sub: profile.id,
            email: profile.email,
            exp: Math.floor(Date.now() / 1000) + ttl
          });
        }
      }

      if (!authenticatedUserId || !accessToken) {
        await db.query(
          `INSERT INTO login_history (user_id, email, status, ip_address, user_agent, failure_reason)
           VALUES ($1, $2, 'failed', $3, $4, $5)`,
          [profile?.id ?? null, normalizedEmail, ip, userAgent, "Invalid credentials"]
        );
        await writeAuditLog(db, req, {
          userId: profile?.id ?? null,
          userEmail: normalizedEmail,
          action: "failed_login",
          module: "auth",
          details: { reason: "Invalid credentials" }
        });
        res.status(401).json({ error: "Invalid administrator email or password" });
        return;
      }

      const adminUser = await loadAdminUserById(db, authenticatedUserId);
      if (!adminUser) {
        await db.query(
          `INSERT INTO login_history (user_id, email, status, ip_address, user_agent, failure_reason)
           VALUES ($1, $2, 'failed', $3, $4, $5)`,
          [authenticatedUserId, normalizedEmail, ip, userAgent, "Profile inactive or not authorized"]
        );
        res.status(403).json({ error: "Administrator account is inactive or unauthorized" });
        return;
      }

      await db.query(`UPDATE profiles SET last_login_at = NOW() WHERE id = $1`, [adminUser.id]);
      await db.query(
        `INSERT INTO login_history (user_id, email, status, ip_address, user_agent)
         VALUES ($1, $2, 'success', $3, $4)`,
        [adminUser.id, adminUser.email, ip, userAgent]
      );
      await writeAuditLog(db, req, {
        userId: adminUser.id,
        userEmail: adminUser.email,
        userRole: adminUser.roleCode,
        action: "login",
        module: "auth",
        entityType: "profile",
        entityId: adminUser.id
      });

      const expiresIn = Number(process.env.SESSION_EXPIRY_SECONDS || 28800);
      res.json({
        accessToken,
        expiresIn,
        user: adminUser
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/logout", requireAuth, async (req, res, next) => {
    try {
      const user = req.adminUser!;
      const ip =
        (req.headers["x-forwarded-for"] as string | undefined)?.split(",")[0]?.trim() ||
        req.socket?.remoteAddress ||
        null;
      await db.query(
        `INSERT INTO login_history (user_id, email, status, ip_address, user_agent)
         VALUES ($1, $2, 'logout', $3, $4)`,
        [user.id, user.email, ip, req.headers["user-agent"] || null]
      );
      await writeAuditLog(db, req, {
        action: "logout",
        module: "auth",
        entityType: "profile",
        entityId: user.id
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.get("/me", requireAuth, (req, res) => {
    res.json({ user: req.adminUser });
  });

  router.get("/login-history", requireAuth, requirePermission("users.manage", "audit_logs.view"), async (_req, res, next) => {
    try {
      const result = await db.query(
        `SELECT lh.*, p.full_name
         FROM login_history lh
         LEFT JOIN profiles p ON p.id = lh.user_id
         ORDER BY lh.created_at DESC
         LIMIT 100`
      );
      res.json({ data: result.rows });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
