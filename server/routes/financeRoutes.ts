import { Router } from "express";
import { z } from "zod";
import type { DbExecutor } from "../db.js";
import { getSupabaseAdmin } from "../db.js";
import { requirePermission } from "../auth.js";
import { generateCode, generateShortCode, writeAuditLog } from "../utils/codes.js";
import { getTodayIST } from "../../shared/calculations.js";
import {
  createReceiptRecord,
  findOrCreateCustomer,
  postFinancialLedgerEntry,
  postIncomeEntry,
  resolveDefaultAccountId
} from "../services/ledgerService.js";

const incomeSchema = z.object({
  incomeDate: z.string().min(10),
  category: z.enum([
    "Function Booking Income",
    "Vessel Rental Income",
    "Donations",
    "Pooja Income",
    "Festival Income",
    "Other Income"
  ]),
  description: z.string().min(2),
  amountPaise: z.number().int().positive(),
  paymentMode: z.string().min(1),
  transactionRef: z.string().optional().nullable(),
  accountId: z.string().uuid().optional().nullable(),
  status: z.enum(["draft", "posted"]).default("posted"),
  notes: z.string().optional().nullable(),
  language: z.enum(["en", "ta"]).optional()
});

const expenseSchema = z.object({
  expenseDate: z.string().min(10),
  category: z.enum([
    "Temple Maintenance",
    "Electricity",
    "Water",
    "Staff Salary",
    "Festival Expenses",
    "Cleaning",
    "Repairs",
    "General Expenses"
  ]),
  description: z.string().min(2),
  amountPaise: z.number().int().positive(),
  paymentMode: z.string().min(1),
  accountId: z.string().uuid().optional().nullable(),
  billAttachmentPath: z.string().optional().nullable(),
  billAttachmentName: z.string().optional().nullable(),
  notes: z.string().optional().nullable()
});

const donationSchema = z.object({
  customerId: z.string().uuid().optional().nullable(),
  donorName: z.string().min(2),
  contactNumber: z.string().optional().nullable(),
  address: z.string().optional().nullable(),
  donationDate: z.string().min(10),
  category: z.string().min(2).default("General Donation"),
  purpose: z.string().optional().nullable(),
  amountPaise: z.number().int().positive(),
  paymentMode: z.string().min(1),
  transactionRef: z.string().optional().nullable(),
  idempotencyKey: z.string().optional().nullable(),
  accountId: z.string().uuid().optional().nullable(),
  notes: z.string().optional().nullable(),
  language: z.enum(["en", "ta"]).optional()
});

const createAccountSchema = z.object({
  nameEn: z.string().min(2),
  nameTa: z.string().min(1),
  accountType: z.enum(["cash", "bank", "other"]),
  openingBalancePaise: z.number().int().default(0)
});

const transferSchema = z.object({
  fromAccountId: z.string().uuid(),
  toAccountId: z.string().uuid(),
  amountPaise: z.number().int().positive(),
  transferDate: z.string().min(10),
  notes: z.string().optional()
});

