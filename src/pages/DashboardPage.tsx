import React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
  Legend
} from "recharts";
import {
  CalendarCheck,
  Clock,
  CheckCircle2,
  IndianRupee,
  Landmark,
  Wallet,
  Package,
  AlertTriangle
} from "lucide-react";
import { apiFetch } from "../lib/api";
import type { DashboardSummary } from "../../shared/types";
import { formatDateDDMMYYYY, formatINR } from "../../shared/calculations";
import { ErrorBanner, LoadingState, PageHeader, StatCard, StatusBadge } from "../components/ui/CommonUi";

const PIE_COLORS = ["#541C2B", "#C8A45D", "#059669", "#D97706", "#2563EB", "#7C3AED"];

export function DashboardPage() {
  const { t } = useTranslation();

  const { data, isLoading, error } = useQuery<DashboardSummary>({
    queryKey: ["dashboard-summary"],
    queryFn: () => apiFetch<DashboardSummary>("/api/dashboard/summary")
  });

  if (isLoading) return <LoadingState text={t("common.loading")} />;
  if (error) return <ErrorBanner message={(error as Error).message} />;
  if (!data) return null;

  const { kpis } = data;

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("nav.dashboard")}
        subtitle={`${t("brand.title")} • ${t("brand.subtitle")}`}
      />

      {/* 14 Financial & Operational KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-7">
        <StatCard label={t("dashboard.totalBookings")} value={kpis.totalBookings} icon={<CalendarCheck className="h-4 w-4" />} />
        <StatCard label={t("dashboard.todaysBookings")} value={kpis.todaysBookings} accent="gold" />
        <StatCard label={t("dashboard.upcomingBookings")} value={kpis.upcomingBookings} accent="gold" />
        <StatCard label={t("dashboard.confirmedBookings")} value={kpis.confirmedBookings} accent="green" icon={<CheckCircle2 className="h-4 w-4" />} />
        <StatCard label={t("dashboard.pendingBookings")} value={kpis.pendingBookings} accent="amber" icon={<Clock className="h-4 w-4" />} />
        <StatCard label={t("dashboard.completedBookings")} value={kpis.completedBookings} accent="green" />
        <StatCard label={t("dashboard.todaysCollection")} value={formatINR(kpis.todaysCollectionPaise)} accent="green" icon={<IndianRupee className="h-4 w-4" />} />
        <StatCard label={t("dashboard.monthlyCollection")} value={formatINR(kpis.monthlyCollectionPaise)} accent="green" />
        <StatCard label={t("dashboard.outstandingBooking")} value={formatINR(kpis.outstandingBookingPaise)} accent="red" />
        <StatCard label={t("dashboard.vesselCollection")} value={formatINR(kpis.totalVesselRentalCollectionPaise)} accent="gold" />
        <StatCard label={t("dashboard.templeIncome")} value={formatINR(kpis.totalTempleIncomePaise)} accent="green" />
        <StatCard label={t("dashboard.totalExpenses")} value={formatINR(kpis.totalExpensesPaise)} accent="red" />
        <StatCard label={t("dashboard.cashInHand")} value={formatINR(kpis.cashInHandPaise)} accent="maroon" icon={<Wallet className="h-4 w-4" />} />
        <StatCard label={t("dashboard.bankBalance")} value={formatINR(kpis.bankBalancePaise)} accent="maroon" icon={<Landmark className="h-4 w-4" />} />
      </div>

      {/* Sections A, B, C: Charts */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* A. Booking Overview */}
        <div className="rounded-2xl border border-[#C8A45D]/35 bg-white p-4 shadow-sm dark:bg-[#23191E]">
          <h3 className="mb-3 text-sm font-bold text-[#541C2B] dark:text-[#E6CE9A]">
            {t("dashboard.bookingOverview")}
          </h3>
          <div className="h-60">
            {data.bookingStatusBreakdown.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={data.bookingStatusBreakdown}
                    dataKey="count"
                    nameKey="status"
                    cx="50%"
                    cy="50%"
                    outerRadius={75}
                    label
                  >
                    {data.bookingStatusBreakdown.map((_, idx) => (
                      <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center text-xs text-stone-500">
                {t("common.noData")}
              </div>
            )}
          </div>
        </div>

        {/* B. Income vs Expense Monthly Trend & Income Overview */}
        <div className="rounded-2xl border border-[#C8A45D]/35 bg-white p-4 shadow-sm dark:bg-[#23191E]">
          <h3 className="mb-3 text-sm font-bold text-[#541C2B] dark:text-[#E6CE9A]">
            {t("dashboard.incomeOverview")}
          </h3>
          <div className="h-60">
            {data.monthlyTrend.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={data.monthlyTrend.map((m) => ({
                    month: m.month,
                    Income: Math.round(m.incomePaise / 100),
                    Expense: Math.round(m.expensePaise / 100)
                  }))}
                >
                  <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                  <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(val: number) => `₹${val.toLocaleString("en-IN")}`} />
                  <Legend />
                  <Bar dataKey="Income" fill="#541C2B" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Expense" fill="#C8A45D" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center text-xs text-stone-500">
                {t("common.noData")}
              </div>
            )}
          </div>
        </div>

        {/* C. Expense Overview */}
        <div className="rounded-2xl border border-[#C8A45D]/35 bg-white p-4 shadow-sm dark:bg-[#23191E]">
          <h3 className="mb-3 text-sm font-bold text-[#541C2B] dark:text-[#E6CE9A]">
            {t("dashboard.expenseOverview")}
          </h3>
          <div className="space-y-2.5">
            {data.expenseByCategory.length === 0 ? (
              <div className="py-16 text-center text-xs text-stone-500">{t("common.noData")}</div>
            ) : (
              data.expenseByCategory.map((e) => (
                <div key={e.category} className="flex items-center justify-between border-b border-stone-100 pb-2 text-xs dark:border-stone-800">
                  <span className="font-medium">{e.category}</span>
                  <span className="font-bold text-rose-700 dark:text-rose-300">
                    {formatINR(e.amountPaise)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Sections D & E: Recent Payments & Recent Bookings */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="rounded-2xl border border-[#C8A45D]/35 bg-white p-4 shadow-sm dark:bg-[#23191E]">
          <h3 className="mb-3 text-sm font-bold text-[#541C2B] dark:text-[#E6CE9A]">
            {t("dashboard.recentPayments")}
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#C8A45D]/30 text-stone-500">
                  <th className="py-2">Date</th>
                  <th className="py-2">Description</th>
                  <th className="py-2">Mode</th>
                  <th className="py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {data.recentPayments.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-stone-500">{t("common.noData")}</td>
                  </tr>
                ) : (
                  data.recentPayments.map((p) => (
                    <tr key={String(p.id)} className="border-b border-stone-100 dark:border-stone-800">
                      <td className="py-2 whitespace-nowrap">{formatDateDDMMYYYY(String(p.txn_date))}</td>
                      <td className="py-2">{String(p.description)}</td>
                      <td className="py-2 uppercase">{String(p.payment_mode)}</td>
                      <td className="py-2 text-right font-semibold text-emerald-700 dark:text-emerald-300">
                        {formatINR(Number(p.amount_paise))}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-2xl border border-[#C8A45D]/35 bg-white p-4 shadow-sm dark:bg-[#23191E]">
          <h3 className="mb-3 text-sm font-bold text-[#541C2B] dark:text-[#E6CE9A]">
            {t("dashboard.recentBookings")}
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#C8A45D]/30 text-stone-500">
                  <th className="py-2">ID</th>
                  <th className="py-2">Customer</th>
                  <th className="py-2">Function Date</th>
                  <th className="py-2">Status</th>
                  <th className="py-2 text-right">Balance</th>
                </tr>
              </thead>
              <tbody>
                {data.recentBookings.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-stone-500">{t("common.noData")}</td>
                  </tr>
                ) : (
                  data.recentBookings.map((b) => (
                    <tr key={String(b.id)} className="border-b border-stone-100 dark:border-stone-800">
                      <td className="py-2 font-mono font-semibold">{String(b.booking_code)}</td>
                      <td className="py-2">{String(b.customer_name)}</td>
                      <td className="py-2 whitespace-nowrap">{formatDateDDMMYYYY(String(b.function_date))}</td>
                      <td className="py-2"><StatusBadge status={String(b.booking_status)} /></td>
                      <td className="py-2 text-right font-semibold">
                        {formatINR(Number(b.remaining_balance_paise))}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Sections F, G, H: Upcoming Functions, Vessel Availability, Outstanding Payments */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="rounded-2xl border border-[#C8A45D]/35 bg-white p-4 shadow-sm dark:bg-[#23191E]">
          <h3 className="mb-3 text-sm font-bold text-[#541C2B] dark:text-[#E6CE9A]">
            {t("dashboard.upcomingFunctions")}
          </h3>
          <div className="space-y-2.5 text-xs">
            {data.upcomingFunctions.length === 0 ? (
              <div className="py-8 text-center text-stone-500">{t("common.noData")}</div>
            ) : (
              data.upcomingFunctions.map((f) => (
                <div key={String(f.id)} className="rounded-xl border border-[#C8A45D]/30 bg-[#FFF8E9]/60 p-3 dark:bg-[#2A1D23]">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#541C2B] dark:text-[#E6CE9A]">
                      {formatDateDDMMYYYY(String(f.function_date))}
                    </span>
                    <StatusBadge status={String(f.booking_status)} />
                  </div>
                  <div className="mt-1 font-semibold">{String(f.customer_name)} ({String(f.contact_number)})</div>
                  <div className="text-stone-600 dark:text-stone-300">{String(f.function_type_name_snapshot)}</div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-[#C8A45D]/35 bg-white p-4 shadow-sm dark:bg-[#23191E]">
          <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-[#541C2B] dark:text-[#E6CE9A]">
            <Package className="h-4 w-4" />
            {t("dashboard.vesselAvailability")}
          </h3>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-xl bg-[#FFF8E9] p-3 dark:bg-[#2A1D23]">
              <div className="text-stone-500">Total Vessel Types</div>
              <div className="mt-1 text-xl font-bold">{data.vesselSummary.totalTypes}</div>
            </div>
            <div className="rounded-xl bg-emerald-50 p-3 dark:bg-emerald-950/40">
              <div className="text-emerald-700 dark:text-emerald-300">Available Qty</div>
              <div className="mt-1 text-xl font-bold text-emerald-800 dark:text-emerald-200">
                {data.vesselSummary.totalAvailableStock}
              </div>
            </div>
            <div className="rounded-xl bg-amber-50 p-3 dark:bg-amber-950/40">
              <div className="text-amber-700 dark:text-amber-300">Currently Issued</div>
              <div className="mt-1 text-xl font-bold text-amber-800 dark:text-amber-200">
                {data.vesselSummary.currentlyIssuedQty}
              </div>
            </div>
            <div className="rounded-xl bg-rose-50 p-3 dark:bg-rose-950/40">
              <div className="text-rose-700 dark:text-rose-300">Damaged / Missing</div>
              <div className="mt-1 text-xl font-bold text-rose-800 dark:text-rose-200">
                {data.vesselSummary.totalDamagedStock} / {data.vesselSummary.totalMissingStock}
              </div>
            </div>
          </div>
          {data.vesselSummary.unconfiguredRateCount > 0 && (
            <div className="mt-3 flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{data.vesselSummary.unconfiguredRateCount} vessel(s) require daily rental rate configuration.</span>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-[#C8A45D]/35 bg-white p-4 shadow-sm dark:bg-[#23191E]">
          <h3 className="mb-3 text-sm font-bold text-[#541C2B] dark:text-[#E6CE9A]">
            {t("dashboard.outstandingPayments")}
          </h3>
          <div className="space-y-2 text-xs">
            {data.outstandingPayments.length === 0 ? (
              <div className="py-8 text-center text-stone-500">All accounts settled</div>
            ) : (
              data.outstandingPayments.map((o) => (
                <div key={`${o.source_type}-${o.id}`} className="flex items-center justify-between border-b border-stone-100 pb-2 dark:border-stone-800">
                  <div>
                    <div className="font-semibold">{String(o.customer_name)}</div>
                    <div className="text-[11px] text-stone-500">
                      {String(o.ref_code)} • {formatDateDDMMYYYY(String(o.ref_date))}
                    </div>
                  </div>
                  <span className="font-bold text-rose-700 dark:text-rose-300">
                    {formatINR(Number(o.balance_paise))}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
