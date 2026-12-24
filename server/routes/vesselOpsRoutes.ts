import { Router } from "express";
import { z } from "zod";
import type { DbExecutor } from "../db.js";
import { requirePermission } from "../auth.js";
import {
  calculateRentalDays,
  calculateVesselItemRental,
  computePaymentStatus,
  getTodayIST
} from "../../shared/calculations.js";
import type { RentalDayMode } from "../../shared/types.js";
import { generateCode, writeAuditLog } from "../utils/codes.js";
import {
  createReceiptRecord,
  findOrCreateCustomer,
  postFinancialLedgerEntry,
  postIncomeEntry,
  resolveDefaultAccountId
} from "../services/ledgerService.js";

const createIssueSchema = z.object({
  customerId: z.string().uuid().nullable().optional(),
  customerName: z.string().min(2),
  contactNumber: z.string().min(6),
  location: z.string().optional(),
  bookingId: z.string().uuid().nullable().optional(),
  issueDate: z.string().min(10),
  expectedReturnDate: z.string().min(10),
  advancePaymentPaise: z.number().int().min(0).optional(),
  paymentMode: z.string().default("cash"),
  accountId: z.string().uuid().nullable().optional(),
  transactionRef: z.string().optional(),
  idempotencyKey: z.string().optional(),
  notes: z.string().optional(),
  language: z.enum(["en", "ta"]).optional(),
  items: z
    .array(
      z.object({
        vesselId: z.string().uuid(),
        issuedQty: z.number().int().positive()
      })
    )
    .min(1)
});

const returnVesselsSchema = z.object({
  returnDate: z.string().min(10),
  notes: z.string().optional(),
  language: z.enum(["en", "ta"]).optional(),
  items: z
    .array(
      z.object({
        issueItemId: z.string().uuid(),
        returnedUsableQty: z.number().int().min(0),
        damagedQty: z.number().int().min(0).default(0),
        missingQty: z.number().int().min(0).default(0),
        notes: z.string().optional()
      })
    )
    .min(1)
});

const vesselPaymentSchema = z.object({
  amountPaise: z.number().int().positive(),
  paymentDate: z.string().optional(),
  paymentMode: z.string().min(1),
  accountId: z.string().uuid().nullable().optional(),
  transactionRef: z.string().optional(),
  idempotencyKey: z.string().optional(),
  isAdvance: z.boolean().optional(),
  notes: z.string().optional(),
  language: z.enum(["en", "ta"]).optional()
});

