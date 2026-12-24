import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  Plus,
  Calendar,
  List,
  Search,
  IndianRupee,
  FileText,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  XCircle
} from "lucide-react";
import { apiFetch } from "../lib/api";
import {
  calculateBookingFinancials,
  formatDateDDMMYYYY,
  formatINR,
  getTodayIST,
  paiseToRupees,
  rupeesToPaise
} from "../../shared/calculations";
import {
  ConfirmDialog,
  ErrorBanner,
  LoadingState,
  Modal,
  PageHeader,
  ReceiptPreviewModal,
  type ReceiptRecord,
  StatusBadge,
  SuccessBanner
} from "../components/ui/CommonUi";
import { useAuth } from "../context/AuthContext";

export function BookingsPage() {
  const { t, i18n } = useTranslation();
  const { hasPermission } = useAuth();
  const canManage = hasPermission("bookings.manage");
  const canPay = hasPermission("payments.manage");
  const qc = useQueryClient();

  const [viewMode, setViewMode] = useState<"list" | "calendar">("list");
  const [calendarScale, setCalendarScale] = useState<"month" | "week" | "day">("month");
  const [calendarCursor, setCalendarCursor] = useState(() => getTodayIST());
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [paymentStatusFilter, setPaymentStatusFilter] = useState("");
  const [page, setPage] = useState(1);

  const [createOpen, setCreateOpen] = useState(false);
  const [paymentTarget, setPaymentTarget] = useState<Record<string, unknown> | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<ReceiptRecord | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    id: string;
    nextStatus: "confirmed" | "completed" | "cancelled";
    code: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const today = getTodayIST();
  const [form, setForm] = useState({
    mandabamId: "",
    location: "",
    customerName: "",
    contactNumber: "",
    bookingDate: today,
    functionDate: today,
    functionSlot: "full_day" as "full_day" | "morning" | "evening",
    functionTypeId: "",
    discountRupees: "0",
    manualAdjustmentRupees: "0",
    paymentOption: "cash",
    advanceRupees: "0",
    transactionRef: "",
    bookingStatus: "confirmed" as "pending" | "confirmed",
    notes: ""
  });

  const [payForm, setPayForm] = useState({
    amountRupees: "",
    paymentDate: today,
    paymentMode: "cash",
    transactionRef: "",
    notes: ""
  });

  const settingsQuery = useQuery<{ mandabams: Array<{ id: string; name_en: string; name_ta: string }> }>({
    queryKey: ["admin-settings"],
    queryFn: () => apiFetch("/api/admin/settings")
  });

  const ratesQuery = useQuery<{
    data: Array<{ id: string; name_en: string; name_ta: string; base_rate_paise: string; is_active: boolean }>;
  }>({
    queryKey: ["function-rates-active"],
    queryFn: () => apiFetch("/api/function-rates?activeOnly=true")
  });

  const bookingsQuery = useQuery<{
    data: Array<Record<string, unknown>>;
    pagination: { page: number; limit: number; total: number };
  }>({
    queryKey: ["bookings", search, statusFilter, paymentStatusFilter, page],
    queryFn: () => {
      const qs = new URLSearchParams({
        page: String(page),
        limit: "15"
      });
      if (search) qs.set("search", search);
      if (statusFilter) qs.set("status", statusFilter);
      if (paymentStatusFilter) qs.set("paymentStatus", paymentStatusFilter);
      return apiFetch(`/api/bookings?${qs.toString()}`);
    }
  });

  const calendarQuery = useQuery<{
    bookings: Array<Record<string, unknown>>;
    blockedEvents: Array<Record<string, unknown>>;
  }>({
    queryKey: ["bookings-calendar", calendarCursor.slice(0, 7)],
    enabled: viewMode === "calendar",
    queryFn: () => {
      const monthPrefix = calendarCursor.slice(0, 7);
      return apiFetch(`/api/bookings/calendar?startDate=${monthPrefix}-01&endDate=${monthPrefix}-31`);
    }
  });

  const selectedFn = useMemo(
    () => (ratesQuery.data?.data || []).find((f) => f.id === form.functionTypeId),
    [ratesQuery.data, form.functionTypeId]
  );

  const liveCalc = useMemo(() => {
    const ratePaise = selectedFn ? Number(selectedFn.base_rate_paise) : 0;
    return calculateBookingFinancials({
      ratePaise,
      discountPaise: rupeesToPaise(form.discountRupees || "0"),
      manualAdjustmentPaise: rupeesToPaise(form.manualAdjustmentRupees || "0"),
      totalPaidPaise: rupeesToPaise(form.advanceRupees || "0"),
      advancePaidPaise: rupeesToPaise(form.advanceRupees || "0")
    });
  }, [selectedFn, form.discountRupees, form.manualAdjustmentRupees, form.advanceRupees]);

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ data: Record<string, unknown>; receipt: ReceiptRecord }>("/api/bookings", {
        method: "POST",
        body: JSON.stringify({
          mandabamId: form.mandabamId || undefined,
          location: form.location,
          customerName: form.customerName,
          contactNumber: form.contactNumber,
          bookingDate: form.bookingDate,
          functionDate: form.functionDate,
          functionSlot: form.functionSlot,
          functionTypeId: form.functionTypeId,
          discountPaise: rupeesToPaise(form.discountRupees || "0"),
          manualAdjustmentPaise: rupeesToPaise(form.manualAdjustmentRupees || "0"),
          paymentOption: form.paymentOption,
          advanceAmountPaise: rupeesToPaise(form.advanceRupees || "0"),
          transactionRef: form.transactionRef || undefined,
          idempotencyKey: `bk-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          bookingStatus: form.bookingStatus,
          notes: form.notes,
          language: i18n.language === "ta" ? "ta" : "en"
        })
      }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["bookings"] });
      qc.invalidateQueries({ queryKey: ["bookings-calendar"] });
      qc.invalidateQueries({ queryKey: ["dashboard-summary"] });
      setCreateOpen(false);
      setSuccess(`Booking ${String(res.data.booking_code)} created successfully.`);
      if (res.receipt) setReceiptPreview(res.receipt);
    },
    onError: (err) => setError((err as Error).message)
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, bookingStatus }: { id: string; bookingStatus: string }) =>
      apiFetch(`/api/bookings/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ bookingStatus })
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["bookings"] });
      qc.invalidateQueries({ queryKey: ["bookings-calendar"] });
      qc.invalidateQueries({ queryKey: ["dashboard-summary"] });
      setConfirmAction(null);
      setSuccess("Booking status updated.");
    },
    onError: (err) => {
      setConfirmAction(null);
      setError((err as Error).message);
    }
  });

  const paymentMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ data: { receipt: ReceiptRecord } }>(`/api/bookings/${paymentTarget!.id}/payments`, {
        method: "POST",
        body: JSON.stringify({
          amountPaise: rupeesToPaise(payForm.amountRupees),
          paymentDate: payForm.paymentDate,
          paymentMode: payForm.paymentMode,
          transactionRef: payForm.transactionRef || undefined,
          idempotencyKey: `bpay-${paymentTarget!.id}-${Date.now()}`,
          notes: payForm.notes,
          language: i18n.language === "ta" ? "ta" : "en"
        })
      }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["bookings"] });
      qc.invalidateQueries({ queryKey: ["dashboard-summary"] });
      setPaymentTarget(null);
      setSuccess("Booking payment recorded and posted to financial ledger.");
      if (res.data?.receipt) setReceiptPreview(res.data.receipt);
    },
    onError: (err) => setError((err as Error).message)
  });

  async function openLatestReceipt(bookingId: string) {
    try {
      const detail = await apiFetch<{ receipts: ReceiptRecord[] }>(`/api/bookings/${bookingId}`);
      if (detail.receipts?.[0]) {
        setReceiptPreview(detail.receipts[0]);
      } else {
        setError("No receipt generated for this booking yet.");
      }
    } catch (err) {
      setError((err as Error).message);
    }
  }

  // Calendar grid dates for current month / week / day
  const calendarDays = useMemo(() => {
    const [y, m, d] = calendarCursor.split("-").map(Number);
    if (calendarScale === "day") {
      return [calendarCursor];
    }
    if (calendarScale === "week") {
      const base = new Date(Date.UTC(y, m - 1, d));
      const dayOfWeek = base.getUTCDay();
      const start = new Date(base);
      start.setUTCDate(base.getUTCDate() - dayOfWeek);
      return Array.from({ length: 7 }, (_, i) => {
        const cur = new Date(start);
        cur.setUTCDate(start.getUTCDate() + i);
        return cur.toISOString().slice(0, 10);
      });
    }
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return Array.from({ length: daysInMonth }, (_, i) => {
      const dayStr = String(i + 1).padStart(2, "0");
      return `${y}-${String(m).padStart(2, "0")}-${dayStr}`;
    });
  }, [calendarCursor, calendarScale]);

  function getDayStatus(dateStr: string) {
    const blocked = (calendarQuery.data?.blockedEvents || []).find((ev) => {
      const s = String(ev.event_date).slice(0, 10);
      const e = String(ev.end_date || ev.event_date).slice(0, 10);
      return dateStr >= s && dateStr <= e;
    });
    if (blocked) return { color: "bg-stone-300 text-stone-800 border-stone-400", label: t("booking.blocked"), info: String(blocked.title_en) };

    const confirmed = (calendarQuery.data?.bookings || []).find(
      (b) => String(b.function_date).slice(0, 10) === dateStr && b.booking_status === "confirmed"
    );
    if (confirmed) return { color: "bg-rose-100 text-rose-900 border-rose-400", label: t("booking.confirmed"), info: `${confirmed.customer_name} (${confirmed.booking_code})` };

    const pending = (calendarQuery.data?.bookings || []).find(
      (b) => String(b.function_date).slice(0, 10) === dateStr && b.booking_status === "pending"
    );
    if (pending) return { color: "bg-amber-100 text-amber-900 border-amber-400", label: t("booking.pending"), info: `${pending.customer_name} (${pending.booking_code})` };

    return { color: "bg-emerald-50 text-emerald-900 border-emerald-300", label: t("booking.available"), info: "" };
  }

  return (
    <div>
      <PageHeader
        title={t("nav.bookings")}
        subtitle="Mandabam bookings, advance tracking & availability calendar"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-[#C8A45D] bg-white p-0.5 dark:bg-[#23191E]">
              <button
                onClick={() => setViewMode("list")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  viewMode === "list" ? "bg-[#541C2B] text-[#FFF8E9]" : ""
                }`}
              >
                <List className="h-3.5 w-3.5" /> {t("booking.listView")}
              </button>
              <button
                onClick={() => setViewMode("calendar")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  viewMode === "calendar" ? "bg-[#541C2B] text-[#FFF8E9]" : ""
                }`}
              >
                <Calendar className="h-3.5 w-3.5" /> {t("booking.calendarView")}
              </button>
            </div>
            {canManage && (
              <button
                onClick={() => setCreateOpen(true)}
                className="inline-flex items-center gap-2 rounded-xl bg-[#541C2B] px-4 py-2.5 text-sm font-semibold text-[#FFF8E9] shadow hover:bg-[#3D121E]"
              >
                <Plus className="h-4 w-4" />
                {t("booking.newBooking")}
              </button>
            )}
          </div>
        }
      />

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {viewMode === "calendar" ? (
        <div className="rounded-2xl border border-[#C8A45D]/40 bg-white p-4 shadow-sm dark:bg-[#23191E]">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
              <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-full bg-emerald-500" /> {t("booking.available")}</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-full bg-rose-600" /> {t("booking.confirmed")}</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-full bg-amber-500" /> {t("booking.pending")}</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-full bg-stone-500" /> {t("booking.blocked")}</span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={calendarCursor}
                onChange={(e) => setCalendarCursor(e.target.value)}
                className="rounded-lg border border-[#C8A45D]/50 px-2.5 py-1.5 text-xs dark:bg-[#2A1D23]"
              />
              {(["month", "week", "day"] as const).map((sc) => (
                <button
                  key={sc}
                  onClick={() => setCalendarScale(sc)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold capitalize ${
                    calendarScale === sc ? "bg-[#541C2B] text-white" : "border border-stone-300"
                  }`}
                >
                  {sc}
                </button>
              ))}
            </div>
          </div>

          <div
            className={`grid gap-2.5 ${
              calendarScale === "day"
                ? "grid-cols-1"
                : "grid-cols-2 sm:grid-cols-4 md:grid-cols-7"
            }`}
          >
            {calendarDays.map((day) => {
              const info = getDayStatus(day);
              return (
                <div
                  key={day}
                  className={`min-h-24 rounded-xl border p-2.5 text-xs ${info.color}`}
                >
                  <div className="flex items-center justify-between font-bold">
                    <span>{formatDateDDMMYYYY(day)}</span>
                  </div>
                  <div className="mt-1 font-semibold">{info.label}</div>
                  {info.info && <div className="mt-1 text-[11px] leading-tight">{info.info}</div>}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <>
          {/* Search & Filters */}
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-56">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-stone-400" />
              <input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search by customer, mobile, booking ID, function..."
                className="w-full rounded-xl border border-[#C8A45D]/50 bg-white py-2 pl-9 pr-3 text-sm dark:bg-[#23191E]"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-xl border border-[#C8A45D]/50 bg-white px-3 py-2 text-sm dark:bg-[#23191E]"
            >
              <option value="">All Booking Statuses</option>
              <option value="pending">Pending</option>
              <option value="confirmed">Confirmed</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </select>
            <select
              value={paymentStatusFilter}
              onChange={(e) => {
                setPaymentStatusFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-xl border border-[#C8A45D]/50 bg-white px-3 py-2 text-sm dark:bg-[#23191E]"
            >
              <option value="">All Payment Statuses</option>
              <option value="unpaid">Unpaid</option>
              <option value="advance_paid">Advance Paid</option>
              <option value="partially_paid">Partially Paid</option>
              <option value="fully_paid">Fully Paid</option>
            </select>
          </div>

          {bookingsQuery.isLoading ? (
            <LoadingState />
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-[#C8A45D]/40 bg-white shadow-sm dark:bg-[#23191E]">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-[#C8A45D]/30 bg-[#541C2B] text-xs uppercase text-[#FFF8E9]">
                    <th className="p-3">Booking ID</th>
                    <th className="p-3">Customer</th>
                    <th className="p-3">Function & Date</th>
                    <th className="p-3 text-right">Final Amt</th>
                    <th className="p-3 text-right">Paid</th>
                    <th className="p-3 text-right">Balance</th>
                    <th className="p-3">Status</th>
                    <th className="p-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {(bookingsQuery.data?.data || []).length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-8 text-center text-stone-500">
                        {t("common.noData")}
                      </td>
                    </tr>
                  ) : (
                    (bookingsQuery.data?.data || []).map((b) => (
                      <tr key={String(b.id)} className="border-b border-stone-100 hover:bg-[#FFF8E9]/40 dark:border-stone-800">
                        <td className="p-3 font-mono text-xs font-bold">{String(b.booking_code)}</td>
                        <td className="p-3">
                          <div className="font-semibold">{String(b.customer_name)}</div>
                          <div className="text-xs text-stone-500">{String(b.contact_number)}</div>
                        </td>
                        <td className="p-3">
                          <div className="font-medium">{String(b.function_type_name_snapshot)}</div>
                          <div className="text-xs font-semibold text-[#541C2B] dark:text-[#E6CE9A]">
                            {formatDateDDMMYYYY(String(b.function_date))}
                          </div>
                        </td>
                        <td className="p-3 text-right font-semibold">
                          {formatINR(Number(b.final_amount_paise))}
                        </td>
                        <td className="p-3 text-right text-emerald-700 dark:text-emerald-300 font-semibold">
                          {formatINR(Number(b.total_paid_paise))}
                        </td>
                        <td className="p-3 text-right text-rose-700 dark:text-rose-300 font-bold">
                          {formatINR(Number(b.remaining_balance_paise))}
                        </td>
                        <td className="p-3 space-y-1">
                          <div><StatusBadge status={String(b.booking_status)} /></div>
                          <div><StatusBadge status={String(b.payment_status)} /></div>
                        </td>
                        <td className="p-3 text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            <button
                              onClick={() => openLatestReceipt(String(b.id))}
                              className="rounded-lg border border-stone-300 p-1.5 hover:bg-stone-100 dark:border-stone-700"
                              title={t("common.downloadReceipt")}
                            >
                              <FileText className="h-3.5 w-3.5" />
                            </button>
                            {canPay && Number(b.remaining_balance_paise) > 0 && b.booking_status !== "cancelled" && (
                              <button
                                onClick={() => {
                                  setPaymentTarget(b);
                                  setPayForm({
                                    amountRupees: String(paiseToRupees(Number(b.remaining_balance_paise))),
                                    paymentDate: today,
                                    paymentMode: "cash",
                                    transactionRef: "",
                                    notes: ""
                                  });
                                }}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800"
                              >
                                <IndianRupee className="h-3 w-3" /> Pay
                              </button>
                            )}
                            {canManage && b.booking_status === "pending" && (
                              <button
                                onClick={() =>
                                  setConfirmAction({
                                    id: String(b.id),
                                    nextStatus: "confirmed",
                                    code: String(b.booking_code)
                                  })
                                }
                                className="rounded-lg bg-[#541C2B] px-2.5 py-1 text-xs font-semibold text-white"
                              >
                                Confirm
                              </button>
                            )}
                            {canManage && b.booking_status === "confirmed" && (
                              <button
                                onClick={() =>
                                  setConfirmAction({
                                    id: String(b.id),
                                    nextStatus: "completed",
                                    code: String(b.booking_code)
                                  })
                                }
                                className="rounded-lg border border-emerald-600 p-1.5 text-emerald-700 hover:bg-emerald-50"
                                title="Mark Completed"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {canManage && (b.booking_status === "pending" || b.booking_status === "confirmed") && (
                              <button
                                onClick={() =>
                                  setConfirmAction({
                                    id: String(b.id),
                                    nextStatus: "cancelled",
                                    code: String(b.booking_code)
                                  })
                                }
                                className="rounded-lg border border-rose-500 p-1.5 text-rose-700 hover:bg-rose-50"
                                title="Cancel Booking"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>

              {/* Pagination */}
              <div className="flex items-center justify-between border-t border-[#C8A45D]/30 px-4 py-3 text-xs">
                <span>
                  {t("common.page")} {page} • Total {bookingsQuery.data?.pagination?.total ?? 0}
                </span>
                <div className="flex gap-2">
                  <button
                    disabled={page <= 1}
                    onClick={() => setPage((p) => p - 1)}
                    className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 disabled:opacity-40"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" /> {t("common.previous")}
                  </button>
                  <button
                    disabled={page * 15 >= (bookingsQuery.data?.pagination?.total ?? 0)}
                    onClick={() => setPage((p) => p + 1)}
                    className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 disabled:opacity-40"
                  >
                    {t("common.next")} <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* New Booking Modal */}
      <Modal open={createOpen} title={t("booking.newBooking")} onClose={() => setCreateOpen(false)} maxWidth="max-w-3xl">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold">{t("booking.mandabam")}</label>
              <select
                value={form.mandabamId}
                onChange={(e) => setForm({ ...form, mandabamId: e.target.value })}
                className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
              >
                {(settingsQuery.data?.mandabams || []).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name_en} ({m.name_ta})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">{t("booking.location")}</label>
              <input
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                placeholder="Village / Town"
                className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">{t("booking.customerName")}*</label>
              <input
                required
                value={form.customerName}
                onChange={(e) => setForm({ ...form, customerName: e.target.value })}
                className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">{t("booking.contactNumber")}*</label>
              <input
                required
                value={form.contactNumber}
                onChange={(e) => setForm({ ...form, contactNumber: e.target.value })}
                className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">{t("booking.bookingDate")}*</label>
              <input
                type="date"
                required
                value={form.bookingDate}
                onChange={(e) => setForm({ ...form, bookingDate: e.target.value })}
                className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">{t("booking.functionDate")}*</label>
              <input
                type="date"
                required
                value={form.functionDate}
                onChange={(e) => setForm({ ...form, functionDate: e.target.value })}
                className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">{t("booking.functionType")}*</label>
              <select
                required
                value={form.functionTypeId}
                onChange={(e) => setForm({ ...form, functionTypeId: e.target.value })}
                className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
              >
                <option value="">-- Select Function Type --</option>
                {(ratesQuery.data?.data || []).map((fn) => (
                  <option key={fn.id} value={fn.id}>
                    {fn.name_en} / {fn.name_ta} — {formatINR(Number(fn.base_rate_paise))}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">{t("booking.bookingStatus")}</label>
              <select
                value={form.bookingStatus}
                onChange={(e) => setForm({ ...form, bookingStatus: e.target.value as "pending" | "confirmed" })}
                className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
              >
                <option value="confirmed">Confirmed</option>
                <option value="pending">Pending</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">{t("booking.discount")} (₹)</label>
              <input
                type="number"
                min={0}
                value={form.discountRupees}
                onChange={(e) => setForm({ ...form, discountRupees: e.target.value })}
                className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">{t("booking.manualAdjustment")} (₹)</label>
              <input
                type="number"
                value={form.manualAdjustmentRupees}
                onChange={(e) => setForm({ ...form, manualAdjustmentRupees: e.target.value })}
                className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">{t("booking.paymentOption")}</label>
              <select
                value={form.paymentOption}
                onChange={(e) => setForm({ ...form, paymentOption: e.target.value })}
                className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
              >
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="card">Card</option>
                <option value="cheque">Cheque</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">{t("booking.advanceAmount")} (₹)</label>
              <input
                type="number"
                min={0}
                value={form.advanceRupees}
                onChange={(e) => setForm({ ...form, advanceRupees: e.target.value })}
                className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
              />
            </div>
          </div>

          {/* Live Financial Summary */}
          <div className="grid grid-cols-3 gap-3 rounded-xl border border-[#C8A45D] bg-[#FFF8E9] p-3 text-center text-xs dark:bg-[#2A1D23]">
            <div>
              <div className="text-stone-500">{t("booking.functionAmount")}</div>
              <div className="text-base font-bold">
                {formatINR(selectedFn ? Number(selectedFn.base_rate_paise) : 0)}
              </div>
            </div>
            <div>
              <div className="text-stone-500">{t("booking.finalAmount")}</div>
              <div className="text-base font-bold text-[#541C2B] dark:text-[#E6CE9A]">
                {formatINR(liveCalc.finalAmountPaise)}
              </div>
            </div>
            <div>
              <div className="text-stone-500">{t("booking.remainingBalance")}</div>
              <div className="text-base font-bold text-rose-700 dark:text-rose-300">
                {formatINR(liveCalc.remainingBalancePaise)}
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">{t("common.notes")}</label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="rounded-xl border px-4 py-2 text-sm">
              {t("common.cancel")}
            </button>
            <button
              type="submit"
              disabled={createMutation.isPending}
              className="rounded-xl bg-[#541C2B] px-5 py-2 text-sm font-semibold text-[#FFF8E9]"
            >
              {t("common.save")}
            </button>
          </div>
        </form>
      </Modal>

      {/* Collect Payment Modal */}
      <Modal
        open={Boolean(paymentTarget)}
        title={`Collect Booking Payment • ${String(paymentTarget?.booking_code || "")}`}
        onClose={() => setPaymentTarget(null)}
        maxWidth="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            paymentMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="rounded-xl bg-[#FFF8E9] p-3 text-xs dark:bg-[#2A1D23]">
            Balance Due:{" "}
            <strong className="text-rose-700">
              {formatINR(Number(paymentTarget?.remaining_balance_paise || 0))}
            </strong>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Amount (₹)*</label>
            <input
              type="number"
              required
              min={1}
              value={payForm.amountRupees}
              onChange={(e) => setPayForm({ ...payForm, amountRupees: e.target.value })}
              className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Payment Date</label>
            <input
              type="date"
              required
              value={payForm.paymentDate}
              onChange={(e) => setPayForm({ ...payForm, paymentDate: e.target.value })}
              className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Payment Mode</label>
            <select
              value={payForm.paymentMode}
              onChange={(e) => setPayForm({ ...payForm, paymentMode: e.target.value })}
              className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
            >
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              <option value="bank_transfer">Bank Transfer</option>
              <option value="card">Card</option>
              <option value="cheque">Cheque</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Transaction Ref (UPI/Bank)</label>
            <input
              value={payForm.transactionRef}
              onChange={(e) => setPayForm({ ...payForm, transactionRef: e.target.value })}
              className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setPaymentTarget(null)} className="rounded-xl border px-4 py-2 text-sm">
              Cancel
            </button>
            <button type="submit" disabled={paymentMutation.isPending} className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white">
              Record Payment
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmAction)}
        title={`Update Booking ${confirmAction?.code}`}
        message={`Are you sure you want to mark booking ${confirmAction?.code} as ${confirmAction?.nextStatus}?`}
        danger={confirmAction?.nextStatus === "cancelled"}
        onCancel={() => setConfirmAction(null)}
        onConfirm={() =>
          confirmAction &&
          statusMutation.mutate({ id: confirmAction.id, bookingStatus: confirmAction.nextStatus })
        }
      />

      <ReceiptPreviewModal receipt={receiptPreview} onClose={() => setReceiptPreview(null)} />
    </div>
  );
}
