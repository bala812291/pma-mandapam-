import React, { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Download, FileSpreadsheet, Printer } from "lucide-react";
import { apiFetch } from "../lib/api";
import { formatDateDDMMYYYY, formatINR, getTodayIST } from "../../shared/calculations";
import { exportReportPdf } from "../lib/pdfExport";
import { downloadExcelReport } from "../lib/excelExport";
import { ErrorBanner, LoadingState, PageHeader } from "../components/ui/CommonUi";

const REPORT_TYPES = [
  { id: "daily-booking", label: "1. Daily Booking Report" },
  { id: "monthly-booking", label: "2. Monthly Booking Report" },
  { id: "function-wise-collection", label: "3. Function-wise Collection" },
  { id: "daily-vessel-issue", label: "4. Daily Vessel Issue Report" },
  { id: "vessel-return", label: "5. Vessel Return Report" },
  { id: "pending-vessel", label: "6. Pending Vessel Report" },
  { id: "vessel-rental-collection", label: "7. Vessel Rental Collection" },
  { id: "damaged-missing-vessel", label: "8. Damaged & Missing Vessel Report" },
  { id: "daily-income", label: "9. Daily Income Report" },
  { id: "monthly-income", label: "10. Monthly Income Report" },
  { id: "expense", label: "11. Expense Report" },
  { id: "donation", label: "12. Donation Report" },
  { id: "cash-account", label: "13. Cash Account Report" },
  { id: "bank-account", label: "14. Bank Account Report" },
  { id: "outstanding-payment", label: "15. Outstanding Payment Report" },
  { id: "income-vs-expense", label: "16. Income vs Expense Report" }
];

