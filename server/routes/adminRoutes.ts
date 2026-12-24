import crypto from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import type { DbExecutor } from "../db.js";
import { getSupabaseAdmin } from "../db.js";
import { hashPassword, requirePermission } from "../auth.js";
import { generateShortCode, writeAuditLog } from "../utils/codes.js";

const festivalSchema = z.object({
  titleEn: z.string().min(2),
  titleTa: z.string().min(1),
  eventDate: z.string().min(10),
  endDate: z.string().optional().nullable(),
  eventType: z.enum(["festival", "pooja", "special_event", "blocked_date"]),
  mandabamId: z.string().uuid().optional().nullable(),
  blocksMandabam: z.boolean().default(false),
  budgetPaise: z.number().int().min(0).default(0),
  notes: z.string().optional().nullable(),
  isActive: z.boolean().optional()
});

const createUserSchema = z.object({
  email: z.string().email(),
  fullName: z.string().min(2),
  phone: z.string().optional().nullable(),
  roleCode: z.enum(["super_admin", "temple_admin", "accountant", "booking_manager", "staff"]),
  password: z.string().min(8)
});

const updateUserSchema = z.object({
  fullName: z.string().min(2).optional(),
  phone: z.string().optional().nullable(),
  roleCode: z.enum(["super_admin", "temple_admin", "accountant", "booking_manager", "staff"]).optional(),
  isActive: z.boolean().optional(),
  newPassword: z.string().min(8).optional()
});