export function createFinanceRoutes(db: DbExecutor) {
  const router = Router();

  // ---------------- CENTRAL PAYMENTS OVERVIEW ----------------
  router.get("/payments", requirePermission("payments.manage", "reports.view"), async (req, res, next) => {
    try {
      const search = String(req.query.search ?? "").trim();
      const source = String(req.query.source ?? "").trim();
      const params: unknown[] = [];
      let searchClause = "";
      if (search) {
        params.push(`%${search}%`);
        searchClause = `AND (LOWER(customer_name) LIKE LOWER($1) OR LOWER(payment_code) LIKE LOWER($1) OR LOWER(COALESCE(reference_code, '')) LIKE LOWER($1))`;
      }

      const sql = `
        SELECT * FROM (
          SELECT bp.id, bp.payment_code, 'booking' AS payment_source, bp.booking_id AS entity_id,
                 b.booking_code AS reference_code, b.customer_name, bp.payment_date, bp.amount_paise,
                 bp.payment_mode, bp.transaction_ref, fa.name_en AS account_name, bp.is_reversal, bp.created_at
          FROM booking_payments bp
          JOIN bookings b ON b.id = bp.booking_id
          JOIN financial_accounts fa ON fa.id = bp.account_id
          UNION ALL
          SELECT vp.id, vp.payment_code, 'vessel' AS payment_source, vp.issue_id AS entity_id,
                 vi.issue_code AS reference_code, vi.customer_name, vp.payment_date, vp.amount_paise,
                 vp.payment_mode, vp.transaction_ref, fa.name_en AS account_name, vp.is_reversal, vp.created_at
          FROM vessel_payments vp
          JOIN vessel_issues vi ON vi.id = vp.issue_id
          JOIN financial_accounts fa ON fa.id = vp.account_id
          UNION ALL
          SELECT d.id, d.donation_code AS payment_code, 'donation' AS payment_source, d.id AS entity_id,
                 d.donation_code AS reference_code, d.donor_name AS customer_name, d.donation_date AS payment_date,
                 d.amount_paise, d.payment_mode, d.transaction_ref, fa.name_en AS account_name, d.is_reversal, d.created_at
          FROM donations d
          JOIN financial_accounts fa ON fa.id = d.account_id
        ) combined
        WHERE 1=1 ${source ? `AND payment_source = '${source.replace(/'/g, "")}'` : ""} ${searchClause}
        ORDER BY created_at DESC
        LIMIT 200
      `;
      const result = await db.query(sql, params);
      res.json({ data: result.rows });
    } catch (err) {
      next(err);
    }
  });

  // ---------------- RECEIPTS ----------------
  router.get("/receipts", requirePermission("payments.manage", "bookings.view", "vessels.view", "reports.view"), async (req, res, next) => {
    try {
      const search = String(req.query.search ?? "").trim();
      const type = String(req.query.type ?? "").trim();
      const conditions: string[] = [];
      const params: unknown[] = [];

      if (search) {
        params.push(`%${search}%`);
        conditions.push(
          `(LOWER(receipt_number) LIKE LOWER($${params.length}) OR LOWER(customer_name) LIKE LOWER($${params.length}))`
        );
      }
      if (type) {
        params.push(type);
        conditions.push(`receipt_type = $${params.length}`);
      }
      const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
      const result = await db.query(
        `SELECT r.*, p.full_name AS issued_by_name
         FROM receipts r
         LEFT JOIN profiles p ON p.id = r.issued_by
         ${where}
         ORDER BY r.created_at DESC
         LIMIT 200`,
        params
      );
      res.json({ data: result.rows });
    } catch (err) {
      next(err);
    }
  });

  router.get("/receipts/:id", requirePermission("payments.manage", "bookings.view", "vessels.view", "reports.view"), async (req, res, next) => {
    try {
      const resRow = await db.query(
        `SELECT r.*, p.full_name AS issued_by_name
         FROM receipts r
         LEFT JOIN profiles p ON p.id = r.issued_by
         WHERE r.id = $1 LIMIT 1`,
        [req.params.id]
      );
      if (!resRow.rows[0]) {
        res.status(404).json({ error: "Receipt not found" });
        return;
      }
      res.json({ data: resRow.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  router.post("/receipts/:id/reprint", requirePermission("payments.manage", "bookings.view", "vessels.view"), async (req, res, next) => {
    try {
      const upd = await db.query(
        `UPDATE receipts SET reprint_count = reprint_count + 1 WHERE id = $1 RETURNING *`,
        [req.params.id]
      );
      if (!upd.rows[0]) {
        res.status(404).json({ error: "Receipt not found" });
        return;
      }
      await writeAuditLog(db, req, {
        action: "receipt_reprinted",
        module: "receipts",
        entityType: "receipt",
        entityId: String(req.params.id),
        details: { receiptNumber: upd.rows[0].receipt_number, reprintCount: upd.rows[0].reprint_count }
      });
      res.json({ data: upd.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  // ---------------- TEMPLE INCOME ----------------
  router.get("/income", requirePermission("income.manage", "reports.view"), async (req, res, next) => {
    try {
      const category = String(req.query.category ?? "").trim();
      const startDate = String(req.query.startDate ?? "").trim();
      const endDate = String(req.query.endDate ?? "").trim();
      const search = String(req.query.search ?? "").trim();

      const conditions: string[] = [];
      const params: unknown[] = [];

      if (category) {
        params.push(category);
        conditions.push(`i.category = $${params.length}`);
      }
      if (startDate) {
        params.push(startDate.slice(0, 10));
        conditions.push(`i.income_date >= $${params.length}`);
      }
      if (endDate) {
        params.push(endDate.slice(0, 10));
        conditions.push(`i.income_date <= $${params.length}`);
      }
      if (search) {
        params.push(`%${search}%`);
        conditions.push(`(LOWER(i.description) LIKE LOWER($${params.length}) OR LOWER(i.income_code) LIKE LOWER($${params.length}))`);
      }

      const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
      const today = getTodayIST();
      const monthStart = `${today.slice(0, 7)}-01`;
      const yearStart = `${today.slice(0, 4)}-01-01`;

      const [rowsRes, totalsRes] = await Promise.all([
        db.query(
          `SELECT i.*, fa.name_en AS account_name, p.full_name AS created_by_name
           FROM income i
           JOIN financial_accounts fa ON fa.id = i.account_id
           LEFT JOIN profiles p ON p.id = i.created_by
           ${where}
           ORDER BY i.income_date DESC, i.created_at DESC
           LIMIT 300`,
          params
        ),
        db.query<{ daily: string; monthly: string; yearly: string }>(
          `SELECT
            COALESCE(SUM(amount_paise) FILTER (WHERE status = 'posted' AND income_date = $1), 0)::text AS daily,
            COALESCE(SUM(amount_paise) FILTER (WHERE status = 'posted' AND income_date >= $2 AND income_date <= $1), 0)::text AS monthly,
            COALESCE(SUM(amount_paise) FILTER (WHERE status = 'posted' AND income_date >= $3 AND income_date <= $1), 0)::text AS yearly
           FROM income`,
          [today, monthStart, yearStart]
        )
      ]);

      res.json({
        data: rowsRes.rows,
        summary: {
          dailyPaise: Number(totalsRes.rows[0]?.daily ?? 0),
          monthlyPaise: Number(totalsRes.rows[0]?.monthly ?? 0),
          yearlyPaise: Number(totalsRes.rows[0]?.yearly ?? 0)
        }
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/income", requirePermission("income.manage"), async (req, res, next) => {
    try {
      const parsed = incomeSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid income payload", details: parsed.error.flatten() });
        return;
      }
      const d = parsed.data;
      const incomeDate = d.incomeDate.slice(0, 10);

      const out = await db.transaction(async (tx) => {
        const accountId = await resolveDefaultAccountId(tx, d.paymentMode, d.accountId);
        const incomeId = await postIncomeEntry(tx, {
          incomeDate,
          category: d.category,
          description: d.description.trim(),
          amountPaise: d.amountPaise,
          paymentMode: d.paymentMode,
          transactionRef: d.transactionRef,
          accountId,
          sourceType: "manual",
          status: d.status,
          notes: d.notes,
          createdBy: req.adminUser!.id
        });

        let receipt = null;
        if (d.status === "posted") {
          await postFinancialLedgerEntry(tx, {
            txnDate: incomeDate,
            accountId,
            direction: "credit",
            amountPaise: d.amountPaise,
            category: d.category,
            description: d.description.trim(),
            referenceType: "income",
            referenceId: incomeId,
            paymentMode: d.paymentMode,
            transactionRef: d.transactionRef,
            createdBy: req.adminUser!.id
          });

          receipt = await createReceiptRecord(tx, {
            receiptType: "general_income",
            referenceType: "income",
            referenceId: incomeId,
            customerName: d.description.trim(),
            receiptDate: incomeDate,
            totalAmountPaise: d.amountPaise,
            paidAmountPaise: d.amountPaise,
            balanceAmountPaise: 0,
            paymentMode: d.paymentMode,
            language: d.language ?? "en",
            issuedBy: req.adminUser!.id,
            payload: { category: d.category, description: d.description }
          });
        }

        const row = await tx.query(`SELECT * FROM income WHERE id = $1`, [incomeId]);
        await writeAuditLog(tx, req, {
          action: "income_created",
          module: "income",
          entityType: "income",
          entityId: incomeId,
          details: { category: d.category, amountPaise: d.amountPaise, status: d.status }
        });
        return { income: row.rows[0], receipt };
      });

      res.status(201).json({ data: out.income, receipt: out.receipt });
    } catch (err) {
      next(err);
    }
  });

  // Only draft income entries can be edited; posted entries must be reversed!
  router.patch("/income/:id", requirePermission("income.manage"), async (req, res, next) => {
    try {
      const parsed = incomeSchema.partial().safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid income update" });
        return;
      }
      const d = parsed.data;
      const id = String(req.params.id);

      const out = await db.transaction(async (tx) => {
        const curRes = await tx.query<Record<string, unknown>>(
          `SELECT * FROM income WHERE id = $1 FOR UPDATE`,
          [id]
        );
        const cur = curRes.rows[0];
        if (!cur) throw Object.assign(new Error("Income entry not found"), { status: 404 });
        if (cur.status !== "draft") {
          throw Object.assign(
            new Error("Posted financial income records cannot be edited directly. Create a reversal entry instead."),
            { status: 400 }
          );
        }

        const nextStatus = d.status ?? "draft";
        const nextAmount = d.amountPaise ?? Number(cur.amount_paise);
        const nextCategory = d.category ?? String(cur.category);
        const nextDesc = d.description?.trim() ?? String(cur.description);
        const nextDate = (d.incomeDate ?? String(cur.income_date)).slice(0, 10);
        const nextMode = d.paymentMode ?? String(cur.payment_mode);
        const accountId = d.accountId
          ? await resolveDefaultAccountId(tx, nextMode, d.accountId)
          : String(cur.account_id);

        const upd = await tx.query(
          `UPDATE income
           SET income_date = $1, category = $2, description = $3, amount_paise = $4,
               payment_mode = $5, account_id = $6, status = $7, notes = $8
           WHERE id = $9 RETURNING *`,
          [nextDate, nextCategory, nextDesc, nextAmount, nextMode, accountId, nextStatus, d.notes ?? cur.notes, id]
        );

        if (nextStatus === "posted") {
          await postFinancialLedgerEntry(tx, {
            txnDate: nextDate,
            accountId,
            direction: "credit",
            amountPaise: nextAmount,
            category: nextCategory,
            description: nextDesc,
            referenceType: "income",
            referenceId: id,
            paymentMode: nextMode,
            createdBy: req.adminUser!.id
          });
        }

        await writeAuditLog(tx, req, {
          action: "income_draft_updated",
          module: "income",
          entityType: "income",
          entityId: id,
          details: { status: nextStatus, amountPaise: nextAmount }
        });
        return upd.rows[0];
      });

      res.json({ data: out });
    } catch (err) {
      next(err);
    }
  });

  router.post("/income/:id/reverse", requirePermission("income.manage"), async (req, res, next) => {
    try {
      const reason = String(req.body?.reason || "Financial correction reversal");
      const id = String(req.params.id);

      const out = await db.transaction(async (tx) => {
        const curRes = await tx.query<{
          id: string;
          income_code: string;
          income_date: string;
          category: string;
          description: string;
          amount_paise: string;
          payment_mode: string;
          account_id: string;
          status: string;
        }>(`SELECT * FROM income WHERE id = $1 FOR UPDATE`, [id]);

        const cur = curRes.rows[0];
        if (!cur) throw Object.assign(new Error("Income entry not found"), { status: 404 });
        if (cur.status !== "posted") {
          throw Object.assign(new Error("Only posted income records can be reversed"), { status: 400 });
        }

        await tx.query(`UPDATE income SET status = 'reversed' WHERE id = $1`, [id]);
        await postFinancialLedgerEntry(tx, {
          txnDate: getTodayIST(),
          accountId: cur.account_id,
          direction: "debit",
          amountPaise: Number(cur.amount_paise),
          category: `${cur.category} (Reversal)`,
          description: `Reversal of ${cur.income_code}: ${reason}`,
          referenceType: "income_reversal",
          referenceId: cur.id,
          paymentMode: cur.payment_mode,
          isReversal: true,
          createdBy: req.adminUser!.id
        });

        await writeAuditLog(tx, req, {
          action: "income_reversed",
          module: "income",
          entityType: "income",
          entityId: id,
          details: { incomeCode: cur.income_code, amountPaise: Number(cur.amount_paise), reason }
        });

        return { ok: true };
      });
      res.json(out);
    } catch (err) {
      next(err);
    }
  });

  // ---------------- EXPENSES ----------------
  router.get("/expenses", requirePermission("expenses.manage", "reports.view"), async (req, res, next) => {
    try {
      const category = String(req.query.category ?? "").trim();
      const startDate = String(req.query.startDate ?? "").trim();
      const endDate = String(req.query.endDate ?? "").trim();
      const search = String(req.query.search ?? "").trim();

      const conditions: string[] = [];
      const params: unknown[] = [];

      if (category) {
        params.push(category);
        conditions.push(`e.category = $${params.length}`);
      }
      if (startDate) {
        params.push(startDate.slice(0, 10));
        conditions.push(`e.expense_date >= $${params.length}`);
      }
      if (endDate) {
        params.push(endDate.slice(0, 10));
        conditions.push(`e.expense_date <= $${params.length}`);
      }
      if (search) {
        params.push(`%${search}%`);
        conditions.push(`(LOWER(e.description) LIKE LOWER($${params.length}) OR LOWER(e.expense_code) LIKE LOWER($${params.length}))`);
      }

      const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
      const result = await db.query(
        `SELECT e.*, fa.name_en AS account_name, p.full_name AS created_by_name
         FROM expenses e
         JOIN financial_accounts fa ON fa.id = e.account_id
         LEFT JOIN profiles p ON p.id = e.created_by
         ${where}
         ORDER BY e.expense_date DESC, e.created_at DESC
         LIMIT 300`,
        params
      );
      res.json({ data: result.rows });
    } catch (err) {
      next(err);
    }
  });

  router.post("/expenses", requirePermission("expenses.manage"), async (req, res, next) => {
    try {
      const parsed = expenseSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid expense payload", details: parsed.error.flatten() });
        return;
      }
      const d = parsed.data;
      const expenseDate = d.expenseDate.slice(0, 10);

      const created = await db.transaction(async (tx) => {
        const accountId = await resolveDefaultAccountId(tx, d.paymentMode, d.accountId);
        const expenseCode = generateCode("EXP");
        const ins = await tx.query<Record<string, unknown>>(
          `INSERT INTO expenses (
            expense_code, expense_date, category, description, amount_paise,
            payment_mode, account_id, bill_attachment_path, bill_attachment_name, notes, created_by
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
          RETURNING *`,
          [
            expenseCode,
            expenseDate,
            d.category,
            d.description.trim(),
            d.amountPaise,
            d.paymentMode,
            accountId,
            d.billAttachmentPath || null,
            d.billAttachmentName || null,
            d.notes?.trim() || null,
            req.adminUser!.id
          ]
        );
        const exp = ins.rows[0];

        await postFinancialLedgerEntry(tx, {
          txnDate: expenseDate,
          accountId,
          direction: "debit",
          amountPaise: d.amountPaise,
          category: d.category,
          description: `${expenseCode}: ${d.description.trim()}`,
          referenceType: "expense",
          referenceId: String(exp.id),
          paymentMode: d.paymentMode,
          createdBy: req.adminUser!.id
        });

        await writeAuditLog(tx, req, {
          action: "expense_created",
          module: "expenses",
          entityType: "expense",
          entityId: String(exp.id),
          details: { expenseCode, category: d.category, amountPaise: d.amountPaise }
        });

        return exp;
      });

      res.status(201).json({ data: created });
    } catch (err) {
      next(err);
    }
  });

  router.post("/expenses/:id/reverse", requirePermission("expenses.manage"), async (req, res, next) => {
    try {
      const reason = String(req.body?.reason || "Expense reversal correction");
      const id = String(req.params.id);

      await db.transaction(async (tx) => {
        const curRes = await tx.query<{
          id: string;
          expense_code: string;
          category: string;
          amount_paise: string;
          payment_mode: string;
          account_id: string;
          status: string;
        }>(`SELECT * FROM expenses WHERE id = $1 FOR UPDATE`, [id]);

        const cur = curRes.rows[0];
        if (!cur) throw Object.assign(new Error("Expense not found"), { status: 404 });
        if (cur.status !== "posted") {
          throw Object.assign(new Error("Expense already reversed"), { status: 400 });
        }

        await tx.query(`UPDATE expenses SET status = 'reversed' WHERE id = $1`, [id]);
        await postFinancialLedgerEntry(tx, {
          txnDate: getTodayIST(),
          accountId: cur.account_id,
          direction: "credit",
          amountPaise: Number(cur.amount_paise),
          category: `${cur.category} (Reversal)`,
          description: `Reversal of ${cur.expense_code}: ${reason}`,
          referenceType: "expense_reversal",
          referenceId: cur.id,
          paymentMode: cur.payment_mode,
          isReversal: true,
          createdBy: req.adminUser!.id
        });

        await writeAuditLog(tx, req, {
          action: "expense_reversed",
          module: "expenses",
          entityType: "expense",
          entityId: id,
          details: { expenseCode: cur.expense_code, reason }
        });
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post("/expenses/upload-bill", requirePermission("expenses.manage"), async (req, res, next) => {
    try {
      const { fileName, base64Data, contentType } = req.body as {
        fileName?: string;
        base64Data?: string;
        contentType?: string;
      };
      if (!fileName || !base64Data) {
        res.status(400).json({ error: "fileName and base64Data are required" });
        return;
      }
      const cleanName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
      const objectPath = `bills/${getTodayIST()}/${Date.now()}-${cleanName}`;
      const supabaseAdmin = getSupabaseAdmin();

      if (supabaseAdmin) {
        const buffer = Buffer.from(base64Data.replace(/^data:[^;]+;base64,/, ""), "base64");
        const { error } = await supabaseAdmin.storage
          .from("temple-bills")
          .upload(objectPath, buffer, {
            contentType: contentType || "application/octet-stream",
            upsert: false
          });
        if (error) {
          res.status(500).json({ error: `Storage upload failed: ${error.message}` });
          return;
        }
        res.json({ path: objectPath, fileName: cleanName });
        return;
      }

      // If Supabase Storage isn't configured in local test env, return a reference token without local disk writes
      res.json({ path: `inline://${objectPath}`, fileName: cleanName });
    } catch (err) {
      next(err);
    }
  });

  // ---------------- DONATIONS ----------------
  router.get("/donations", requirePermission("donations.manage", "reports.view"), async (req, res, next) => {
    try {
      const search = String(req.query.search ?? "").trim();
      const params: unknown[] = [];
      let where = "";
      if (search) {
        params.push(`%${search}%`);
        where = `WHERE LOWER(d.donor_name) LIKE LOWER($1) OR LOWER(d.donation_code) LIKE LOWER($1) OR LOWER(COALESCE(d.purpose, '')) LIKE LOWER($1)`;
      }
      const result = await db.query(
        `SELECT d.*, fa.name_en AS account_name, p.full_name AS received_by_name
         FROM donations d
         JOIN financial_accounts fa ON fa.id = d.account_id
         LEFT JOIN profiles p ON p.id = d.received_by
         ${where}
         ORDER BY d.donation_date DESC, d.created_at DESC
         LIMIT 200`,
        params
      );
      res.json({ data: result.rows });
    } catch (err) {
      next(err);
    }
  });

  router.post("/donations", requirePermission("donations.manage"), async (req, res, next) => {
    try {
      const parsed = donationSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid donation payload", details: parsed.error.flatten() });
        return;
      }
      const d = parsed.data;
      const donationDate = d.donationDate.slice(0, 10);

      const out = await db.transaction(async (tx) => {
        if (d.idempotencyKey) {
          const dup = await tx.query(`SELECT id FROM donations WHERE idempotency_key = $1 LIMIT 1`, [
            d.idempotencyKey
          ]);
          if (dup.rows[0]) {
            throw Object.assign(new Error("Duplicate donation submission detected"), { status: 409 });
          }
        }

        let customerId = d.customerId || null;
        if (!customerId && d.contactNumber?.trim()) {
          const cust = await findOrCreateCustomer(tx, {
            name: d.donorName,
            mobile: d.contactNumber,
            address: d.address
          });
          customerId = cust.id;
        }

        const accountId = await resolveDefaultAccountId(tx, d.paymentMode, d.accountId);
        const donationCode = generateCode("DON");

        const ins = await tx.query<Record<string, unknown>>(
          `INSERT INTO donations (
            donation_code, customer_id, donor_name, contact_number, address,
            donation_date, category, purpose, amount_paise, payment_mode,
            transaction_ref, idempotency_key, account_id, notes, received_by
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
          RETURNING *`,
          [
            donationCode,
            customerId,
            d.donorName.trim(),
            d.contactNumber?.trim() || null,
            d.address?.trim() || null,
            donationDate,
            d.category,
            d.purpose?.trim() || null,
            d.amountPaise,
            d.paymentMode,
            d.transactionRef?.trim() || null,
            d.idempotencyKey?.trim() || null,
            accountId,
            d.notes?.trim() || null,
            req.adminUser!.id
          ]
        );
        const donation = ins.rows[0];

        await postIncomeEntry(tx, {
          incomeDate: donationDate,
          category: "Donations",
          description: `Donation ${donationCode} from ${d.donorName.trim()}${d.purpose ? ` (${d.purpose})` : ""}`,
          amountPaise: d.amountPaise,
          paymentMode: d.paymentMode,
          transactionRef: d.transactionRef,
          accountId,
          sourceType: "donation",
          sourceId: String(donation.id),
          createdBy: req.adminUser!.id
        });

        await postFinancialLedgerEntry(tx, {
          txnDate: donationDate,
          accountId,
          direction: "credit",
          amountPaise: d.amountPaise,
          category: "Donations",
          description: `Donation ${donationCode} - ${d.donorName.trim()}`,
          referenceType: "donation",
          referenceId: String(donation.id),
          paymentMode: d.paymentMode,
          transactionRef: d.transactionRef,
          createdBy: req.adminUser!.id
        });

        const receipt = await createReceiptRecord(tx, {
          receiptType: "donation",
          referenceType: "donation",
          referenceId: String(donation.id),
          customerId,
          customerName: d.donorName.trim(),
          receiptDate: donationDate,
          totalAmountPaise: d.amountPaise,
          paidAmountPaise: d.amountPaise,
          balanceAmountPaise: 0,
          paymentMode: d.paymentMode,
          language: d.language ?? "en",
          issuedBy: req.adminUser!.id,
          payload: {
            donationCode,
            category: d.category,
            purpose: d.purpose || ""
          }
        });

        await writeAuditLog(tx, req, {
          action: "donation_recorded",
          module: "donations",
          entityType: "donation",
          entityId: String(donation.id),
          details: { donationCode, donorName: d.donorName, amountPaise: d.amountPaise }
        });

        return { donation, receipt };
      });

      res.status(201).json({ data: out.donation, receipt: out.receipt });
    } catch (err: unknown) {
      const pgErr = err as { code?: string };
      if (pgErr?.code === "23505") {
        res.status(409).json({ error: "Duplicate donation idempotency key" });
        return;
      }
      next(err);
    }
  });

  // ---------------- ACCOUNTS & LEDGER ----------------
  router.get("/accounts", requirePermission("accounts.manage", "payments.manage", "reports.view"), async (_req, res, next) => {
    try {
      const result = await db.query(
        `SELECT fa.*,
                COALESCE(SUM(ft.amount_paise) FILTER (WHERE ft.direction = 'credit'), 0)::bigint AS total_credits_paise,
                COALESCE(SUM(ft.amount_paise) FILTER (WHERE ft.direction = 'debit'), 0)::bigint AS total_debits_paise,
                (
                  fa.opening_balance_paise +
                  COALESCE(SUM(ft.amount_paise) FILTER (WHERE ft.direction = 'credit'), 0) -
                  COALESCE(SUM(ft.amount_paise) FILTER (WHERE ft.direction = 'debit'), 0)
                )::bigint AS closing_balance_paise
         FROM financial_accounts fa
         LEFT JOIN financial_transactions ft ON ft.account_id = fa.id
         GROUP BY fa.id
         ORDER BY fa.created_at ASC`
      );
      res.json({ data: result.rows });
    } catch (err) {
      next(err);
    }
  });

  router.post("/accounts", requirePermission("accounts.manage"), async (req, res, next) => {
    try {
      const parsed = createAccountSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid account payload" });
        return;
      }
      const d = parsed.data;
      const code = generateShortCode("ACC");
      const ins = await db.query(
        `INSERT INTO financial_accounts (account_code, name_en, name_ta, account_type, opening_balance_paise)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [code, d.nameEn.trim(), d.nameTa.trim(), d.accountType, d.openingBalancePaise]
      );
      await writeAuditLog(db, req, {
        action: "account_created",
        module: "accounts",
        entityType: "financial_account",
        entityId: String(ins.rows[0].id),
        details: { code, nameEn: d.nameEn, openingBalancePaise: d.openingBalancePaise }
      });
      res.status(201).json({ data: ins.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  router.post("/accounts/transfer", requirePermission("accounts.manage"), async (req, res, next) => {
    try {
      const parsed = transferSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid transfer payload" });
        return;
      }
      const d = parsed.data;
      if (d.fromAccountId === d.toAccountId) {
        res.status(400).json({ error: "Source and destination accounts must differ" });
        return;
      }
      const transferDate = d.transferDate.slice(0, 10);

      await db.transaction(async (tx) => {
        const accRes = await tx.query<{ id: string; name_en: string }>(
          `SELECT id, name_en FROM financial_accounts WHERE id = ANY($1::uuid[]) AND is_active = TRUE`,
          [[d.fromAccountId, d.toAccountId]]
        );
        if (accRes.rows.length !== 2) {
          throw Object.assign(new Error("Invalid or inactive account selected"), { status: 400 });
        }
        const fromName = accRes.rows.find((a) => a.id === d.fromAccountId)?.name_en;
        const toName = accRes.rows.find((a) => a.id === d.toAccountId)?.name_en;

        await postFinancialLedgerEntry(tx, {
          txnDate: transferDate,
          accountId: d.fromAccountId,
          direction: "debit",
          amountPaise: d.amountPaise,
          category: "Account Transfer",
          description: `Transfer to ${toName}${d.notes ? ` - ${d.notes}` : ""}`,
          referenceType: "account_transfer",
          referenceId: d.toAccountId,
          paymentMode: "transfer",
          createdBy: req.adminUser!.id
        });

        await postFinancialLedgerEntry(tx, {
          txnDate: transferDate,
          accountId: d.toAccountId,
          direction: "credit",
          amountPaise: d.amountPaise,
          category: "Account Transfer",
          description: `Transfer from ${fromName}${d.notes ? ` - ${d.notes}` : ""}`,
          referenceType: "account_transfer",
          referenceId: d.fromAccountId,
          paymentMode: "transfer",
          createdBy: req.adminUser!.id
        });

        await writeAuditLog(tx, req, {
          action: "account_transfer",
          module: "accounts",
          details: {
            fromAccountId: d.fromAccountId,
            toAccountId: d.toAccountId,
            amountPaise: d.amountPaise
          }
        });
      });

      res.status(201).json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.get("/accounts/:id/ledger", requirePermission("accounts.manage", "reports.view"), async (req, res, next) => {
    try {
      const result = await db.query(
        `SELECT ft.*, p.full_name AS created_by_name
         FROM financial_transactions ft
         LEFT JOIN profiles p ON p.id = ft.created_by
         WHERE ft.account_id = $1
         ORDER BY ft.txn_date DESC, ft.created_at DESC
         LIMIT 300`,
        [req.params.id]
      );
      res.json({ data: result.rows });
    } catch (err) {
      next(err);
    }
  });

  router.get("/accounts/reconciliation", requirePermission("accounts.manage", "reports.view"), async (_req, res, next) => {
    try {
      const result = await db.query(
        `SELECT fa.id, fa.account_code, fa.name_en, fa.name_ta, fa.account_type,
                fa.opening_balance_paise::bigint,
                COALESCE(SUM(ft.amount_paise) FILTER (WHERE ft.direction = 'credit'), 0)::bigint AS ledger_credits_paise,
                COALESCE(SUM(ft.amount_paise) FILTER (WHERE ft.direction = 'debit'), 0)::bigint AS ledger_debits_paise,
                (
                  fa.opening_balance_paise +
                  COALESCE(SUM(ft.amount_paise) FILTER (WHERE ft.direction = 'credit'), 0) -
                  COALESCE(SUM(ft.amount_paise) FILTER (WHERE ft.direction = 'debit'), 0)
                )::bigint AS computed_closing_paise,
                COUNT(ft.id)::int AS transaction_count
         FROM financial_accounts fa
         LEFT JOIN financial_transactions ft ON ft.account_id = fa.id
         GROUP BY fa.id
         ORDER BY fa.created_at ASC`
      );
      res.json({ data: result.rows });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
