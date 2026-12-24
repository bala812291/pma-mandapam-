import { Router } from "express";
import { z } from "zod";
import type { DbExecutor } from "../db.js";
import { requirePermission } from "../auth.js";
import {
  calculateBookingFinancials,
  getTodayIST
} from "../../shared/calculations.js";
import { generateCode, writeAuditLog } from "../utils/codes.js";
import {
  createReceiptRecord,
  findOrCreateCustomer,
  postFinancialLedgerEntry,
  postIncomeEntry,
  resolveDefaultAccountId
} from "../services/ledgerService.js";

const createBookingSchema = z.object({
  mandabamId: z.string().uuid().optional(),
  customerId: z.string().uuid().nullable().optional(),
  customerName: z.string().min(2),
  contactNumber: z.string().min(6),
  location: z.string().optional(),
  bookingDate: z.string().optional(),
  functionDate: z.string().min(10),
  functionSlot: z.enum(["full_day", "morning", "evening"]).optional(),
  functionTypeId: z.string().uuid(),
  discountPaise: z.number().int().min(0).optional(),
  manualAdjustmentPaise: z.number().int().optional(),
  paymentOption: z.string().default("cash"),
  advanceAmountPaise: z.number().int().min(0).optional(),
  accountId: z.string().uuid().nullable().optional(),
  transactionRef: z.string().optional(),
  idempotencyKey: z.string().optional(),
  bookingStatus: z.enum(["pending", "confirmed"]).optional(),
  notes: z.string().optional(),
  language: z.enum(["en", "ta"]).optional()
});

const updateBookingSchema = z.object({
  location: z.string().optional(),
  functionDate: z.string().optional(),
  functionSlot: z.enum(["full_day", "morning", "evening"]).optional(),
  discountPaise: z.number().int().min(0).optional(),
  manualAdjustmentPaise: z.number().int().optional(),
  bookingStatus: z.enum(["pending", "confirmed", "completed", "cancelled"]).optional(),
  notes: z.string().optional()
});