export function createVesselOpsRoutes(db: DbExecutor) {
  const router = Router();

  router.get("/", requirePermission("vessels.view", "vessel_issue.manage", "vessel_receive.manage"), async (req, res, next) => {
    try {
      const search = String(req.query.search ?? "").trim();
      const status = String(req.query.status ?? "").trim();
      const paymentStatus = String(req.query.paymentStatus ?? "").trim();

      const conditions: string[] = [];
      const params: unknown[] = [];

      if (search) {
        params.push(`%${search}%`);
        conditions.push(
          `(LOWER(vi.customer_name) LIKE LOWER($${params.length}) OR vi.contact_number LIKE $${params.length} OR LOWER(vi.issue_code) LIKE LOWER($${params.length}))`
        );
      }
      if (status) {
        params.push(status);
        conditions.push(`vi.issue_status = $${params.length}`);
      }
      if (paymentStatus) {
        params.push(paymentStatus);
        conditions.push(`vi.payment_status = $${params.length}`);
      }

      const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
      const result = await db.query(
        `SELECT vi.*, b.booking_code, p.full_name AS issued_by_name
         FROM vessel_issues vi
         LEFT JOIN bookings b ON b.id = vi.booking_id
         LEFT JOIN profiles p ON p.id = vi.issued_by
         ${where}
         ORDER BY vi.issue_date DESC, vi.created_at DESC`,
        params
      );
      res.json({ data: result.rows });
    } catch (err) {
      next(err);
    }
  });

  router.get("/:id", requirePermission("vessels.view", "vessel_issue.manage", "vessel_receive.manage"), async (req, res, next) => {
    try {
      const [issueRes, itemsRes, returnsRes, paymentsRes, receiptsRes] = await Promise.all([
        db.query(
          `SELECT vi.*, b.booking_code, p.full_name AS issued_by_name
           FROM vessel_issues vi
           LEFT JOIN bookings b ON b.id = vi.booking_id
           LEFT JOIN profiles p ON p.id = vi.issued_by
           WHERE vi.id = $1 LIMIT 1`,
          [req.params.id]
        ),
        db.query(
          `SELECT vii.*, v.vessel_code, v.available_stock,
                  (vii.issued_qty - vii.returned_usable_qty - vii.damaged_qty - vii.missing_qty) AS remaining_qty
           FROM vessel_issue_items vii
           JOIN vessels v ON v.id = vii.vessel_id
           WHERE vii.issue_id = $1
           ORDER BY vii.created_at ASC`,
          [req.params.id]
        ),
        db.query(
          `SELECT vr.*, p.full_name AS received_by_name
           FROM vessel_returns vr
           LEFT JOIN profiles p ON p.id = vr.received_by
           WHERE vr.issue_id = $1
           ORDER BY vr.created_at DESC`,
          [req.params.id]
        ),
        db.query(
          `SELECT vp.*, fa.name_en AS account_name, p.full_name AS received_by_name
           FROM vessel_payments vp
           JOIN financial_accounts fa ON fa.id = vp.account_id
           LEFT JOIN profiles p ON p.id = vp.received_by
           WHERE vp.issue_id = $1
           ORDER BY vp.created_at DESC`,
          [req.params.id]
        ),
        db.query(
          `SELECT * FROM receipts
           WHERE (reference_type = 'vessel_issue' AND reference_id = $1)
              OR (reference_type = 'vessel_return' AND reference_id IN (SELECT id FROM vessel_returns WHERE issue_id = $1))
              OR (reference_type = 'vessel_payment' AND reference_id IN (SELECT id FROM vessel_payments WHERE issue_id = $1))
           ORDER BY created_at DESC`,
          [req.params.id]
        )
      ]);

      if (!issueRes.rows[0]) {
        res.status(404).json({ error: "Vessel issue record not found" });
        return;
      }

      res.json({
        data: issueRes.rows[0],
        items: itemsRes.rows,
        returns: returnsRes.rows,
        payments: paymentsRes.rows,
        receipts: receiptsRes.rows
      });
    } catch (err) {
      next(err);
    }
  });

  // VESSEL ISSUE - Mandatory per-day rental formula: Qty * Daily Rate * Rental Days
  router.post("/", requirePermission("vessel_issue.manage"), async (req, res, next) => {
    try {
      const parsed = createIssueSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid vessel issue payload", details: parsed.error.flatten() });
        return;
      }
      const d = parsed.data;
      const issueDate = d.issueDate.slice(0, 10);
      const expectedReturnDate = d.expectedReturnDate.slice(0, 10);

      const out = await db.transaction(async (tx) => {
        // Read configurable rental day counting convention
        const settingRes = await tx.query<{ value_json: { mode?: RentalDayMode } }>(
          `SELECT value_json FROM app_settings WHERE key = 'rental_day_rule' LIMIT 1`
        );
        const mode: RentalDayMode = settingRes.rows[0]?.value_json?.mode ?? "inclusive";
        const rentalDays = calculateRentalDays(issueDate, expectedReturnDate, mode);

        // Consolidate duplicate vesselIds in request
        const qtyMap = new Map<string, number>();
        for (const item of d.items) {
          qtyMap.set(item.vesselId, (qtyMap.get(item.vesselId) ?? 0) + item.issuedQty);
        }

        const preparedItems: Array<{
          vesselId: string;
          nameTa: string;
          nameEn: string | null;
          issuedQty: number;
          dailyRatePaise: number;
          itemTotalPaise: number;
          availableAfter: number;
        }> = [];

        let totalRentalPaise = 0;

        for (const [vesselId, issuedQty] of qtyMap.entries()) {
          const vRes = await tx.query<{
            id: string;
            name_ta: string;
            name_en: string | null;
            available_stock: number;
            daily_rate_paise: string | null;
            rate_configured: boolean;
            is_active: boolean;
          }>(`SELECT * FROM vessels WHERE id = $1 FOR UPDATE`, [vesselId]);

          const v = vRes.rows[0];
          if (!v || !v.is_active) {
            throw Object.assign(new Error("Selected vessel is inactive or missing"), { status: 400 });
          }
          if (!v.rate_configured || v.daily_rate_paise === null) {
            throw Object.assign(
              new Error(`Daily rental rate for "${v.name_ta}" is not yet configured. Configure it in Vessel Management first.`),
              { status: 400 }
            );
          }
          if (issuedQty > v.available_stock) {
            throw Object.assign(
              new Error(`Insufficient stock for "${v.name_ta}": requested ${issuedQty}, available ${v.available_stock}`),
              { status: 400 }
            );
          }

          const dailyRatePaise = Number(v.daily_rate_paise);
          const itemTotalPaise = calculateVesselItemRental(issuedQty, dailyRatePaise, rentalDays);
          totalRentalPaise += itemTotalPaise;

          const availableAfter = v.available_stock - issuedQty;
          await tx.query(`UPDATE vessels SET available_stock = $1 WHERE id = $2`, [
            availableAfter,
            vesselId
          ]);

          preparedItems.push({
            vesselId,
            nameTa: v.name_ta,
            nameEn: v.name_en,
            issuedQty,
            dailyRatePaise,
            itemTotalPaise,
            availableAfter
          });
        }

        const advancePaise = d.advancePaymentPaise ?? 0;
        if (advancePaise > totalRentalPaise) {
          throw Object.assign(new Error("Advance payment cannot exceed total vessel rental"), { status: 400 });
        }

        const balancePaise = totalRentalPaise - advancePaise;
        const paymentStatus = computePaymentStatus(totalRentalPaise, advancePaise, advancePaise);

        const customer = await findOrCreateCustomer(tx, {
          customerId: d.customerId,
          name: d.customerName,
          mobile: d.contactNumber,
          location: d.location
        });

        const issueCode = generateCode("VI");
        const issueIns = await tx.query<Record<string, unknown>>(
          `INSERT INTO vessel_issues (
            issue_code, customer_id, customer_name, contact_number, location, booking_id,
            issue_date, expected_return_date, rental_days, total_rental_paise,
            advance_paid_paise, total_paid_paise, balance_paise, payment_status,
            issue_status, issued_by, notes
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 'issued', $15, $16)
          RETURNING *`,
          [
            issueCode,
            customer.id,
            customer.name,
            customer.mobile,
            d.location?.trim() || customer.location || null,
            d.bookingId || null,
            issueDate,
            expectedReturnDate,
            rentalDays,
            totalRentalPaise,
            advancePaise,
            advancePaise,
            balancePaise,
            paymentStatus,
            req.adminUser!.id,
            d.notes?.trim() || null
          ]
        );
        const issue = issueIns.rows[0];

        for (const item of preparedItems) {
          await tx.query(
            `INSERT INTO vessel_issue_items (
              issue_id, vessel_id, vessel_name_ta_snapshot, vessel_name_en_snapshot,
              issued_qty, daily_rate_paise, rental_days, item_total_paise
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
            [
              issue.id,
              item.vesselId,
              item.nameTa,
              item.nameEn,
              item.issuedQty,
              item.dailyRatePaise,
              rentalDays,
              item.itemTotalPaise
            ]
          );

          await tx.query(
            `INSERT INTO vessel_stock_movements (
              vessel_id, movement_type, quantity_delta, balance_after, reference_type, reference_id, notes, created_by
            ) VALUES ($1, 'issue', $2, $3, 'vessel_issue', $4, $5, $6)`,
            [
              item.vesselId,
              -item.issuedQty,
              item.availableAfter,
              issue.id,
              `Issued to ${customer.name} (${issueCode}) for ${rentalDays} days`,
              req.adminUser!.id
            ]
          );
        }

        if (advancePaise > 0) {
          const accountId = await resolveDefaultAccountId(tx, d.paymentMode, d.accountId);
          const payCode = generateCode("VPAY");
          const payIns = await tx.query<{ id: string }>(
            `INSERT INTO vessel_payments (
              payment_code, issue_id, customer_id, payment_date, amount_paise,
              payment_mode, transaction_ref, idempotency_key, account_id, is_advance, notes, received_by
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, TRUE, $10, $11)
            RETURNING id`,
            [
              payCode,
              issue.id,
              customer.id,
              issueDate,
              advancePaise,
              d.paymentMode,
              d.transactionRef?.trim() || null,
              d.idempotencyKey?.trim() || null,
              accountId,
              "Vessel rental advance payment",
              req.adminUser!.id
            ]
          );

          await postIncomeEntry(tx, {
            incomeDate: issueDate,
            category: "Vessel Rental Income",
            description: `Vessel rental advance ${issueCode} (${customer.name})`,
            amountPaise: advancePaise,
            paymentMode: d.paymentMode,
            transactionRef: d.transactionRef,
            accountId,
            sourceType: "vessel_payment",
            sourceId: payIns.rows[0].id,
            createdBy: req.adminUser!.id
          });

          await postFinancialLedgerEntry(tx, {
            txnDate: issueDate,
            accountId,
            direction: "credit",
            amountPaise: advancePaise,
            category: "Vessel Rental Income",
            description: `Vessel advance ${issueCode} - ${customer.name}`,
            referenceType: "vessel_payment",
            referenceId: payIns.rows[0].id,
            paymentMode: d.paymentMode,
            transactionRef: d.transactionRef,
            createdBy: req.adminUser!.id
          });
        }

        const receipt = await createReceiptRecord(tx, {
          receiptType: "vessel_issue",
          referenceType: "vessel_issue",
          referenceId: String(issue.id),
          customerId: customer.id,
          customerName: customer.name,
          receiptDate: issueDate,
          totalAmountPaise: totalRentalPaise,
          paidAmountPaise: advancePaise,
          balanceAmountPaise: balancePaise,
          paymentMode: d.paymentMode,
          language: d.language ?? "en",
          issuedBy: req.adminUser!.id,
          payload: {
            issueCode,
            issueDate,
            expectedReturnDate,
            rentalDays,
            items: preparedItems.map((i) => ({
              nameTa: i.nameTa,
              nameEn: i.nameEn,
              qty: i.issuedQty,
              dailyRatePaise: i.dailyRatePaise,
              rentalDays,
              itemTotalPaise: i.itemTotalPaise
            }))
          }
        });

        await writeAuditLog(tx, req, {
          action: "vessel_issued",
          module: "vessel_issues",
          entityType: "vessel_issue",
          entityId: String(issue.id),
          details: {
            issueCode,
            rentalDays,
            totalRentalPaise,
            advancePaise,
            itemCount: preparedItems.length
          }
        });

        return { issue, items: preparedItems, receipt };
      });

      res.status(201).json({ data: out.issue, items: out.items, receipt: out.receipt });
    } catch (err: unknown) {
      const pgErr = err as { code?: string };
      if (pgErr?.code === "23505") {
        res.status(409).json({ error: "Duplicate payment reference or idempotency key" });
        return;
      }
      next(err);
    }
  });

  // VESSEL RECEIVE - Return usable, damaged, and missing quantities with strict stock rules
  router.post("/:id/returns", requirePermission("vessel_receive.manage"), async (req, res, next) => {
    try {
      const parsed = returnVesselsSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid vessel return payload", details: parsed.error.flatten() });
        return;
      }
      const d = parsed.data;
      const returnDate = d.returnDate.slice(0, 10);
      const { id } = req.params;

      const out = await db.transaction(async (tx) => {
        const issueRes = await tx.query<{
          id: string;
          issue_code: string;
          customer_id: string;
          customer_name: string;
          total_rental_paise: string;
          total_paid_paise: string;
          balance_paise: string;
        }>(`SELECT * FROM vessel_issues WHERE id = $1 FOR UPDATE`, [id]);

        const issue = issueRes.rows[0];
        if (!issue) {
          throw Object.assign(new Error("Vessel issue record not found"), { status: 404 });
        }

        const returnCode = generateCode("VR");
        const retIns = await tx.query<{ id: string }>(
          `INSERT INTO vessel_returns (return_code, issue_id, customer_id, return_date, received_by, notes)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id`,
          [returnCode, issue.id, issue.customer_id, returnDate, req.adminUser!.id, d.notes?.trim() || null]
        );
        const returnId = retIns.rows[0].id;

        const receiptItems: Array<Record<string, unknown>> = [];

        for (const item of d.items) {
          const totalInThisReturn =
            item.returnedUsableQty + item.damagedQty + item.missingQty;
          if (totalInThisReturn === 0) continue;

          const itemRes = await tx.query<{
            id: string;
            vessel_id: string;
            vessel_name_ta_snapshot: string;
            issued_qty: number;
            returned_usable_qty: number;
            damaged_qty: number;
            missing_qty: number;
          }>(`SELECT * FROM vessel_issue_items WHERE id = $1 AND issue_id = $2 FOR UPDATE`, [
            item.issueItemId,
            issue.id
          ]);

          const ii = itemRes.rows[0];
          if (!ii) {
            throw Object.assign(new Error("Vessel issue item not found"), { status: 404 });
          }

          const outstanding =
            ii.issued_qty - ii.returned_usable_qty - ii.damaged_qty - ii.missing_qty;
          if (totalInThisReturn > outstanding) {
            throw Object.assign(
              new Error(
                `Return quantity (${totalInThisReturn}) exceeds remaining unreturned quantity (${outstanding}) for ${ii.vessel_name_ta_snapshot}`
              ),
              { status: 400 }
            );
          }

          await tx.query(
            `UPDATE vessel_issue_items
             SET returned_usable_qty = returned_usable_qty + $1,
                 damaged_qty = damaged_qty + $2,
                 missing_qty = missing_qty + $3
             WHERE id = $4`,
            [item.returnedUsableQty, item.damagedQty, item.missingQty, ii.id]
          );

          await tx.query(
            `INSERT INTO vessel_return_items (
              return_id, issue_item_id, vessel_id, returned_usable_qty, damaged_qty, missing_qty, notes
            ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [
              returnId,
              ii.id,
              ii.vessel_id,
              item.returnedUsableQty,
              item.damagedQty,
              item.missingQty,
              item.notes?.trim() || null
            ]
          );

          // Lock vessel stock row: ONLY usable returned items return to available_stock
          const vRes = await tx.query<{ available_stock: number }>(
            `SELECT available_stock FROM vessels WHERE id = $1 FOR UPDATE`,
            [ii.vessel_id]
          );
          const nextAvail = vRes.rows[0].available_stock + item.returnedUsableQty;

          await tx.query(
            `UPDATE vessels
             SET available_stock = available_stock + $1,
                 damaged_stock = damaged_stock + $2,
                 missing_stock = missing_stock + $3
             WHERE id = $4`,
            [item.returnedUsableQty, item.damagedQty, item.missingQty, ii.vessel_id]
          );

          if (item.returnedUsableQty > 0) {
            await tx.query(
              `INSERT INTO vessel_stock_movements (
                vessel_id, movement_type, quantity_delta, balance_after, reference_type, reference_id, notes, created_by
              ) VALUES ($1, 'return_usable', $2, $3, 'vessel_return', $4, $5, $6)`,
              [
                ii.vessel_id,
                item.returnedUsableQty,
                nextAvail,
                returnId,
                `Usable return from ${issue.issue_code}`,
                req.adminUser!.id
              ]
            );
          }
          if (item.damagedQty > 0) {
            await tx.query(
              `INSERT INTO vessel_stock_movements (
                vessel_id, movement_type, quantity_delta, balance_after, reference_type, reference_id, notes, created_by
              ) VALUES ($1, 'return_damaged', $2, $3, 'vessel_return', $4, $5, $6)`,
              [
                ii.vessel_id,
                item.damagedQty,
                nextAvail,
                returnId,
                `Damaged return from ${issue.issue_code} (not added to usable stock)`,
                req.adminUser!.id
              ]
            );
          }
          if (item.missingQty > 0) {
            await tx.query(
              `INSERT INTO vessel_stock_movements (
                vessel_id, movement_type, quantity_delta, balance_after, reference_type, reference_id, notes, created_by
              ) VALUES ($1, 'mark_missing', $2, $3, 'vessel_return', $4, $5, $6)`,
              [
                ii.vessel_id,
                item.missingQty,
                nextAvail,
                returnId,
                `Confirmed missing in ${issue.issue_code} (not added to usable stock)`,
                req.adminUser!.id
              ]
            );
          }

          receiptItems.push({
            vesselNameTa: ii.vessel_name_ta_snapshot,
            issuedQty: ii.issued_qty,
            returnedUsableQty: item.returnedUsableQty,
            damagedQty: item.damagedQty,
            missingQty: item.missingQty,
            remainingQty: outstanding - totalInThisReturn
          });
        }

        if (receiptItems.length === 0) {
          throw Object.assign(new Error("At least one returned, damaged, or missing quantity must be > 0"), {
            status: 400
          });
        }

        const remRes = await tx.query<{ remaining: string }>(
          `SELECT COALESCE(SUM(issued_qty - returned_usable_qty - damaged_qty - missing_qty), 0)::text AS remaining
           FROM vessel_issue_items WHERE issue_id = $1`,
          [issue.id]
        );
        const totalRemaining = Number(remRes.rows[0].remaining);
        const nextStatus = totalRemaining === 0 ? "returned" : "partially_returned";

        await tx.query(
          `UPDATE vessel_issues SET issue_status = $1, actual_return_date = $2 WHERE id = $3`,
          [nextStatus, returnDate, issue.id]
        );

        const receipt = await createReceiptRecord(tx, {
          receiptType: "vessel_return",
          referenceType: "vessel_return",
          referenceId: returnId,
          customerId: issue.customer_id,
          customerName: issue.customer_name,
          receiptDate: returnDate,
          totalAmountPaise: Number(issue.total_rental_paise),
          paidAmountPaise: Number(issue.total_paid_paise),
          balanceAmountPaise: Number(issue.balance_paise),
          language: d.language ?? "en",
          issuedBy: req.adminUser!.id,
          payload: {
            returnCode,
            issueCode: issue.issue_code,
            returnDate,
            items: receiptItems,
            remainingPendingItems: totalRemaining
          }
        });

        await writeAuditLog(tx, req, {
          action: "vessel_returned",
          module: "vessel_returns",
          entityType: "vessel_return",
          entityId: returnId,
          details: {
            returnCode,
            issueCode: issue.issue_code,
            totalRemaining,
            issueStatus: nextStatus
          }
        });

        return { returnId, returnCode, issueStatus: nextStatus, totalRemaining, receipt };
      });

      res.status(201).json({ data: out });
    } catch (err) {
      next(err);
    }
  });

  // Collect vessel rental payment
  router.post("/:id/payments", requirePermission("payments.manage"), async (req, res, next) => {
    try {
      const parsed = vesselPaymentSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid vessel payment payload", details: parsed.error.flatten() });
        return;
      }
      const d = parsed.data;
      const paymentDate = (d.paymentDate || getTodayIST()).slice(0, 10);
      const { id } = req.params;

      const out = await db.transaction(async (tx) => {
        if (d.idempotencyKey) {
          const dup = await tx.query(
            `SELECT id FROM vessel_payments WHERE idempotency_key = $1 LIMIT 1`,
            [d.idempotencyKey]
          );
          if (dup.rows[0]) {
            throw Object.assign(new Error("Duplicate payment request detected"), { status: 409 });
          }
        }

        const issueRes = await tx.query<{
          id: string;
          issue_code: string;
          customer_id: string;
          customer_name: string;
          total_rental_paise: string;
          advance_paid_paise: string;
          total_paid_paise: string;
          balance_paise: string;
        }>(`SELECT * FROM vessel_issues WHERE id = $1 FOR UPDATE`, [id]);

        const issue = issueRes.rows[0];
        if (!issue) {
          throw Object.assign(new Error("Vessel issue record not found"), { status: 404 });
        }

        const currentBalance = Number(issue.balance_paise);
        if (d.amountPaise > currentBalance) {
          throw Object.assign(
            new Error(`Payment exceeds remaining rental balance (${currentBalance} paise)`),
            { status: 400 }
          );
        }

        const accountId = await resolveDefaultAccountId(tx, d.paymentMode, d.accountId);
        const payCode = generateCode("VPAY");
        const payIns = await tx.query<Record<string, unknown>>(
          `INSERT INTO vessel_payments (
            payment_code, issue_id, customer_id, payment_date, amount_paise,
            payment_mode, transaction_ref, idempotency_key, account_id, is_advance, notes, received_by
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
          RETURNING *`,
          [
            payCode,
            issue.id,
            issue.customer_id,
            paymentDate,
            d.amountPaise,
            d.paymentMode,
            d.transactionRef?.trim() || null,
            d.idempotencyKey?.trim() || null,
            accountId,
            Boolean(d.isAdvance),
            d.notes?.trim() || null,
            req.adminUser!.id
          ]
        );

        const totalRental = Number(issue.total_rental_paise);
        const nextTotalPaid = Number(issue.total_paid_paise) + d.amountPaise;
        const nextBalance = totalRental - nextTotalPaid;
        const nextPaymentStatus = computePaymentStatus(
          totalRental,
          nextTotalPaid,
          Number(issue.advance_paid_paise)
        );

        const updIssue = await tx.query(
          `UPDATE vessel_issues
           SET total_paid_paise = $1, balance_paise = $2, payment_status = $3
           WHERE id = $4
           RETURNING *`,
          [nextTotalPaid, nextBalance, nextPaymentStatus, issue.id]
        );

        await postIncomeEntry(tx, {
          incomeDate: paymentDate,
          category: "Vessel Rental Income",
          description: `Vessel payment ${payCode} for ${issue.issue_code} (${issue.customer_name})`,
          amountPaise: d.amountPaise,
          paymentMode: d.paymentMode,
          transactionRef: d.transactionRef,
          accountId,
          sourceType: "vessel_payment",
          sourceId: String(payIns.rows[0].id),
          createdBy: req.adminUser!.id
        });

        await postFinancialLedgerEntry(tx, {
          txnDate: paymentDate,
          accountId,
          direction: "credit",
          amountPaise: d.amountPaise,
          category: "Vessel Rental Income",
          description: `Vessel rental payment ${issue.issue_code} - ${issue.customer_name}`,
          referenceType: "vessel_payment",
          referenceId: String(payIns.rows[0].id),
          paymentMode: d.paymentMode,
          transactionRef: d.transactionRef,
          createdBy: req.adminUser!.id
        });

        const receipt = await createReceiptRecord(tx, {
          receiptType: "vessel_rental",
          referenceType: "vessel_payment",
          referenceId: String(payIns.rows[0].id),
          customerId: issue.customer_id,
          customerName: issue.customer_name,
          receiptDate: paymentDate,
          totalAmountPaise: totalRental,
          paidAmountPaise: d.amountPaise,
          balanceAmountPaise: nextBalance,
          paymentMode: d.paymentMode,
          language: d.language ?? "en",
          issuedBy: req.adminUser!.id,
          payload: {
            issueCode: issue.issue_code,
            paymentCode: payCode,
            totalPaidPaise: nextTotalPaid,
            balancePaise: nextBalance
          }
        });

        await writeAuditLog(tx, req, {
          action: "vessel_payment_collected",
          module: "payments",
          entityType: "vessel_payment",
          entityId: String(payIns.rows[0].id),
          details: {
            issueCode: issue.issue_code,
            amountPaise: d.amountPaise,
            balancePaise: nextBalance
          }
        });

        return { payment: payIns.rows[0], issue: updIssue.rows[0], receipt };
      });

      res.status(201).json({ data: out });
    } catch (err: unknown) {
      const pgErr = err as { code?: string };
      if (pgErr?.code === "23505") {
        res.status(409).json({ error: "Duplicate payment transaction reference or idempotency key" });
        return;
      }
      next(err);
    }
  });

  return router;
}