export function createAdminRoutes(db: DbExecutor) {
  const router = Router();

  // ---------------- FESTIVALS & EVENTS ----------------
  router.get("/festivals", requirePermission("festivals.manage", "bookings.view"), async (_req, res, next) => {
    try {
      const result = await db.query(
        `SELECT f.*, m.name_en AS mandabam_name
         FROM festivals_events f
         LEFT JOIN mandabams m ON m.id = f.mandabam_id
         ORDER BY f.event_date ASC`
      );
      res.json({ data: result.rows });
    } catch (err) {
      next(err);
    }
  });

  router.post("/festivals", requirePermission("festivals.manage"), async (req, res, next) => {
    try {
      const parsed = festivalSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid festival/event payload" });
        return;
      }
      const d = parsed.data;
      const code = generateShortCode("EVT");
      const ins = await db.query(
        `INSERT INTO festivals_events (
          event_code, title_en, title_ta, event_date, end_date, event_type,
          mandabam_id, blocks_mandabam, budget_paise, notes, is_active, created_by
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
        RETURNING *`,
        [
          code,
          d.titleEn.trim(),
          d.titleTa.trim(),
          d.eventDate.slice(0, 10),
          d.endDate ? d.endDate.slice(0, 10) : null,
          d.eventType,
          d.mandabamId || null,
          d.blocksMandabam,
          d.budgetPaise,
          d.notes?.trim() || null,
          d.isActive ?? true,
          req.adminUser!.id
        ]
      );
      await writeAuditLog(db, req, {
        action: "festival_created",
        module: "festivals",
        entityType: "festival_event",
        entityId: String(ins.rows[0].id),
        details: { titleEn: d.titleEn, eventDate: d.eventDate, blocksMandabam: d.blocksMandabam }
      });
      res.status(201).json({ data: ins.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/festivals/:id", requirePermission("festivals.manage"), async (req, res, next) => {
    try {
      const parsed = festivalSchema.partial().safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid festival update" });
        return;
      }
      const d = parsed.data;
      const curRes = await db.query(`SELECT * FROM festivals_events WHERE id = $1`, [req.params.id]);
      const cur = curRes.rows[0] as Record<string, unknown> | undefined;
      if (!cur) {
        res.status(404).json({ error: "Festival/event not found" });
        return;
      }
      const upd = await db.query(
        `UPDATE festivals_events
         SET title_en = $1, title_ta = $2, event_date = $3, end_date = $4, event_type = $5,
             mandabam_id = $6, blocks_mandabam = $7, budget_paise = $8, notes = $9, is_active = $10
         WHERE id = $11 RETURNING *`,
        [
          d.titleEn?.trim() ?? cur.title_en,
          d.titleTa?.trim() ?? cur.title_ta,
          d.eventDate ? d.eventDate.slice(0, 10) : cur.event_date,
          d.endDate !== undefined ? (d.endDate ? d.endDate.slice(0, 10) : null) : cur.end_date,
          d.eventType ?? cur.event_type,
          d.mandabamId !== undefined ? d.mandabamId : cur.mandabam_id,
          d.blocksMandabam ?? cur.blocks_mandabam,
          d.budgetPaise ?? cur.budget_paise,
          d.notes !== undefined ? d.notes : cur.notes,
          d.isActive ?? cur.is_active,
          req.params.id
        ]
      );
      await writeAuditLog(db, req, {
        action: "festival_updated",
        module: "festivals",
        entityType: "festival_event",
        entityId: String(req.params.id)
      });
      res.json({ data: upd.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  // ---------------- USER & ROLE MANAGEMENT (Admin-only) ----------------
  router.get("/roles", requirePermission("users.manage"), async (_req, res, next) => {
    try {
      const rolesRes = await db.query(
        `SELECT r.*,
                ARRAY_AGG(p.code ORDER BY p.code) AS permissions
         FROM roles r
         LEFT JOIN role_permissions rp ON rp.role_id = r.id
         LEFT JOIN permissions p ON p.id = rp.permission_id
         GROUP BY r.id
         ORDER BY r.name_en ASC`
      );
      res.json({ data: rolesRes.rows });
    } catch (err) {
      next(err);
    }
  });

  router.get("/users", requirePermission("users.manage"), async (_req, res, next) => {
    try {
      const usersRes = await db.query(
        `SELECT p.id, p.email, p.full_name, p.phone, p.is_active, p.last_login_at, p.created_at,
                r.code AS role_code, r.name_en AS role_name_en, r.name_ta AS role_name_ta
         FROM profiles p
         JOIN roles r ON r.id = p.role_id
         ORDER BY p.created_at DESC`
      );
      res.json({ data: usersRes.rows });
    } catch (err) {
      next(err);
    }
  });

  router.post("/users", requirePermission("users.manage"), async (req, res, next) => {
    try {
      const parsed = createUserSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid user input", details: parsed.error.flatten() });
        return;
      }
      const d = parsed.data;
      const email = d.email.trim().toLowerCase();

      const roleRes = await db.query<{ id: string }>(`SELECT id FROM roles WHERE code = $1 LIMIT 1`, [
        d.roleCode
      ]);
      if (!roleRes.rows[0]) {
        res.status(400).json({ error: "Invalid role code" });
        return;
      }

      let userId: string = crypto.randomUUID();
      const supabaseAdmin = getSupabaseAdmin();
      if (supabaseAdmin) {
        const { data, error } = await supabaseAdmin.auth.admin.createUser({
          email,
          password: d.password,
          email_confirm: true,
          user_metadata: { full_name: d.fullName.trim(), role: d.roleCode }
        });
        if (error || !data.user) {
          res.status(400).json({ error: error?.message || "Failed to create Supabase Auth user" });
          return;
        }
        userId = data.user.id;
      }

      const passwordHash = hashPassword(d.password);
      const ins = await db.query(
        `INSERT INTO profiles (id, email, full_name, phone, role_id, password_hash, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, TRUE)
         RETURNING id, email, full_name, phone, is_active, created_at`,
        [userId, email, d.fullName.trim(), d.phone?.trim() || null, roleRes.rows[0].id, passwordHash]
      );

      await writeAuditLog(db, req, {
        action: "admin_user_created",
        module: "users",
        entityType: "profile",
        entityId: userId,
        details: { email, roleCode: d.roleCode }
      });

      res.status(201).json({ data: ins.rows[0] });
    } catch (err: unknown) {
      const pgErr = err as { code?: string };
      if (pgErr?.code === "23505") {
        res.status(409).json({ error: "User with this email already exists" });
        return;
      }
      next(err);
    }
  });

  router.patch("/users/:id", requirePermission("users.manage"), async (req, res, next) => {
    try {
      const parsed = updateUserSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid user update" });
        return;
      }
      const d = parsed.data;
      const id = String(req.params.id);

      const curRes = await db.query<{
        id: string;
        email: string;
        full_name: string;
        phone: string | null;
        role_id: string;
        is_active: boolean;
      }>(`SELECT id, email, full_name, phone, role_id, is_active FROM profiles WHERE id = $1`, [id]);
      const cur = curRes.rows[0];
      if (!cur) {
        res.status(404).json({ error: "User not found" });
        return;
      }

      let nextRoleId = cur.role_id;
      if (d.roleCode) {
        const rRes = await db.query<{ id: string }>(`SELECT id FROM roles WHERE code = $1`, [d.roleCode]);
        if (!rRes.rows[0]) {
          res.status(400).json({ error: "Invalid role code" });
          return;
        }
        nextRoleId = rRes.rows[0].id;
      }

      if (d.newPassword) {
        const supabaseAdmin = getSupabaseAdmin();
        if (supabaseAdmin) {
          await supabaseAdmin.auth.admin.updateUserById(id, { password: d.newPassword });
        }
        const hash = hashPassword(d.newPassword);
        await db.query(`UPDATE profiles SET password_hash = $1 WHERE id = $2`, [hash, id]);
      }

      const upd = await db.query(
        `UPDATE profiles
         SET full_name = $1, phone = $2, role_id = $3, is_active = $4
         WHERE id = $5
         RETURNING id, email, full_name, phone, is_active`,
        [
          d.fullName?.trim() ?? cur.full_name,
          d.phone !== undefined ? d.phone : cur.phone,
          nextRoleId,
          d.isActive ?? cur.is_active,
          id
        ]
      );

      await writeAuditLog(db, req, {
        action: "user_permissions_or_status_updated",
        module: "users",
        entityType: "profile",
        entityId: id,
        details: {
          roleCode: d.roleCode,
          isActive: d.isActive ?? cur.is_active,
          passwordReset: Boolean(d.newPassword)
        }
      });

      res.json({ data: upd.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  // ---------------- AUDIT LOGS (Immutable Read-Only) ----------------
  router.get("/audit-logs", requirePermission("audit_logs.view"), async (req, res, next) => {
    try {
      const moduleFilter = String(req.query.module ?? "").trim();
      const search = String(req.query.search ?? "").trim();
      const conditions: string[] = [];
      const params: unknown[] = [];

      if (moduleFilter) {
        params.push(moduleFilter);
        conditions.push(`module = $${params.length}`);
      }
      if (search) {
        params.push(`%${search}%`);
        conditions.push(
          `(LOWER(COALESCE(user_email, '')) LIKE LOWER($${params.length}) OR LOWER(action) LIKE LOWER($${params.length}))`
        );
      }

      const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
      const result = await db.query(
        `SELECT * FROM audit_logs ${where} ORDER BY created_at DESC LIMIT 300`,
        params
      );
      res.json({ data: result.rows });
    } catch (err) {
      next(err);
    }
  });

  // ---------------- SETTINGS, MANDABAMS & BACKUP ----------------
  router.get("/settings", requirePermission("dashboard.view"), async (_req, res, next) => {
    try {
      const [settingsRes, mandabamsRes] = await Promise.all([
        db.query(`SELECT * FROM app_settings ORDER BY key ASC`),
        db.query(`SELECT * FROM mandabams ORDER BY created_at ASC`)
      ]);
      const map: Record<string, unknown> = {};
      for (const row of settingsRes.rows as Array<{ key: string; value_json: unknown }>) {
        map[row.key] = row.value_json;
      }
      res.json({ settings: map, mandabams: mandabamsRes.rows });
    } catch (err) {
      next(err);
    }
  });

  router.put("/settings/:key", requirePermission("settings.manage"), async (req, res, next) => {
    try {
      const key = String(req.params.key);
      const value = req.body?.value;
      if (value === undefined) {
        res.status(400).json({ error: "Setting value is required" });
        return;
      }
      const upd = await db.query(
        `INSERT INTO app_settings (key, value_json, updated_by, updated_at)
         VALUES ($1, $2::jsonb, $3, NOW())
         ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json, updated_by = EXCLUDED.updated_by, updated_at = NOW()
         RETURNING *`,
        [key, JSON.stringify(value), req.adminUser!.id]
      );
      await writeAuditLog(db, req, {
        action: "setting_updated",
        module: "settings",
        entityType: "app_setting",
        entityId: key,
        details: { value }
      });
      res.json({ data: upd.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  router.post("/mandabams", requirePermission("settings.manage"), async (req, res, next) => {
    try {
      const { nameEn, nameTa, location, capacity } = req.body as {
        nameEn: string;
        nameTa: string;
        location: string;
        capacity?: number;
      };
      if (!nameEn || !nameTa || !location) {
        res.status(400).json({ error: "Mandabam English name, Tamil name, and location are required" });
        return;
      }
      const code = generateShortCode("MDB");
      const ins = await db.query(
        `INSERT INTO mandabams (code, name_en, name_ta, location, capacity)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [code, nameEn.trim(), nameTa.trim(), location.trim(), Number(capacity || 500)]
      );
      await writeAuditLog(db, req, {
        action: "mandabam_created",
        module: "settings",
        entityType: "mandabam",
        entityId: String(ins.rows[0].id)
      });
      res.status(201).json({ data: ins.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  router.get("/backup/export", requirePermission("settings.manage"), async (_req, res, next) => {
    try {
      const tables = [
        "customers",
        "mandabams",
        "function_types",
        "function_rate_history",
        "bookings",
        "booking_payments",
        "vessels",
        "vessel_stock_movements",
        "vessel_issues",
        "vessel_issue_items",
        "vessel_returns",
        "vessel_return_items",
        "vessel_payments",
        "donations",
        "income",
        "expenses",
        "financial_accounts",
        "financial_transactions",
        "receipts",
        "festivals_events",
        "app_settings"
      ];
      const snapshot: Record<string, unknown[]> = {};
      for (const tbl of tables) {
        const q = await db.query(`SELECT * FROM ${tbl}`);
        snapshot[tbl] = q.rows;
      }
      res.json({
        exportedAt: new Date().toISOString(),
        system: "Sri Pattumuthu Ayyanar Temple & Mandabam Management System",
        data: snapshot
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
