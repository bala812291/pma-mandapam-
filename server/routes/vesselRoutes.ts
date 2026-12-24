import { Router } from "express";
import { z } from "zod";
import type { DbExecutor } from "../db.js";
import { requirePermission } from "../auth.js";
import { generateShortCode, writeAuditLog } from "../utils/codes.js";

const createVesselSchema = z.object({
  nameTa: z.string().min(1),
  nameEn: z.string().optional().nullable(),
  category: z.string().min(1).default("General"),
  initialStock: z.number().int().min(0),
  dailyRatePaise: z.number().int().min(0).nullable().optional(),
  description: z.string().optional().nullable(),
  isActive: z.boolean().optional()
});

const updateVesselSchema = z.object({
  nameTa: z.string().min(1).optional(),
  nameEn: z.string().optional().nullable(),
  category: z.string().min(1).optional(),
  dailyRatePaise: z.number().int().min(0).nullable().optional(),
  description: z.string().optional().nullable(),
  isActive: z.boolean().optional()
});

const adjustStockSchema = z.object({
  delta: z.number().int().refine((n) => n !== 0, "Delta cannot be zero"),
  reason: z.string().min(2),
  target: z.enum(["available", "repair_from_damaged"]).optional().default("available")
});

export function createVesselRoutes(db: DbExecutor) {
  const router = Router();

  router.get("/", requirePermission("vessels.view"), async (req, res, next) => {
    try {
      const search = String(req.query.search ?? "").trim();
      const category = String(req.query.category ?? "").trim();
      const activeOnly = req.query.activeOnly === "true";

      const conditions: string[] = [];
      const params: unknown[] = [];

      if (search) {
        params.push(`%${search}%`);
        conditions.push(
          `(name_ta LIKE $${params.length} OR LOWER(COALESCE(name_en, '')) LIKE LOWER($${params.length}) OR LOWER(vessel_code) LIKE LOWER($${params.length}))`
        );
      }
      if (category) {
        params.push(category);
        conditions.push(`category = $${params.length}`);
      }
      if (activeOnly) {
        conditions.push(`is_active = TRUE`);
      }

      const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
      const result = await db.query(
        `SELECT v.*,
                COALESCE((
                  SELECT SUM(vi_item.issued_qty - vi_item.returned_usable_qty - vi_item.damaged_qty - vi_item.missing_qty)
                  FROM vessel_issue_items vi_item
                  WHERE vi_item.vessel_id = v.id
                ), 0)::int AS currently_issued_qty
         FROM vessels v
         ${where}
         ORDER BY v.vessel_code ASC`,
        params
      );
      res.json({ data: result.rows });
    } catch (err) {
      next(err);
    }
  });

  router.post("/", requirePermission("vessels.manage"), async (req, res, next) => {
    try {
      const parsed = createVesselSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid vessel details", details: parsed.error.flatten() });
        return;
      }
      const d = parsed.data;
      const code = generateShortCode("VSL");
      const rateConfigured = d.dailyRatePaise !== null && d.dailyRatePaise !== undefined;

      const created = await db.transaction(async (tx) => {
        const ins = await tx.query<Record<string, unknown>>(
          `INSERT INTO vessels (
            vessel_code, name_ta, name_en, category, initial_stock, available_stock,
            daily_rate_paise, rate_configured, description, is_active
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
          RETURNING *`,
          [
            code,
            d.nameTa.trim(),
            d.nameEn?.trim() || null,
            d.category.trim(),
            d.initialStock,
            d.initialStock,
            d.dailyRatePaise ?? null,
            rateConfigured,
            d.description?.trim() || null,
            d.isActive ?? true
          ]
        );
        const vessel = ins.rows[0];
        if (d.initialStock > 0) {
          await tx.query(
            `INSERT INTO vessel_stock_movements (vessel_id, movement_type, quantity_delta, balance_after, reference_type, notes, created_by)
             VALUES ($1, 'initial', $2, $3, 'vessel_master', $4, $5)`,
            [vessel.id, d.initialStock, d.initialStock, "New vessel added", req.adminUser!.id]
          );
        }
        await writeAuditLog(tx, req, {
          action: "vessel_created",
          module: "vessels",
          entityType: "vessel",
          entityId: String(vessel.id),
          details: { vesselCode: code, nameTa: d.nameTa, initialStock: d.initialStock }
        });
        return vessel;
      });

      res.status(201).json({ data: created });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/:id", requirePermission("vessels.manage"), async (req, res, next) => {
    try {
      const parsed = updateVesselSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid vessel update", details: parsed.error.flatten() });
        return;
      }
      const d = parsed.data;
      const id = String(req.params.id);

      const updated = await db.transaction(async (tx) => {
        const curRes = await tx.query<{
          id: string;
          name_ta: string;
          name_en: string | null;
          category: string;
          daily_rate_paise: string | null;
          rate_configured: boolean;
          description: string | null;
          is_active: boolean;
        }>(`SELECT * FROM vessels WHERE id = $1 FOR UPDATE`, [id]);

        const cur = curRes.rows[0];
        if (!cur) {
          throw Object.assign(new Error("Vessel not found"), { status: 404 });
        }

        const nextRate =
          d.dailyRatePaise !== undefined
            ? d.dailyRatePaise
            : cur.daily_rate_paise !== null
              ? Number(cur.daily_rate_paise)
              : null;
        const nextConfigured = nextRate !== null;

        const upd = await tx.query(
          `UPDATE vessels
           SET name_ta = $1,
               name_en = $2,
               category = $3,
               daily_rate_paise = $4,
               rate_configured = $5,
               description = $6,
               is_active = $7
           WHERE id = $8
           RETURNING *`,
          [
            d.nameTa?.trim() ?? cur.name_ta,
            d.nameEn !== undefined ? d.nameEn?.trim() || null : cur.name_en,
            d.category?.trim() ?? cur.category,
            nextRate,
            nextConfigured,
            d.description !== undefined ? d.description?.trim() || null : cur.description,
            d.isActive ?? cur.is_active,
            id
          ]
        );

        await writeAuditLog(tx, req, {
          action: "vessel_updated",
          module: "vessels",
          entityType: "vessel",
          entityId: id,
          details: {
            oldRatePaise: cur.daily_rate_paise ? Number(cur.daily_rate_paise) : null,
            newRatePaise: nextRate,
            isActive: d.isActive ?? cur.is_active
          }
        });
        return upd.rows[0];
      });

      res.json({ data: updated });
    } catch (err) {
      next(err);
    }
  });

  router.post("/:id/stock", requirePermission("vessels.manage"), async (req, res, next) => {
    try {
      const parsed = adjustStockSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid stock adjustment", details: parsed.error.flatten() });
        return;
      }
      const d = parsed.data;
      const id = String(req.params.id);

      const updated = await db.transaction(async (tx) => {
        const curRes = await tx.query<{
          id: string;
          initial_stock: number;
          available_stock: number;
          damaged_stock: number;
        }>(`SELECT id, initial_stock, available_stock, damaged_stock FROM vessels WHERE id = $1 FOR UPDATE`, [
          id
        ]);
        const cur = curRes.rows[0];
        if (!cur) {
          throw Object.assign(new Error("Vessel not found"), { status: 404 });
        }

        let newAvailable = cur.available_stock;
        let newInitial = cur.initial_stock;
        let newDamaged = cur.damaged_stock;
        let movementType = d.delta > 0 ? "adjustment_add" : "adjustment_remove";

        if (d.target === "repair_from_damaged") {
          const restoreQty = Math.abs(d.delta);
          if (restoreQty > cur.damaged_stock) {
            throw Object.assign(
              new Error(`Cannot restore ${restoreQty} units; only ${cur.damaged_stock} damaged`),
              { status: 400 }
            );
          }
          newDamaged -= restoreQty;
          newAvailable += restoreQty;
          movementType = "repair_restore";
        } else {
          newAvailable += d.delta;
          newInitial += d.delta;
          if (newAvailable < 0 || newInitial < 0) {
            throw Object.assign(
              new Error("Stock adjustment rejected: stock quantities cannot become negative"),
              { status: 400 }
            );
          }
        }

        const upd = await tx.query(
          `UPDATE vessels
           SET initial_stock = $1, available_stock = $2, damaged_stock = $3
           WHERE id = $4
           RETURNING *`,
          [newInitial, newAvailable, newDamaged, id]
        );

        await tx.query(
          `INSERT INTO vessel_stock_movements (vessel_id, movement_type, quantity_delta, balance_after, reference_type, notes, created_by)
           VALUES ($1, $2, $3, $4, 'stock_adjustment', $5, $6)`,
          [id, movementType, d.delta, newAvailable, d.reason.trim(), req.adminUser!.id]
        );

        await writeAuditLog(tx, req, {
          action: "vessel_stock_adjusted",
          module: "vessels",
          entityType: "vessel",
          entityId: id,
          details: { delta: d.delta, target: d.target, newAvailable, reason: d.reason }
        });

        return upd.rows[0];
      });

      res.json({ data: updated });
    } catch (err) {
      next(err);
    }
  });

  router.get("/:id/history", requirePermission("vessels.view"), async (req, res, next) => {
    try {
      const [movementsRes, issuesRes] = await Promise.all([
        db.query(
          `SELECT m.*, p.full_name AS created_by_name
           FROM vessel_stock_movements m
           LEFT JOIN profiles p ON p.id = m.created_by
           WHERE m.vessel_id = $1
           ORDER BY m.created_at DESC
           LIMIT 100`,
          [req.params.id]
        ),
        db.query(
          `SELECT vii.*, vi.issue_code, vi.customer_name, vi.issue_date, vi.expected_return_date, vi.issue_status
           FROM vessel_issue_items vii
           JOIN vessel_issues vi ON vi.id = vii.issue_id
           WHERE vii.vessel_id = $1
           ORDER BY vi.issue_date DESC
           LIMIT 50`,
          [req.params.id]
        )
      ]);

      res.json({
        movements: movementsRes.rows,
        issues: issuesRes.rows
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
