import { Router } from "express";
import { z } from "zod";
import type { DbExecutor } from "../db.js";
import { requirePermission } from "../auth.js";
import { generateShortCode, writeAuditLog } from "../utils/codes.js";

const customerSchema = z.object({
  name: z.string().min(2),
  mobile: z.string().min(6),
  address: z.string().optional().nullable(),
  location: z.string().optional().nullable(),
  notes: z.string().optional().nullable()
});

export function createCustomerRoutes(db: DbExecutor) {
  const router = Router();

  router.get("/", requirePermission("customers.view"), async (req, res, next) => {
    try {
      const search = String(req.query.search ?? "").trim();
      const params: unknown[] = [];
      let where = "";
      if (search) {
        params.push(`%${search}%`);
        where = `WHERE LOWER(c.name) LIKE LOWER($1) OR c.mobile LIKE $1 OR LOWER(c.customer_code) LIKE LOWER($1)`;
      }

      const result = await db.query(
        `SELECT c.*,
                (SELECT COUNT(*)::int FROM bookings b WHERE b.customer_id = c.id) AS booking_count,
                (SELECT COUNT(*)::int FROM vessel_issues vi WHERE vi.customer_id = c.id) AS vessel_issue_count,
                (
                  COALESCE((SELECT SUM(b.remaining_balance_paise) FROM bookings b WHERE b.customer_id = c.id AND b.booking_status <> 'cancelled'), 0) +
                  COALESCE((SELECT SUM(vi.balance_paise) FROM vessel_issues vi WHERE vi.customer_id = c.id), 0)
                )::bigint AS outstanding_balance_paise
         FROM customers c
         ${where}
         ORDER BY c.created_at DESC`,
        params
      );
      res.json({ data: result.rows });
    } catch (err) {
      next(err);
    }
  });

  router.get("/:id", requirePermission("customers.view"), async (req, res, next) => {
    try {
      const { id } = req.params;
      const [custRes, bookingsRes, issuesRes, returnsRes, paymentsRes, receiptsRes] =
        await Promise.all([
          db.query(`SELECT * FROM customers WHERE id = $1 LIMIT 1`, [id]),
          db.query(`SELECT * FROM bookings WHERE customer_id = $1 ORDER BY function_date DESC`, [id]),
          db.query(`SELECT * FROM vessel_issues WHERE customer_id = $1 ORDER BY issue_date DESC`, [id]),
          db.query(`SELECT * FROM vessel_returns WHERE customer_id = $1 ORDER BY return_date DESC`, [id]),
          db.query(
            `SELECT 'booking' AS source, payment_code, payment_date, amount_paise, payment_mode, transaction_ref, created_at
             FROM booking_payments WHERE customer_id = $1
             UNION ALL
             SELECT 'vessel' AS source, payment_code, payment_date, amount_paise, payment_mode, transaction_ref, created_at
             FROM vessel_payments WHERE customer_id = $1
             ORDER BY created_at DESC`,
            [id]
          ),
          db.query(`SELECT * FROM receipts WHERE customer_id = $1 ORDER BY created_at DESC`, [id])
        ]);

      if (!custRes.rows[0]) {
        res.status(404).json({ error: "Customer not found" });
        return;
      }

      res.json({
        data: custRes.rows[0],
        bookings: bookingsRes.rows,
        vesselIssues: issuesRes.rows,
        vesselReturns: returnsRes.rows,
        payments: paymentsRes.rows,
        receipts: receiptsRes.rows
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/", requirePermission("customers.manage"), async (req, res, next) => {
    try {
      const parsed = customerSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid customer payload", details: parsed.error.flatten() });
        return;
      }
      const d = parsed.data;
      const code = generateShortCode("CUS");
      const ins = await db.query(
        `INSERT INTO customers (customer_code, name, mobile, address, location, notes)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [code, d.name.trim(), d.mobile.trim(), d.address?.trim() || null, d.location?.trim() || null, d.notes?.trim() || null]
      );
      await writeAuditLog(db, req, {
        action: "customer_created",
        module: "customers",
        entityType: "customer",
        entityId: String(ins.rows[0].id),
        details: { name: d.name, mobile: d.mobile }
      });
      res.status(201).json({ data: ins.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/:id", requirePermission("customers.manage"), async (req, res, next) => {
    try {
      const parsed = customerSchema.partial().safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid customer update" });
        return;
      }
      const d = parsed.data;
      const { id } = req.params;
      const curRes = await db.query(`SELECT * FROM customers WHERE id = $1`, [id]);
      const cur = curRes.rows[0] as Record<string, unknown> | undefined;
      if (!cur) {
        res.status(404).json({ error: "Customer not found" });
        return;
      }

      const upd = await db.query(
        `UPDATE customers
         SET name = $1, mobile = $2, address = $3, location = $4, notes = $5
         WHERE id = $6 RETURNING *`,
        [
          d.name?.trim() ?? cur.name,
          d.mobile?.trim() ?? cur.mobile,
          d.address !== undefined ? d.address : cur.address,
          d.location !== undefined ? d.location : cur.location,
          d.notes !== undefined ? d.notes : cur.notes,
          id
        ]
      );
      await writeAuditLog(db, req, {
        action: "customer_updated",
        module: "customers",
        entityType: "customer",
        entityId: String(id)
      });
      res.json({ data: upd.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
