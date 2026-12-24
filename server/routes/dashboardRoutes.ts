import { Router } from "express";
import type { DbExecutor } from "../db.js";
import { requirePermission } from "../auth.js";
import { getTodayIST } from "../../shared/calculations.js";

export function createDashboardRoutes(db: DbExecutor) {
  const router = Router();

  router.get("/summary", requirePermission("dashboard.view"), async (_req, res, next) => {
    try {
      const today = getTodayIST();
      const monthStart = `${today.slice(0, 7)}-01`;

      const [
        bookingStatsRes,
        collectionRes,
        outstandingBookingRes,
        vesselCollectionRes,
        outstandingVesselRes,
        incomeTotalRes,
        expenseTotalRes,
        accountsRes,
        bookingBreakdownRes,
        incomeByCategoryRes,
        expenseByCategoryRes,
        monthlyTrendRes,
        recentPaymentsRes,
        recentBookingsRes,
        upcomingFunctionsRes,
        vesselSummaryRes,
        outstandingListRes
      ] = await Promise.all([
        db.query<{
          total_bookings: string;
          todays_bookings: string;
          upcoming_bookings: string;
          confirmed_bookings: string;
          pending_bookings: string;
          completed_bookings: string;
        }>(
          `SELECT
            COUNT(*)::text AS total_bookings,
            COUNT(*) FILTER (WHERE booking_date = $1 OR function_date = $1)::text AS todays_bookings,
            COUNT(*) FILTER (WHERE function_date >= $1 AND booking_status IN ('pending', 'confirmed'))::text AS upcoming_bookings,
            COUNT(*) FILTER (WHERE booking_status = 'confirmed')::text AS confirmed_bookings,
            COUNT(*) FILTER (WHERE booking_status = 'pending')::text AS pending_bookings,
            COUNT(*) FILTER (WHERE booking_status = 'completed')::text AS completed_bookings
          FROM bookings`,
          [today]
        ),
        db.query<{ today_col: string; month_col: string }>(
          `SELECT
            COALESCE(SUM(amount_paise) FILTER (WHERE txn_date = $1 AND direction = 'credit' AND is_reversal = FALSE), 0)::text AS today_col,
            COALESCE(SUM(amount_paise) FILTER (WHERE txn_date >= $2 AND txn_date <= $1 AND direction = 'credit' AND is_reversal = FALSE), 0)::text AS month_col
          FROM financial_transactions`,
          [today, monthStart]
        ),
        db.query<{ total_out: string }>(
          `SELECT COALESCE(SUM(remaining_balance_paise), 0)::text AS total_out
           FROM bookings WHERE booking_status <> 'cancelled'`
        ),
        db.query<{ total_vessel_col: string }>(
          `SELECT COALESCE(SUM(amount_paise) FILTER (WHERE is_reversal = FALSE), 0)::text AS total_vessel_col
           FROM vessel_payments`
        ),
        db.query<{ total_vessel_out: string }>(
          `SELECT COALESCE(SUM(balance_paise), 0)::text AS total_vessel_out FROM vessel_issues`
        ),
        db.query<{ total_inc: string }>(
          `SELECT COALESCE(SUM(amount_paise), 0)::text AS total_inc FROM income WHERE status = 'posted'`
        ),
        db.query<{ total_exp: string }>(
          `SELECT COALESCE(SUM(amount_paise), 0)::text AS total_exp FROM expenses WHERE status = 'posted'`
        ),
        db.query<{
          account_type: string;
          opening_balance_paise: string;
          credits: string;
          debits: string;
        }>(
          `SELECT fa.account_type,
                  fa.opening_balance_paise::text,
                  COALESCE(SUM(ft.amount_paise) FILTER (WHERE ft.direction = 'credit'), 0)::text AS credits,
                  COALESCE(SUM(ft.amount_paise) FILTER (WHERE ft.direction = 'debit'), 0)::text AS debits
           FROM financial_accounts fa
           LEFT JOIN financial_transactions ft ON ft.account_id = fa.id
           WHERE fa.is_active = TRUE
           GROUP BY fa.id, fa.account_type, fa.opening_balance_paise`
        ),
        db.query<{ status: string; count: string }>(
          `SELECT booking_status AS status, COUNT(*)::text AS count FROM bookings GROUP BY booking_status`
        ),
        db.query<{ category: string; amount_paise: string }>(
          `SELECT category, COALESCE(SUM(amount_paise), 0)::text AS amount_paise
           FROM income WHERE status = 'posted' GROUP BY category ORDER BY SUM(amount_paise) DESC`
        ),
        db.query<{ category: string; amount_paise: string }>(
          `SELECT category, COALESCE(SUM(amount_paise), 0)::text AS amount_paise
           FROM expenses WHERE status = 'posted' GROUP BY category ORDER BY SUM(amount_paise) DESC`
        ),
        db.query<{ month: string; income_paise: string; expense_paise: string }>(
          `SELECT to_char(txn_date, 'YYYY-MM') AS month,
                  COALESCE(SUM(amount_paise) FILTER (WHERE direction = 'credit'), 0)::text AS income_paise,
                  COALESCE(SUM(amount_paise) FILTER (WHERE direction = 'debit'), 0)::text AS expense_paise
           FROM financial_transactions
           WHERE category <> 'Account Transfer'
           GROUP BY 1
           ORDER BY 1 DESC
           LIMIT 6`
        ),
        db.query(
          `SELECT ft.id, ft.txn_code, ft.txn_date, ft.amount_paise, ft.category, ft.description, ft.payment_mode, ft.reference_type, ft.created_at
           FROM financial_transactions ft
           WHERE ft.direction = 'credit' AND ft.category <> 'Account Transfer'
           ORDER BY ft.created_at DESC LIMIT 8`
        ),
        db.query(
          `SELECT b.id, b.booking_code, b.customer_name, b.contact_number, b.function_date, b.function_type_name_snapshot, b.final_amount_paise, b.remaining_balance_paise, b.booking_status, b.payment_status
           FROM bookings b ORDER BY b.created_at DESC LIMIT 8`
        ),
        db.query(
          `SELECT b.id, b.booking_code, b.customer_name, b.contact_number, b.function_date, b.function_type_name_snapshot, b.booking_status, b.remaining_balance_paise, m.name_en AS mandabam_name
           FROM bookings b
           JOIN mandabams m ON m.id = b.mandabam_id
           WHERE b.function_date >= $1 AND b.booking_status IN ('confirmed', 'pending')
           ORDER BY b.function_date ASC LIMIT 8`,
          [today]
        ),
        db.query<{
          total_types: string;
          total_initial: string;
          total_available: string;
          total_damaged: string;
          total_missing: string;
          unconfigured: string;
        }>(
          `SELECT
            COUNT(*) FILTER (WHERE is_active = TRUE)::text AS total_types,
            COALESCE(SUM(initial_stock) FILTER (WHERE is_active = TRUE), 0)::text AS total_initial,
            COALESCE(SUM(available_stock) FILTER (WHERE is_active = TRUE), 0)::text AS total_available,
            COALESCE(SUM(damaged_stock) FILTER (WHERE is_active = TRUE), 0)::text AS total_damaged,
            COALESCE(SUM(missing_stock) FILTER (WHERE is_active = TRUE), 0)::text AS total_missing,
            COUNT(*) FILTER (WHERE is_active = TRUE AND (rate_configured = FALSE OR daily_rate_paise IS NULL))::text AS unconfigured
           FROM vessels`
        ),
        db.query(
          `SELECT 'booking' AS source_type, b.id, b.booking_code AS ref_code, b.customer_name, b.contact_number, b.function_date AS ref_date, b.final_amount_paise AS total_paise, b.remaining_balance_paise AS balance_paise
           FROM bookings b
           WHERE b.remaining_balance_paise > 0 AND b.booking_status <> 'cancelled'
           UNION ALL
           SELECT 'vessel_issue' AS source_type, vi.id, vi.issue_code AS ref_code, vi.customer_name, vi.contact_number, vi.issue_date AS ref_date, vi.total_rental_paise AS total_paise, vi.balance_paise AS balance_paise
           FROM vessel_issues vi
           WHERE vi.balance_paise > 0
           ORDER BY ref_date ASC LIMIT 12`
        )
      ]);

      let cashInHandPaise = 0;
      let bankBalancePaise = 0;
      for (const acc of accountsRes.rows) {
        const closing =
          Number(acc.opening_balance_paise) + Number(acc.credits) - Number(acc.debits);
        if (acc.account_type === "cash") cashInHandPaise += closing;
        else if (acc.account_type === "bank") bankBalancePaise += closing;
      }

      const issuedQtyRes = await db.query<{ qty: string }>(
        `SELECT COALESCE(SUM(issued_qty - returned_usable_qty - damaged_qty - missing_qty), 0)::text AS qty
         FROM vessel_issue_items`
      );

      const bs = bookingStatsRes.rows[0];
      const vs = vesselSummaryRes.rows[0];

      res.json({
        kpis: {
          totalBookings: Number(bs.total_bookings),
          todaysBookings: Number(bs.todays_bookings),
          upcomingBookings: Number(bs.upcoming_bookings),
          confirmedBookings: Number(bs.confirmed_bookings),
          pendingBookings: Number(bs.pending_bookings),
          completedBookings: Number(bs.completed_bookings),
          todaysCollectionPaise: Number(collectionRes.rows[0]?.today_col ?? 0),
          monthlyCollectionPaise: Number(collectionRes.rows[0]?.month_col ?? 0),
          outstandingBookingPaise: Number(outstandingBookingRes.rows[0]?.total_out ?? 0),
          totalVesselRentalCollectionPaise: Number(vesselCollectionRes.rows[0]?.total_vessel_col ?? 0),
          outstandingVesselPaise: Number(outstandingVesselRes.rows[0]?.total_vessel_out ?? 0),
          totalTempleIncomePaise: Number(incomeTotalRes.rows[0]?.total_inc ?? 0),
          totalExpensesPaise: Number(expenseTotalRes.rows[0]?.total_exp ?? 0),
          cashInHandPaise,
          bankBalancePaise
        },
        bookingStatusBreakdown: bookingBreakdownRes.rows.map((r) => ({
          status: r.status,
          count: Number(r.count)
        })),
        incomeByCategory: incomeByCategoryRes.rows.map((r) => ({
          category: r.category,
          amountPaise: Number(r.amount_paise)
        })),
        expenseByCategory: expenseByCategoryRes.rows.map((r) => ({
          category: r.category,
          amountPaise: Number(r.amount_paise)
        })),
        monthlyTrend: monthlyTrendRes.rows
          .map((r) => ({
            month: r.month,
            incomePaise: Number(r.income_paise),
            expensePaise: Number(r.expense_paise)
          }))
          .reverse(),
        recentPayments: recentPaymentsRes.rows,
        recentBookings: recentBookingsRes.rows,
        upcomingFunctions: upcomingFunctionsRes.rows,
        vesselSummary: {
          totalTypes: Number(vs.total_types),
          totalInitialStock: Number(vs.total_initial),
          totalAvailableStock: Number(vs.total_available),
          totalDamagedStock: Number(vs.total_damaged),
          totalMissingStock: Number(vs.total_missing),
          currentlyIssuedQty: Number(issuedQtyRes.rows[0]?.qty ?? 0),
          unconfiguredRateCount: Number(vs.unconfigured)
        },
        outstandingPayments: outstandingListRes.rows
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
