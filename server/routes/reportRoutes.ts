import { Router } from "express";
import type { DbExecutor } from "../db.js";
import { requirePermission } from "../auth.js";

export function createReportRoutes(db: DbExecutor) {
  const router = Router();

  // Supports all 16 financial & operational reports from Section 19
  router.get("/:reportType", requirePermission("reports.view"), async (req, res, next) => {
    try {
      const { reportType } = req.params;
      const startDate = String(req.query.startDate || "2000-01-01").slice(0, 10);
      const endDate = String(req.query.endDate || "2099-12-31").slice(0, 10);
      const category = String(req.query.category || "").trim();
      const customerId = String(req.query.customerId || "").trim();
      const paymentStatus = String(req.query.paymentStatus || "").trim();

      switch (reportType) {
        case "daily-booking":
        case "monthly-booking": {
          const conds = [`b.function_date BETWEEN $1 AND $2`];
          const params: unknown[] = [startDate, endDate];
          if (customerId) {
            params.push(customerId);
            conds.push(`b.customer_id = $${params.length}`);
          }
          if (paymentStatus) {
            params.push(paymentStatus);
            conds.push(`b.payment_status = $${params.length}`);
          }
          const rows = await db.query(
            `SELECT b.booking_code, b.booking_date, b.function_date, b.customer_name, b.contact_number,
                    b.function_type_name_snapshot, b.final_amount_paise, b.advance_paid_paise,
                    b.total_paid_paise, b.remaining_balance_paise, b.booking_status, b.payment_status
             FROM bookings b WHERE ${conds.join(" AND ")} ORDER BY b.function_date DESC`,
            params
          );
          const summary = await db.query(
            `SELECT COUNT(*)::int AS count,
                    COALESCE(SUM(final_amount_paise), 0)::bigint AS total_amount_paise,
                    COALESCE(SUM(total_paid_paise), 0)::bigint AS total_paid_paise,
                    COALESCE(SUM(remaining_balance_paise), 0)::bigint AS total_balance_paise
             FROM bookings b WHERE ${conds.join(" AND ")} AND b.booking_status <> 'cancelled'`,
            params
          );
          res.json({ reportType, rows: rows.rows, summary: summary.rows[0] });
          return;
        }

        case "function-wise-collection": {
          const rows = await db.query(
            `SELECT ft.name_en, ft.name_ta, COUNT(b.id)::int AS booking_count,
                    COALESCE(SUM(b.final_amount_paise), 0)::bigint AS total_booked_paise,
                    COALESCE(SUM(b.total_paid_paise), 0)::bigint AS total_collected_paise,
                    COALESCE(SUM(b.remaining_balance_paise), 0)::bigint AS total_balance_paise
             FROM function_types ft
             LEFT JOIN bookings b ON b.function_type_id = ft.id
               AND b.function_date BETWEEN $1 AND $2 AND b.booking_status <> 'cancelled'
             GROUP BY ft.id, ft.name_en, ft.name_ta
             ORDER BY total_collected_paise DESC`,
            [startDate, endDate]
          );
          res.json({ reportType, rows: rows.rows });
          return;
        }

        case "daily-vessel-issue": {
          const rows = await db.query(
            `SELECT vi.issue_code, vi.issue_date, vi.expected_return_date, vi.customer_name,
                    vi.contact_number, vi.rental_days, vi.total_rental_paise, vi.total_paid_paise,
                    vi.balance_paise, vi.issue_status, vi.payment_status
             FROM vessel_issues vi
             WHERE vi.issue_date BETWEEN $1 AND $2
             ORDER BY vi.issue_date DESC`,
            [startDate, endDate]
          );
          res.json({ reportType, rows: rows.rows });
          return;
        }

        case "vessel-return": {
          const rows = await db.query(
            `SELECT vr.return_code, vr.return_date, vi.issue_code, vi.customer_name,
                    v.name_ta AS vessel_name_ta, vri.returned_usable_qty, vri.damaged_qty, vri.missing_qty
             FROM vessel_return_items vri
             JOIN vessel_returns vr ON vr.id = vri.return_id
             JOIN vessel_issues vi ON vi.id = vr.issue_id
             JOIN vessels v ON v.id = vri.vessel_id
             WHERE vr.return_date BETWEEN $1 AND $2
             ORDER BY vr.return_date DESC`,
            [startDate, endDate]
          );
          res.json({ reportType, rows: rows.rows });
          return;
        }

        case "pending-vessel": {
          const rows = await db.query(
            `SELECT vi.issue_code, vi.issue_date, vi.expected_return_date, vi.customer_name, vi.contact_number,
                    vii.vessel_name_ta_snapshot, vii.issued_qty,
                    (vii.returned_usable_qty + vii.damaged_qty) AS returned_qty,
                    vii.missing_qty,
                    (vii.issued_qty - vii.returned_usable_qty - vii.damaged_qty - vii.missing_qty) AS pending_qty
             FROM vessel_issue_items vii
             JOIN vessel_issues vi ON vi.id = vii.issue_id
             WHERE (vii.issued_qty - vii.returned_usable_qty - vii.damaged_qty - vii.missing_qty) > 0
             ORDER BY vi.expected_return_date ASC`
          );
          res.json({ reportType, rows: rows.rows });
          return;
        }

        case "vessel-rental-collection": {
          const conds = [`vi.issue_date BETWEEN $1 AND $2`];
          const params: unknown[] = [startDate, endDate];
          if (paymentStatus) {
            params.push(paymentStatus);
            conds.push(`vi.payment_status = $${params.length}`);
          }
          const rows = await db.query(
            `SELECT vi.id, vi.issue_code, vi.customer_name, vi.contact_number, vi.issue_date,
                    COALESCE(vi.actual_return_date, vi.expected_return_date) AS return_date,
                    vi.rental_days, vi.total_rental_paise, vi.advance_paid_paise,
                    (vi.total_paid_paise - vi.advance_paid_paise)::bigint AS additional_paid_paise,
                    vi.total_paid_paise, vi.balance_paise, vi.payment_status
             FROM vessel_issues vi
             WHERE ${conds.join(" AND ")}
             ORDER BY vi.issue_date DESC`,
            params
          );
          res.json({ reportType, rows: rows.rows });
          return;
        }

        case "damaged-missing-vessel": {
          const rows = await db.query(
            `SELECT v.vessel_code, v.name_ta, v.name_en, v.initial_stock, v.available_stock,
                    v.damaged_stock, v.missing_stock, v.daily_rate_paise
             FROM vessels v
             WHERE v.damaged_stock > 0 OR v.missing_stock > 0
             ORDER BY (v.damaged_stock + v.missing_stock) DESC`
          );
          res.json({ reportType, rows: rows.rows });
          return;
        }

        case "daily-income":
        case "monthly-income": {
          const conds = [`i.status = 'posted'`, `i.income_date BETWEEN $1 AND $2`];
          const params: unknown[] = [startDate, endDate];
          if (category) {
            params.push(category);
            conds.push(`i.category = $${params.length}`);
          }
          const rows = await db.query(
            `SELECT i.income_code, i.income_date, i.category, i.description, i.amount_paise,
                    i.payment_mode, fa.name_en AS account_name
             FROM income i
             JOIN financial_accounts fa ON fa.id = i.account_id
             WHERE ${conds.join(" AND ")}
             ORDER BY i.income_date DESC`,
            params
          );
          const total = await db.query(
            `SELECT COALESCE(SUM(amount_paise), 0)::bigint AS total_paise FROM income i WHERE ${conds.join(" AND ")}`,
            params
          );
          res.json({ reportType, rows: rows.rows, summary: total.rows[0] });
          return;
        }

        case "expense": {
          const conds = [`e.status = 'posted'`, `e.expense_date BETWEEN $1 AND $2`];
          const params: unknown[] = [startDate, endDate];
          if (category) {
            params.push(category);
            conds.push(`e.category = $${params.length}`);
          }
          const rows = await db.query(
            `SELECT e.expense_code, e.expense_date, e.category, e.description, e.amount_paise,
                    e.payment_mode, fa.name_en AS account_name
             FROM expenses e
             JOIN financial_accounts fa ON fa.id = e.account_id
             WHERE ${conds.join(" AND ")}
             ORDER BY e.expense_date DESC`,
            params
          );
          const total = await db.query(
            `SELECT COALESCE(SUM(amount_paise), 0)::bigint AS total_paise FROM expenses e WHERE ${conds.join(" AND ")}`,
            params
          );
          res.json({ reportType, rows: rows.rows, summary: total.rows[0] });
          return;
        }

        case "donation": {
          const rows = await db.query(
            `SELECT d.donation_code, d.donation_date, d.donor_name, d.contact_number, d.category,
                    d.purpose, d.amount_paise, d.payment_mode, fa.name_en AS account_name
             FROM donations d
             JOIN financial_accounts fa ON fa.id = d.account_id
             WHERE d.is_reversal = FALSE AND d.donation_date BETWEEN $1 AND $2
             ORDER BY d.donation_date DESC`,
            [startDate, endDate]
          );
          res.json({ reportType, rows: rows.rows });
          return;
        }

        case "cash-account":
        case "bank-account": {
          const accType = reportType === "cash-account" ? "cash" : "bank";
          const rows = await db.query(
            `SELECT ft.txn_code, ft.txn_date, fa.name_en AS account_name, ft.direction,
                    ft.amount_paise, ft.category, ft.description, ft.payment_mode
             FROM financial_transactions ft
             JOIN financial_accounts fa ON fa.id = ft.account_id
             WHERE fa.account_type = $1 AND ft.txn_date BETWEEN $2 AND $3
             ORDER BY ft.txn_date DESC, ft.created_at DESC`,
            [accType, startDate, endDate]
          );
          res.json({ reportType, rows: rows.rows });
          return;
        }

        case "outstanding-payment": {
          const rows = await db.query(
            `SELECT 'Booking' AS module, b.booking_code AS reference_code, b.customer_name, b.contact_number,
                    b.function_date AS ref_date, b.final_amount_paise AS total_paise,
                    b.total_paid_paise AS paid_paise, b.remaining_balance_paise AS balance_paise, b.payment_status
             FROM bookings b
             WHERE b.remaining_balance_paise > 0 AND b.booking_status <> 'cancelled'
             UNION ALL
             SELECT 'Vessel Rental' AS module, vi.issue_code AS reference_code, vi.customer_name, vi.contact_number,
                    vi.issue_date AS ref_date, vi.total_rental_paise AS total_paise,
                    vi.total_paid_paise AS paid_paise, vi.balance_paise AS balance_paise, vi.payment_status
             FROM vessel_issues vi
             WHERE vi.balance_paise > 0
             ORDER BY balance_paise DESC`
          );
          res.json({ reportType, rows: rows.rows });
          return;
        }

        case "income-vs-expense": {
          const [incRes, expRes] = await Promise.all([
            db.query<{ category: string; total_paise: string }>(
              `SELECT category, COALESCE(SUM(amount_paise), 0)::bigint AS total_paise
               FROM income WHERE status = 'posted' AND income_date BETWEEN $1 AND $2
               GROUP BY category ORDER BY total_paise DESC`,
              [startDate, endDate]
            ),
            db.query<{ category: string; total_paise: string }>(
              `SELECT category, COALESCE(SUM(amount_paise), 0)::bigint AS total_paise
               FROM expenses WHERE status = 'posted' AND expense_date BETWEEN $1 AND $2
               GROUP BY category ORDER BY total_paise DESC`,
              [startDate, endDate]
            )
          ]);
          const totalIncomePaise = incRes.rows.reduce((s, r) => s + Number(r.total_paise), 0);
          const totalExpensePaise = expRes.rows.reduce((s, r) => s + Number(r.total_paise), 0);
          res.json({
            reportType,
            incomeBreakdown: incRes.rows,
            expenseBreakdown: expRes.rows,
            summary: {
              totalIncomePaise,
              totalExpensePaise,
              netSurplusPaise: totalIncomePaise - totalExpensePaise
            }
          });
          return;
        }

        default:
          res.status(404).json({ error: `Unknown report type: ${reportType}` });
      }
    } catch (err) {
      next(err);
    }
  });

  return router;
}