export function ReportsPage() {
  const { t } = useTranslation();
  const today = getTodayIST();
  const monthStart = `${today.slice(0, 7)}-01`;

  const [reportType, setReportType] = useState("daily-booking");
  const [startDate, setStartDate] = useState(monthStart);
  const [endDate, setEndDate] = useState(today);
  const [paymentStatus, setPaymentStatus] = useState("");

  const query = useQuery<Record<string, unknown>>({
    queryKey: ["report", reportType, startDate, endDate, paymentStatus],
    queryFn: () => {
      const qs = new URLSearchParams({ startDate, endDate });
      if (paymentStatus) qs.set("paymentStatus", paymentStatus);
      return apiFetch(`/api/reports/${reportType}?${qs.toString()}`);
    }
  });

  const activeLabel = REPORT_TYPES.find((r) => r.id === reportType)?.label || reportType;

  const normalizedTable = useMemo(() => {
    const data = query.data;
    if (!data) return { columns: [] as string[], rows: [] as Array<Array<string | number>> };

    if (reportType === "income-vs-expense") {
      const inc = (data.incomeBreakdown as Array<Record<string, unknown>>) || [];
      const exp = (data.expenseBreakdown as Array<Record<string, unknown>>) || [];
      const summary = (data.summary as Record<string, number>) || {};
      const rows: Array<Array<string | number>> = [
        ...inc.map((r) => ["Income", String(r.category), formatINR(Number(r.total_paise), true)]),
        ...exp.map((r) => ["Expense", String(r.category), formatINR(Number(r.total_paise), true)]),
        ["TOTAL INCOME", "", formatINR(Number(summary.totalIncomePaise || 0), true)],
        ["TOTAL EXPENSE", "", formatINR(Number(summary.totalExpensePaise || 0), true)],
        ["NET SURPLUS", "", formatINR(Number(summary.netSurplusPaise || 0), true)]
      ];
      return { columns: ["Type", "Category", "Amount (INR)"], rows };
    }

    const rawRows = (data.rows as Array<Record<string, unknown>>) || [];
    if (rawRows.length === 0) return { columns: [], rows: [] };
    const keys = Object.keys(rawRows[0]).filter((k) => k !== "id");
    const columns = keys.map((k) => k.replace(/_/g, " ").toUpperCase());
    const rows = rawRows.map((row) =>
      keys.map((k) => {
        const val = row[k];
        if (val === null || val === undefined) return "-";
        if (k.endsWith("_paise")) return formatINR(Number(val), true);
        if (k.endsWith("_date") || k === "return_date") return formatDateDDMMYYYY(String(val));
        return String(val);
      })
    );
    return { columns, rows };
  }, [query.data, reportType]);

  return (
    <div className="space-y-5">
      <PageHeader
        title={t("nav.reports")}
        subtitle="16 Ledger-reconciled financial and operational reports"
        actions={
          <div className="no-print flex flex-wrap gap-2">
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#541C2B] px-3 py-2 text-xs font-semibold text-[#541C2B] dark:border-[#C8A45D] dark:text-[#E6CE9A]"
            >
              <Printer className="h-4 w-4" /> {t("common.print")}
            </button>
            <button
              disabled={normalizedTable.rows.length === 0}
              onClick={() =>
                exportReportPdf({
                  title: activeLabel,
                  subtitle: `Period: ${formatDateDDMMYYYY(startDate)} to ${formatDateDDMMYYYY(endDate)}`,
                  columns: normalizedTable.columns,
                  rows: normalizedTable.rows,
                  filename: `pma-${reportType}-${today}`
                })
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#541C2B] px-3 py-2 text-xs font-semibold text-[#FFF8E9] disabled:opacity-40"
            >
              <Download className="h-4 w-4" /> {t("common.exportPdf")}
            </button>
            <button
              disabled={normalizedTable.rows.length === 0}
              onClick={() =>
                downloadExcelReport({
                  sheetName: reportType,
                  title: activeLabel,
                  columns: normalizedTable.columns,
                  rows: normalizedTable.rows,
                  filename: `pma-${reportType}-${today}`
                })
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-40"
            >
              <FileSpreadsheet className="h-4 w-4" /> {t("common.exportExcel")}
            </button>
          </div>
        }
      />

      {/* Filter Controls */}
      <div className="no-print grid grid-cols-1 gap-3 rounded-2xl border border-[#C8A45D]/40 bg-white p-4 shadow-sm sm:grid-cols-4 dark:bg-[#23191E]">
        <div>
          <label className="mb-1 block text-xs font-semibold">Report Type</label>
          <select
            value={reportType}
            onChange={(e) => setReportType(e.target.value)}
            className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
          >
            {REPORT_TYPES.map((r) => (
              <option key={r.id} value={r.id}>{r.label}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold">Start Date</label>
          <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]" />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold">End Date</label>
          <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]" />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold">Payment Status Filter</label>
          <select value={paymentStatus} onChange={(e) => setPaymentStatus(e.target.value)} className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]">
            <option value="">All Statuses</option>
            <option value="unpaid">Unpaid</option>
            <option value="advance_paid">Advance Paid</option>
            <option value="partially_paid">Partially Paid</option>
            <option value="fully_paid">Fully Paid</option>
          </select>
        </div>
      </div>

      {query.error && <ErrorBanner message={(query.error as Error).message} />}

      {query.isLoading ? (
        <LoadingState />
      ) : normalizedTable.rows.length === 0 ? (
        <div className="rounded-2xl border border-[#C8A45D]/40 bg-white p-12 text-center text-sm text-stone-500 dark:bg-[#23191E]">
          {t("common.noData")}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-[#C8A45D]/40 bg-white shadow-sm dark:bg-[#23191E]">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b bg-[#541C2B] text-[#FFF8E9]">
                {normalizedTable.columns.map((c) => (
                  <th key={c} className="p-3 whitespace-nowrap">{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {normalizedTable.rows.map((row, idx) => (
                <tr key={idx} className="border-b border-stone-100 dark:border-stone-800">
                  {row.map((cell, ci) => (
                    <td key={ci} className="p-3 whitespace-nowrap">{String(cell)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