const bookingPaymentSchema = z.object({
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

export function createBookingRoutes(db: DbExecutor) {
  const router = Router();

  router.get("/", requirePermission("bookings.view"), async (req, res, next) => {
    try {
      const search = String(req.query.search ?? "").trim();
      const status = String(req.query.status ?? "").trim();
      const paymentStatus = String(req.query.paymentStatus ?? "").trim();
      const functionTypeId = String(req.query.functionTypeId ?? "").trim();
      const functionDate = String(req.query.functionDate ?? "").trim();
      const page = Math.max(1, Number(req.query.page || 1));
      const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));
      const offset = (page - 1) * limit;

      const conditions: string[] = [];
      const params: unknown[] = [];

      if (search) {
        params.push(`%${search}%`);
        conditions.push(
          `(LOWER(b.customer_name) LIKE LOWER($${params.length}) OR b.contact_number LIKE $${params.length} OR LOWER(b.booking_code) LIKE LOWER($${params.length}) OR LOWER(b.function_type_name_snapshot) LIKE LOWER($${params.length}))`
        );
      }
      if (status) {
        params.push(status);
        conditions.push(`b.booking_status = $${params.length}`);
      }
      if (paymentStatus) {
        params.push(paymentStatus);
        conditions.push(`b.payment_status = $${params.length}`);
      }
      if (functionTypeId) {
        params.push(functionTypeId);
        conditions.push(`b.function_type_id = $${params.length}`);
      }
      if (functionDate) {
        params.push(functionDate.slice(0, 10));
        conditions.push(`b.function_date = $${params.length}`);
      }

      const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
      const countRes = await db.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM bookings b ${where}`,
        params
      );

      const listParams = [...params, limit, offset];
      const rowsRes = await db.query(
        `SELECT b.*, m.name_en AS mandabam_name_en, m.name_ta AS mandabam_name_ta,
                ft.name_en AS function_name_en, ft.name_ta AS function_name_ta
         FROM bookings b
         JOIN mandabams m ON m.id = b.mandabam_id
         JOIN function_types ft ON ft.id = b.function_type_id
         ${where}
         ORDER BY b.function_date DESC, b.created_at DESC
         LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
        listParams
      );

      res.json({
        data: rowsRes.rows,
        pagination: {
          page,
          limit,
          total: Number(countRes.rows[0]?.cnt ?? 0)
        }
      });
    } catch (err) {
      next(err);
    }
  });

  router.get("/calendar", requirePermission("bookings.view"), async (req, res, next) => {
    try {
      const startDate = String(req.query.startDate || `${getTodayIST().slice(0, 7)}-01`).slice(0, 10);
      const endDate = String(req.query.endDate || "2099-12-31").slice(0, 10);

      const [bookingsRes, blockedRes, mandabamsRes] = await Promise.all([
        db.query(
          `SELECT b.id, b.booking_code, b.mandabam_id, b.customer_name, b.contact_number,
                  b.function_date, b.function_slot, b.function_type_name_snapshot,
                  b.booking_status, b.payment_status, b.final_amount_paise, b.remaining_balance_paise
           FROM bookings b
           WHERE b.function_date >= $1 AND b.function_date <= $2 AND b.booking_status <> 'cancelled'
           ORDER BY b.function_date ASC`,
          [startDate, endDate]
        ),
        db.query(
          `SELECT id, event_code, title_en, title_ta, event_date, end_date, event_type, mandabam_id, blocks_mandabam
           FROM festivals_events
           WHERE is_active = TRUE AND blocks_mandabam = TRUE
             AND event_date <= $2 AND COALESCE(end_date, event_date) >= $1`,
          [startDate, endDate]
        ),
        db.query(`SELECT id, code, name_en, name_ta FROM mandabams WHERE is_active = TRUE ORDER BY created_at ASC`)
      ]);

      res.json({
        bookings: bookingsRes.rows,
        blockedEvents: blockedRes.rows,
        mandabams: mandabamsRes.rows
      });
    } catch (err) {
      next(err);
    }
  });

  router.get("/:id", requirePermission("bookings.view"), async (req, res, next) => {
    try {
      const [bookingRes, paymentsRes, receiptsRes] = await Promise.all([
        db.query(
          `SELECT b.*, m.name_en AS mandabam_name_en, m.name_ta AS mandabam_name_ta,
                  ft.name_en AS function_name_en, ft.name_ta AS function_name_ta
           FROM bookings b
           JOIN mandabams m ON m.id = b.mandabam_id
           JOIN function_types ft ON ft.id = b.function_type_id
           WHERE b.id = $1 LIMIT 1`,
          [req.params.id]
        ),
        db.query(
          `SELECT bp.*, fa.name_en AS account_name, p.full_name AS received_by_name
           FROM booking_payments bp
           JOIN financial_accounts fa ON fa.id = bp.account_id
           LEFT JOIN profiles p ON p.id = bp.received_by
           WHERE bp.booking_id = $1
           ORDER BY bp.created_at DESC`,
          [req.params.id]
        ),
        db.query(
          `SELECT * FROM receipts
           WHERE (reference_type = 'booking' AND reference_id = $1)
              OR (reference_type = 'booking_payment' AND reference_id IN (SELECT id FROM booking_payments WHERE booking_id = $1))
           ORDER BY created_at DESC`,
          [req.params.id]
        )
      ]);

      if (!bookingRes.rows[0]) {
        res.status(404).json({ error: "Booking not found" });
        return;
      }

      res.json({
        data: bookingRes.rows[0],
        payments: paymentsRes.rows,
        receipts: receiptsRes.rows
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/", requirePermission("bookings.manage"), async (req, res, next) => {
    try {
      const parsed = createBookingSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid booking fields", details: parsed.error.flatten() });
        return;
      }
      const d = parsed.data;
      const functionDate = d.functionDate.slice(0, 10);
      const bookingDate = (d.bookingDate || getTodayIST()).slice(0, 10);
      const status = d.bookingStatus || "pending";

      const result = await db.transaction(async (tx) => {
        // Resolve mandabam
        let mandabamId = d.mandabamId;
        if (!mandabamId) {
          const mRes = await tx.query<{ id: string }>(
            `SELECT id FROM mandabams WHERE is_active = TRUE ORDER BY created_at ASC LIMIT 1`
          );
          mandabamId = mRes.rows[0]?.id;
        }
        if (!mandabamId) {
          throw Object.assign(new Error("No active mandabam configured"), { status: 400 });
        }

        // Check blocked festival/maintenance date
        const blockedRes = await tx.query<{ title_en: string }>(
          `SELECT title_en FROM festivals_events
           WHERE is_active = TRUE AND blocks_mandabam = TRUE
             AND (mandabam_id IS NULL OR mandabam_id = $1)
             AND $2::date BETWEEN event_date AND COALESCE(end_date, event_date)
           LIMIT 1`,
          [mandabamId, functionDate]
        );
        if (blockedRes.rows[0]) {
          throw Object.assign(
            new Error(`Mandabam is blocked on ${functionDate} for: ${blockedRes.rows[0].title_en}`),
            { status: 409 }
          );
        }

        // Prevent duplicate confirmed booking on same mandabam and date
        if (status === "confirmed") {
          const dupRes = await tx.query<{ booking_code: string }>(
            `SELECT booking_code FROM bookings
             WHERE mandabam_id = $1 AND function_date = $2 AND booking_status = 'confirmed'
             FOR UPDATE`,
            [mandabamId, functionDate]
          );
          if (dupRes.rows[0]) {
            throw Object.assign(
              new Error(`Mandabam already has a confirmed booking (${dupRes.rows[0].booking_code}) on ${functionDate}`),
              { status: 409 }
            );
          }
        }

        // Snapshot function rate (changing function rates later never alters this booking)
        const fnRes = await tx.query<{
          id: string;
          name_en: string;
          name_ta: string;
          base_rate_paise: string;
          is_active: boolean;
        }>(`SELECT id, name_en, name_ta, base_rate_paise, is_active FROM function_types WHERE id = $1 LIMIT 1`, [
          d.functionTypeId
        ]);
        const fn = fnRes.rows[0];
        if (!fn || !fn.is_active) {
          throw Object.assign(new Error("Selected function type is unavailable or inactive"), { status: 400 });
        }

        const rateSnapshotPaise = Number(fn.base_rate_paise);
        const discountPaise = d.discountPaise ?? 0;
        const manualAdjustmentPaise = d.manualAdjustmentPaise ?? 0;
        const advancePaise = d.advanceAmountPaise ?? 0;

        const calc = calculateBookingFinancials({
          ratePaise: rateSnapshotPaise,
          discountPaise,
          manualAdjustmentPaise,
          totalPaidPaise: advancePaise,
          advancePaidPaise: advancePaise
        });

        if (advancePaise > calc.finalAmountPaise) {
          throw Object.assign(new Error("Advance payment cannot exceed final booking amount"), { status: 400 });
        }

        const customer = await findOrCreateCustomer(tx, {
          customerId: d.customerId,
          name: d.customerName,
          mobile: d.contactNumber,
          location: d.location
        });

        const bookingCode = generateCode("BK");
        const insBooking = await tx.query<Record<string, unknown>>(
          `INSERT INTO bookings (
            booking_code, mandabam_id, customer_id, customer_name, contact_number, location,
            booking_date, function_date, function_slot, function_type_id, function_type_name_snapshot,
            function_rate_snapshot_paise, discount_paise, manual_adjustment_paise, final_amount_paise,
            advance_paid_paise, total_paid_paise, remaining_balance_paise, payment_option,
            booking_status, payment_status, notes, created_by
          ) VALUES (
            $1, $2, $3, $4, $5, $6,
            $7, $8, $9, $10, $11,
            $12, $13, $14, $15,
            $16, $17, $18, $19,
            $20, $21, $22, $23
          ) RETURNING *`,
          [
            bookingCode,
            mandabamId,
            customer.id,
            customer.name,
            customer.mobile,
            d.location?.trim() || customer.location || null,
            bookingDate,
            functionDate,
            d.functionSlot || "full_day",
            fn.id,
            `${fn.name_en} / ${fn.name_ta}`,
            rateSnapshotPaise,
            discountPaise,
            manualAdjustmentPaise,
            calc.finalAmountPaise,
            advancePaise,
            advancePaise,
            calc.remainingBalancePaise,
            d.paymentOption,
            status,
            calc.paymentStatus,
            d.notes?.trim() || null,
            req.adminUser!.id
          ]
        );
        const booking = insBooking.rows[0];

        let receipt = null;
        if (advancePaise > 0) {
          const accountId = await resolveDefaultAccountId(tx, d.paymentOption, d.accountId);
          const payCode = generateCode("BPAY");
          const payIns = await tx.query<{ id: string }>(
            `INSERT INTO booking_payments (
              payment_code, booking_id, customer_id, payment_date, amount_paise,
              payment_mode, transaction_ref, idempotency_key, account_id, is_advance, notes, received_by
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, TRUE, $10, $11)
            RETURNING id`,
            [
              payCode,
              booking.id,
              customer.id,
              bookingDate,
              advancePaise,
              d.paymentOption,
              d.transactionRef?.trim() || null,
              d.idempotencyKey?.trim() || null,
              accountId,
              "Booking advance payment",
              req.adminUser!.id
            ]
          );

          await postIncomeEntry(tx, {
            incomeDate: bookingDate,
            category: "Function Booking Income",
            description: `Advance for ${bookingCode} (${customer.name})`,
            amountPaise: advancePaise,
            paymentMode: d.paymentOption,
            transactionRef: d.transactionRef,
            accountId,
            sourceType: "booking_payment",
            sourceId: payIns.rows[0].id,
            createdBy: req.adminUser!.id
          });

          await postFinancialLedgerEntry(tx, {
            txnDate: bookingDate,
            accountId,
            direction: "credit",
            amountPaise: advancePaise,
            category: "Function Booking Income",
            description: `Booking advance ${bookingCode} - ${customer.name}`,
            referenceType: "booking_payment",
            referenceId: payIns.rows[0].id,
            paymentMode: d.paymentOption,
            transactionRef: d.transactionRef,
            createdBy: req.adminUser!.id
          });

          receipt = await createReceiptRecord(tx, {
            receiptType: advancePaise >= calc.finalAmountPaise ? "booking" : "advance_payment",
            referenceType: "booking",
            referenceId: String(booking.id),
            customerId: customer.id,
            customerName: customer.name,
            receiptDate: bookingDate,
            totalAmountPaise: calc.finalAmountPaise,
            paidAmountPaise: advancePaise,
            balanceAmountPaise: calc.remainingBalancePaise,
            paymentMode: d.paymentOption,
            language: d.language ?? "en",
            issuedBy: req.adminUser!.id,
            payload: {
              bookingCode,
              functionType: `${fn.name_en} / ${fn.name_ta}`,
              functionDate,
              rateSnapshotPaise,
              discountPaise,
              manualAdjustmentPaise,
              finalAmountPaise: calc.finalAmountPaise,
              advancePaise,
              balancePaise: calc.remainingBalancePaise
            }
          });
        } else {
          receipt = await createReceiptRecord(tx, {
            receiptType: "booking",
            referenceType: "booking",
            referenceId: String(booking.id),
            customerId: customer.id,
            customerName: customer.name,
            receiptDate: bookingDate,
            totalAmountPaise: calc.finalAmountPaise,
            paidAmountPaise: 0,
            balanceAmountPaise: calc.remainingBalancePaise,
            paymentMode: d.paymentOption,
            language: d.language ?? "en",
            issuedBy: req.adminUser!.id,
            payload: {
              bookingCode,
              functionType: `${fn.name_en} / ${fn.name_ta}`,
              functionDate,
              rateSnapshotPaise,
              discountPaise,
              manualAdjustmentPaise,
              finalAmountPaise: calc.finalAmountPaise,
              advancePaise: 0,
              balancePaise: calc.remainingBalancePaise
            }
          });
        }

        await writeAuditLog(tx, req, {
          action: "booking_created",
          module: "bookings",
          entityType: "booking",
          entityId: String(booking.id),
          details: {
            bookingCode,
            functionDate,
            finalAmountPaise: calc.finalAmountPaise,
            advancePaise,
            bookingStatus: status
          }
        });

        return { booking, receipt };
      });

      res.status(201).json({ data: result.booking, receipt: result.receipt });
    } catch (err: unknown) {
      const pgErr = err as { code?: string };
      if (pgErr?.code === "23505") {
        res.status(409).json({
          error: "Duplicate confirmed booking or duplicate payment reference detected"
        });
        return;
      }
      next(err);
    }
  });

  router.patch("/:id", requirePermission("bookings.manage"), async (req, res, next) => {
    try {
      const parsed = updateBookingSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid booking update payload" });
        return;
      }
      const d = parsed.data;
      const { id } = req.params;

      const updated = await db.transaction(async (tx) => {
        const curRes = await tx.query<{
          id: string;
          booking_code: string;
          mandabam_id: string;
          function_date: string;
          function_slot: string;
          function_rate_snapshot_paise: string;
          discount_paise: string;
          manual_adjustment_paise: string;
          advance_paid_paise: string;
          total_paid_paise: string;
          booking_status: string;
          location: string | null;
          notes: string | null;
        }>(`SELECT * FROM bookings WHERE id = $1 FOR UPDATE`, [id]);

        const cur = curRes.rows[0];
        if (!cur) {
          throw Object.assign(new Error("Booking not found"), { status: 404 });
        }

        const nextStatus = d.bookingStatus ?? cur.booking_status;
        const nextFunctionDate = (d.functionDate ?? String(cur.function_date)).slice(0, 10);

        if (nextStatus === "confirmed") {
          const dup = await tx.query<{ booking_code: string }>(
            `SELECT booking_code FROM bookings
             WHERE mandabam_id = $1 AND function_date = $2 AND booking_status = 'confirmed' AND id <> $3
             FOR UPDATE`,
            [cur.mandabam_id, nextFunctionDate, id]
          );
          if (dup.rows[0]) {
            throw Object.assign(
              new Error(`Mandabam already has confirmed booking ${dup.rows[0].booking_code} on ${nextFunctionDate}`),
              { status: 409 }
            );
          }
        }

        const discountPaise = d.discountPaise ?? Number(cur.discount_paise);
        const manualAdjustmentPaise =
          d.manualAdjustmentPaise ?? Number(cur.manual_adjustment_paise);
        const totalPaidPaise = Number(cur.total_paid_paise);
        const advancePaidPaise = Number(cur.advance_paid_paise);

        const calc = calculateBookingFinancials({
          ratePaise: Number(cur.function_rate_snapshot_paise),
          discountPaise,
          manualAdjustmentPaise,
          totalPaidPaise,
          advancePaidPaise
        });

        const upd = await tx.query(
          `UPDATE bookings
           SET location = $1,
               function_date = $2,
               function_slot = $3,
               discount_paise = $4,
               manual_adjustment_paise = $5,
               final_amount_paise = $6,
               remaining_balance_paise = $7,
               payment_status = $8,
               booking_status = $9,
               notes = $10
           WHERE id = $11
           RETURNING *`,
          [
            d.location !== undefined ? d.location : cur.location,
            nextFunctionDate,
            d.functionSlot ?? cur.function_slot,
            discountPaise,
            manualAdjustmentPaise,
            calc.finalAmountPaise,
            calc.remainingBalancePaise,
            calc.paymentStatus,
            nextStatus,
            d.notes !== undefined ? d.notes : cur.notes,
            id
          ]
        );

        await writeAuditLog(tx, req, {
          action: "booking_updated",
          module: "bookings",
          entityType: "booking",
          entityId: String(id),
          details: {
            previousStatus: cur.booking_status,
            nextStatus,
            finalAmountPaise: calc.finalAmountPaise
          }
        });

        return upd.rows[0];
      });

      res.json({ data: updated });
    } catch (err: unknown) {
      const pgErr = err as { code?: string };
      if (pgErr?.code === "23505") {
        res.status(409).json({ error: "Confirmed booking already exists for this mandabam and date" });
        return;
      }
      next(err);
    }
  });

  router.post("/:id/payments", requirePermission("payments.manage"), async (req, res, next) => {
    try {
      const parsed = bookingPaymentSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid payment input", details: parsed.error.flatten() });
        return;
      }
      const d = parsed.data;
      const { id } = req.params;
      const paymentDate = (d.paymentDate || getTodayIST()).slice(0, 10);

      const out = await db.transaction(async (tx) => {
        if (d.idempotencyKey) {
          const dupIdem = await tx.query(
            `SELECT id FROM booking_payments WHERE idempotency_key = $1 LIMIT 1`,
            [d.idempotencyKey]
          );
          if (dupIdem.rows[0]) {
            throw Object.assign(new Error("Duplicate payment request detected"), { status: 409 });
          }
        }

        const bookingRes = await tx.query<{
          id: string;
          booking_code: string;
          customer_id: string;
          customer_name: string;
          final_amount_paise: string;
          advance_paid_paise: string;
          total_paid_paise: string;
          remaining_balance_paise: string;
          booking_status: string;
        }>(`SELECT * FROM bookings WHERE id = $1 FOR UPDATE`, [id]);

        const bk = bookingRes.rows[0];
        if (!bk) {
          throw Object.assign(new Error("Booking not found"), { status: 404 });
        }
        if (bk.booking_status === "cancelled") {
          throw Object.assign(new Error("Cannot accept payment for a cancelled booking"), { status: 400 });
        }
        const currentBalance = Number(bk.remaining_balance_paise);
        if (d.amountPaise > currentBalance) {
          throw Object.assign(
            new Error(`Payment exceeds remaining balance (${currentBalance} paise)`),
            { status: 400 }
          );
        }

        const accountId = await resolveDefaultAccountId(tx, d.paymentMode, d.accountId);
        const payCode = generateCode("BPAY");
        const payIns = await tx.query<Record<string, unknown>>(
          `INSERT INTO booking_payments (
            payment_code, booking_id, customer_id, payment_date, amount_paise,
            payment_mode, transaction_ref, idempotency_key, account_id, is_advance, notes, received_by
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
          RETURNING *`,
          [
            payCode,
            bk.id,
            bk.customer_id,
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

        const nextTotalPaid = Number(bk.total_paid_paise) + d.amountPaise;
        const nextAdvance = d.isAdvance
          ? Number(bk.advance_paid_paise) + d.amountPaise
          : Number(bk.advance_paid_paise);
        const finalAmount = Number(bk.final_amount_paise);

        const calc = calculateBookingFinancials({
          ratePaise: finalAmount,
          discountPaise: 0,
          manualAdjustmentPaise: 0,
          totalPaidPaise: nextTotalPaid,
          advancePaidPaise: nextAdvance
        });

        const updBooking = await tx.query(
          `UPDATE bookings
           SET advance_paid_paise = $1,
               total_paid_paise = $2,
               remaining_balance_paise = $3,
               payment_status = $4
           WHERE id = $5
           RETURNING *`,
          [nextAdvance, nextTotalPaid, calc.remainingBalancePaise, calc.paymentStatus, bk.id]
        );

        await postIncomeEntry(tx, {
          incomeDate: paymentDate,
          category: "Function Booking Income",
          description: `Payment ${payCode} for booking ${bk.booking_code} (${bk.customer_name})`,
          amountPaise: d.amountPaise,
          paymentMode: d.paymentMode,
          transactionRef: d.transactionRef,
          accountId,
          sourceType: "booking_payment",
          sourceId: String(payIns.rows[0].id),
          createdBy: req.adminUser!.id
        });

        await postFinancialLedgerEntry(tx, {
          txnDate: paymentDate,
          accountId,
          direction: "credit",
          amountPaise: d.amountPaise,
          category: "Function Booking Income",
          description: `Booking payment ${bk.booking_code} - ${bk.customer_name}`,
          referenceType: "booking_payment",
          referenceId: String(payIns.rows[0].id),
          paymentMode: d.paymentMode,
          transactionRef: d.transactionRef,
          createdBy: req.adminUser!.id
        });

        const receiptType =
          calc.remainingBalancePaise === 0
            ? "final_payment"
            : d.isAdvance
              ? "advance_payment"
              : "booking";

        const receipt = await createReceiptRecord(tx, {
          receiptType,
          referenceType: "booking_payment",
          referenceId: String(payIns.rows[0].id),
          customerId: bk.customer_id,
          customerName: bk.customer_name,
          receiptDate: paymentDate,
          totalAmountPaise: finalAmount,
          paidAmountPaise: d.amountPaise,
          balanceAmountPaise: calc.remainingBalancePaise,
          paymentMode: d.paymentMode,
          language: d.language ?? "en",
          issuedBy: req.adminUser!.id,
          payload: {
            bookingCode: bk.booking_code,
            paymentCode: payCode,
            totalPaidPaise: nextTotalPaid,
            remainingBalancePaise: calc.remainingBalancePaise
          }
        });

        await writeAuditLog(tx, req, {
          action: "booking_payment_collected",
          module: "payments",
          entityType: "booking_payment",
          entityId: String(payIns.rows[0].id),
          details: {
            bookingCode: bk.booking_code,
            amountPaise: d.amountPaise,
            paymentMode: d.paymentMode,
            remainingBalancePaise: calc.remainingBalancePaise
          }
        });

        return {
          payment: payIns.rows[0],
          booking: updBooking.rows[0],
          receipt
        };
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
