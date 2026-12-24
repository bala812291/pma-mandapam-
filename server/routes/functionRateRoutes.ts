import { Router } from "express";
import { z } from "zod";
import type { DbExecutor } from "../db.js";
import { requirePermission } from "../auth.js";
import { generateShortCode, writeAuditLog } from "../utils/codes.js";
import { getTodayIST } from "../../shared/calculations.js";

const createRateSchema = z.object({
  nameEn: z.string().min(2),
  nameTa: z.string().min(1),
  baseRatePaise: z.number().int().min(0),
  specialRatePaise: z.number().int().min(0).nullable().optional(),
  effectiveDate: z.string().optional(),
  isVerified: z.boolean().optional(),
  isActive: z.boolean().optional(),
  description: z.string().optional()
});

const updateRateSchema = createRateSchema.partial().extend({
  reason: z.string().optional()
});

export function createFunctionRateRoutes(db: DbExecutor) {
  const router = Router();

  router.get("/", requirePermission("function_rates.view"), async (req, res, next) => {
    try {
      const search = String(req.query.search ?? "").trim();
      const activeOnly = req.query.activeOnly === "true";

      const conditions: string[] = [];
      const params: unknown[] = [];
      if (search) {
        params.push(`%${search}%`);
        conditions.push(`(LOWER(name_en) LIKE LOWER($${params.length}) OR name_ta LIKE $${params.length} OR LOWER(code) LIKE LOWER($${params.length}))`);
      }
      if (activeOnly) {
        conditions.push(`is_active = TRUE`);
      }

      const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
      const result = await db.query(
        `SELECT * FROM function_types ${where} ORDER BY base_rate_paise DESC, name_en ASC`,
        params
      );
      res.json({ data: result.rows });
    } catch (err) {
      next(err);
    }
  });

  router.post("/", requirePermission("function_rates.manage"), async (req, res, next) => {
    try {
      const parsed = createRateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid function rate input", details: parsed.error.flatten() });
        return;
      }
      const d = parsed.data;
      const code = generateShortCode("FN");
      const effDate = d.effectiveDate || getTodayIST();

      const created = await db.transaction(async (tx) => {
        const ins = await tx.query<{ id: string }>(
          `INSERT INTO function_types (code, name_en, name_ta, base_rate_paise, special_rate_paise, effective_date, is_verified, is_active, description)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           RETURNING *`,
          [
            code,
            d.nameEn.trim(),
            d.nameTa.trim(),
            d.baseRatePaise,
            d.specialRatePaise ?? null,
            effDate,
            d.isVerified ?? true,
            d.isActive ?? true,
            d.description?.trim() || null
          ]
        );
        const fn = ins.rows[0];
        await tx.query(
          `INSERT INTO function_rate_history (function_type_id, old_rate_paise, new_rate_paise, old_special_rate_paise, new_special_rate_paise, effective_date, reason, changed_by)
           VALUES ($1, NULL, $2, NULL, $3, $4, $5, $6)`,
          [fn.id, d.baseRatePaise, d.specialRatePaise ?? null, effDate, "Initial creation", req.adminUser!.id]
        );
        await writeAuditLog(tx, req, {
          action: "function_rate_created",
          module: "function_rates",
          entityType: "function_type",
          entityId: String(fn.id),
          details: { nameEn: d.nameEn, baseRatePaise: d.baseRatePaise }
        });
        return fn;
      });

      res.status(201).json({ data: created });
    } catch (err) {
      next(err);
    }
  });

  // IMPORTANT: Updating a function rate NEVER alters existing bookings (bookings store rate snapshots).
  router.patch("/:id", requirePermission("function_rates.manage"), async (req, res, next) => {
    try {
      const parsed = updateRateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid update payload", details: parsed.error.flatten() });
        return;
      }
      const d = parsed.data;
      const id = String(req.params.id);

      const updated = await db.transaction(async (tx) => {
        const curRes = await tx.query<{
          id: string;
          name_en: string;
          name_ta: string;
          base_rate_paise: string;
          special_rate_paise: string | null;
          effective_date: string;
          is_verified: boolean;
          is_active: boolean;
          description: string | null;
        }>(`SELECT * FROM function_types WHERE id = $1 FOR UPDATE`, [id]);

        const cur = curRes.rows[0];
        if (!cur) {
          throw Object.assign(new Error("Function type not found"), { status: 404 });
        }

        const newRate = d.baseRatePaise ?? Number(cur.base_rate_paise);
        const newSpecial =
          d.specialRatePaise !== undefined
            ? d.specialRatePaise
            : cur.special_rate_paise !== null
              ? Number(cur.special_rate_paise)
              : null;
        const effDate = d.effectiveDate || getTodayIST();

        const upd = await tx.query(
          `UPDATE function_types
           SET name_en = $1,
               name_ta = $2,
               base_rate_paise = $3,
               special_rate_paise = $4,
               effective_date = $5,
               is_verified = $6,
               is_active = $7,
               description = $8
           WHERE id = $9
           RETURNING *`,
          [
            d.nameEn?.trim() ?? cur.name_en,
            d.nameTa?.trim() ?? cur.name_ta,
            newRate,
            newSpecial,
            effDate,
            d.isVerified ?? cur.is_verified,
            d.isActive ?? cur.is_active,
            d.description !== undefined ? d.description : cur.description,
            id
          ]
        );

        if (
          newRate !== Number(cur.base_rate_paise) ||
          newSpecial !== (cur.special_rate_paise !== null ? Number(cur.special_rate_paise) : null)
        ) {
          await tx.query(
            `INSERT INTO function_rate_history (
              function_type_id, old_rate_paise, new_rate_paise,
              old_special_rate_paise, new_special_rate_paise, effective_date, reason, changed_by
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
            [
              id,
              Number(cur.base_rate_paise),
              newRate,
              cur.special_rate_paise !== null ? Number(cur.special_rate_paise) : null,
              newSpecial,
              effDate,
              d.reason || "Rate updated by admin",
              req.adminUser!.id
            ]
          );
        }

        await writeAuditLog(tx, req, {
          action: "function_rate_updated",
          module: "function_rates",
          entityType: "function_type",
          entityId: id,
          details: {
            oldRatePaise: Number(cur.base_rate_paise),
            newRatePaise: newRate,
            isActive: d.isActive ?? cur.is_active,
            isVerified: d.isVerified ?? cur.is_verified
          }
        });

        return upd.rows[0];
      });

      res.json({ data: updated });
    } catch (err) {
      next(err);
    }
  });

  router.get("/:id/history", requirePermission("function_rates.view"), async (req, res, next) => {
    try {
      const result = await db.query(
        `SELECT h.*, p.full_name AS changed_by_name
         FROM function_rate_history h
         LEFT JOIN profiles p ON p.id = h.changed_by
         WHERE h.function_type_id = $1
         ORDER BY h.created_at DESC`,
        [req.params.id]
      );
      res.json({ data: result.rows });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/:id", requirePermission("function_rates.manage"), async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const used = await db.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM bookings WHERE function_type_id = $1`,
        [id]
      );
      if (Number(used.rows[0].cnt) > 0) {
        // Deactivate instead of hard delete when referenced by historical bookings
        const deactivated = await db.query(
          `UPDATE function_types SET is_active = FALSE WHERE id = $1 RETURNING *`,
          [id]
        );
        await writeAuditLog(db, req, {
          action: "function_rate_deactivated",
          module: "function_rates",
          entityType: "function_type",
          entityId: id
        });
        res.json({ data: deactivated.rows[0], softDeactivated: true });
        return;
      }

      await db.query(`DELETE FROM function_types WHERE id = $1`, [id]);
      await writeAuditLog(db, req, {
        action: "function_rate_deleted",
        module: "function_rates",
        entityType: "function_type",
        entityId: id
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
