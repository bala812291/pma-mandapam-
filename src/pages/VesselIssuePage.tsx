import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Plus, Trash2, PackageMinus } from "lucide-react";
import { apiFetch } from "../lib/api";
import {
  calculateRentalDays,
  calculateVesselItemRental,
  formatINR,
  getTodayIST,
  rupeesToPaise
} from "../../shared/calculations";
import type { RentalDayMode } from "../../shared/types";
import {
  ErrorBanner,
  LoadingState,
  PageHeader,
  ReceiptPreviewModal,
  type ReceiptRecord,
  SuccessBanner
} from "../components/ui/CommonUi";

interface VesselOption {
  id: string;
  vessel_code: string;
  name_ta: string;
  name_en: string | null;
  available_stock: number;
  daily_rate_paise: string | null;
  rate_configured: boolean;
}

export function VesselIssuePage() {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const today = getTodayIST();

  const [customerName, setCustomerName] = useState("");
  const [contactNumber, setContactNumber] = useState("");
  const [location, setLocation] = useState("");
  const [bookingId, setBookingId] = useState("");
  const [issueDate, setIssueDate] = useState(today);
  const [expectedReturnDate, setExpectedReturnDate] = useState(today);
  const [advanceRupees, setAdvanceRupees] = useState("0");
  const [paymentMode, setPaymentMode] = useState("cash");
  const [transactionRef, setTransactionRef] = useState("");
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState<Array<{ vesselId: string; issuedQty: number }>>([
    { vesselId: "", issuedQty: 1 }
  ]);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<ReceiptRecord | null>(null);

  const vesselsQuery = useQuery<{ data: VesselOption[] }>({
    queryKey: ["vessels-active"],
    queryFn: () => apiFetch("/api/vessels?activeOnly=true")
  });

  const bookingsQuery = useQuery<{ data: Array<{ id: string; booking_code: string; customer_name: string }> }>({
    queryKey: ["bookings-for-issue"],
    queryFn: () => apiFetch("/api/bookings?limit=100")
  });

  const settingsQuery = useQuery<{ settings: { rental_day_rule?: { mode?: RentalDayMode } } }>({
    queryKey: ["admin-settings"],
    queryFn: () => apiFetch("/api/admin/settings")
  });

  const rentalMode: RentalDayMode =
    settingsQuery.data?.settings?.rental_day_rule?.mode || "inclusive";

  const rentalDays = useMemo(() => {
    try {
      return calculateRentalDays(issueDate, expectedReturnDate, rentalMode);
    } catch {
      return 0;
    }
  }, [issueDate, expectedReturnDate, rentalMode]);

  const vesselMap = useMemo(() => {
    const m = new Map<string, VesselOption>();
    for (const v of vesselsQuery.data?.data || []) m.set(v.id, v);
    return m;
  }, [vesselsQuery.data]);

  const lineSummaries = useMemo(() => {
    return items.map((it) => {
      const v = vesselMap.get(it.vesselId);
      const ratePaise = v?.daily_rate_paise ? Number(v.daily_rate_paise) : 0;
      const totalPaise =
        v && v.rate_configured && rentalDays > 0 && it.issuedQty > 0
          ? calculateVesselItemRental(it.issuedQty, ratePaise, rentalDays)
          : 0;
      return { ...it, vessel: v, ratePaise, totalPaise };
    });
  }, [items, vesselMap, rentalDays]);

  const grandTotalPaise = lineSummaries.reduce((sum, l) => sum + l.totalPaise, 0);
  const advancePaise = rupeesToPaise(advanceRupees || "0");
  const balancePaise = Math.max(0, grandTotalPaise - advancePaise);

  const submitMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ data: Record<string, unknown>; receipt: ReceiptRecord }>("/api/vessel-issues", {
        method: "POST",
        body: JSON.stringify({
          customerName,
          contactNumber,
          location,
          bookingId: bookingId || null,
          issueDate,
          expectedReturnDate,
          advancePaymentPaise: advancePaise,
          paymentMode,
          transactionRef: transactionRef || undefined,
          idempotencyKey: `vi-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          notes,
          language: i18n.language === "ta" ? "ta" : "en",
          items: items.filter((i) => i.vesselId && i.issuedQty > 0)
        })
      }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["vessels"] });
      qc.invalidateQueries({ queryKey: ["vessels-active"] });
      qc.invalidateQueries({ queryKey: ["vessel-issues"] });
      qc.invalidateQueries({ queryKey: ["dashboard-summary"] });
      setSuccess(`Vessel issue ${String(res.data.issue_code)} confirmed!`);
      if (res.receipt) setReceipt(res.receipt);
      setCustomerName("");
      setContactNumber("");
      setLocation("");
      setAdvanceRupees("0");
      setNotes("");
      setItems([{ vesselId: "", issuedQty: 1 }]);
    },
    onError: (err) => setError((err as Error).message)
  });

  if (vesselsQuery.isLoading) return <LoadingState />;

  return (
    <div className="space-y-5">
      <PageHeader
        title={t("vesselIssue.title")}
        subtitle={`${t("vessels.perDayRule")} (${rentalMode === "inclusive" ? "Inclusive Day Count" : "Difference Day Count"})`}
      />

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitMutation.mutate();
        }}
        className="space-y-5 rounded-2xl border border-[#C8A45D]/40 bg-white p-5 shadow-sm dark:bg-[#23191E]"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold">{t("booking.customerName")}*</label>
            <input
              required
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">{t("booking.contactNumber")}*</label>
            <input
              required
              value={contactNumber}
              onChange={(e) => setContactNumber(e.target.value)}
              className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">{t("booking.location")}</label>
            <input
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">{t("vesselIssue.relatedBooking")}</label>
            <select
              value={bookingId}
              onChange={(e) => setBookingId(e.target.value)}
              className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
            >
              <option value="">-- Standalone / None --</option>
              {(bookingsQuery.data?.data || []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.booking_code} — {b.customer_name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">{t("vesselIssue.issueDate")}*</label>
            <input
              type="date"
              required
              value={issueDate}
              onChange={(e) => setIssueDate(e.target.value)}
              className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">{t("vesselIssue.expectedReturnDate")}*</label>
            <input
              type="date"
              required
              value={expectedReturnDate}
              onChange={(e) => setExpectedReturnDate(e.target.value)}
              className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
            />
          </div>
        </div>

        <div className="flex items-center justify-between rounded-xl bg-[#FFF8E9] px-4 py-2.5 text-sm dark:bg-[#2A1D23]">
          <span className="font-semibold">{t("vesselIssue.rentalDays")}:</span>
          <span className="text-lg font-bold text-[#541C2B] dark:text-[#E6CE9A]">
            {rentalDays} {rentalDays === 1 ? "Day" : "Days"}
          </span>
        </div>

        {/* Multi-Vessel Items */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#541C2B] dark:text-[#E6CE9A]">Vessel Items</h3>
            <button
              type="button"
              onClick={() => setItems((prev) => [...prev, { vesselId: "", issuedQty: 1 }])}
              className="inline-flex items-center gap-1 rounded-lg border border-[#541C2B] px-3 py-1.5 text-xs font-semibold text-[#541C2B] hover:bg-[#541C2B]/10 dark:border-[#C8A45D] dark:text-[#E6CE9A]"
            >
              <Plus className="h-3.5 w-3.5" /> {t("vesselIssue.addItem")}
            </button>
          </div>

          {lineSummaries.map((line, idx) => (
            <div key={idx} className="grid grid-cols-1 gap-2 rounded-xl border border-[#C8A45D]/35 p-3 sm:grid-cols-12 sm:items-center">
              <div className="sm:col-span-5">
                <select
                  required
                  value={line.vesselId}
                  onChange={(e) => {
                    const next = [...items];
                    next[idx] = { ...next[idx], vesselId: e.target.value };
                    setItems(next);
                  }}
                  className="w-full rounded-lg border border-[#C8A45D]/50 px-2.5 py-2 text-xs sm:text-sm dark:bg-[#2A1D23]"
                >
                  <option value="">-- Select Vessel --</option>
                  {(vesselsQuery.data?.data || []).map((v) => (
                    <option
                      key={v.id}
                      value={v.id}
                      disabled={v.available_stock <= 0 || !v.rate_configured}
                    >
                      {v.name_ta} ({v.available_stock} avail) —{" "}
                      {v.rate_configured && v.daily_rate_paise
                        ? `${formatINR(Number(v.daily_rate_paise))}/day`
                        : "Rate Not Configured"}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <input
                  type="number"
                  min={1}
                  max={line.vessel?.available_stock || 999}
                  required
                  value={line.issuedQty}
                  onChange={(e) => {
                    const next = [...items];
                    next[idx] = { ...next[idx], issuedQty: Math.max(1, Number(e.target.value)) };
                    setItems(next);
                  }}
                  className="w-full rounded-lg border border-[#C8A45D]/50 px-2.5 py-2 text-sm dark:bg-[#2A1D23]"
                />
              </div>
              <div className="text-xs sm:col-span-2">
                {line.ratePaise > 0 ? `${formatINR(line.ratePaise)}/day × ${rentalDays}d` : "-"}
              </div>
              <div className="text-right font-bold text-[#541C2B] dark:text-[#E6CE9A] sm:col-span-2">
                {formatINR(line.totalPaise)}
              </div>
              <div className="text-right sm:col-span-1">
                {items.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                    className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Payment & Totals */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold">{t("vesselIssue.advancePayment")} (₹)</label>
            <input
              type="number"
              min={0}
              value={advanceRupees}
              onChange={(e) => setAdvanceRupees(e.target.value)}
              className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">{t("booking.paymentOption")}</label>
            <select
              value={paymentMode}
              onChange={(e) => setPaymentMode(e.target.value)}
              className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
            >
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              <option value="bank_transfer">Bank Transfer</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Transaction Ref</label>
            <input
              value={transactionRef}
              onChange={(e) => setTransactionRef(e.target.value)}
              className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
            />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3 rounded-xl border border-[#C8A45D] bg-[#FFF8E9] p-3 text-center text-xs dark:bg-[#2A1D23]">
          <div>
            <div className="text-stone-500">{t("vesselIssue.grandTotal")}</div>
            <div className="text-lg font-bold text-[#541C2B] dark:text-[#E6CE9A]">
              {formatINR(grandTotalPaise)}
            </div>
          </div>
          <div>
            <div className="text-stone-500">{t("vesselIssue.advancePayment")}</div>
            <div className="text-lg font-bold text-emerald-700">{formatINR(advancePaise)}</div>
          </div>
          <div>
            <div className="text-stone-500">{t("vesselIssue.balanceAmount")}</div>
            <div className="text-lg font-bold text-rose-700">{formatINR(balancePaise)}</div>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold">{t("common.notes")}</label>
          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
          />
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitMutation.isPending || rentalDays <= 0}
            className="inline-flex items-center gap-2 rounded-xl bg-[#541C2B] px-6 py-3 text-sm font-bold text-[#FFF8E9] shadow hover:bg-[#3D121E] disabled:opacity-50"
          >
            <PackageMinus className="h-4 w-4" />
            Confirm Vessel Issue & Generate Receipt
          </button>
        </div>
      </form>

      <ReceiptPreviewModal receipt={receipt} onClose={() => setReceipt(null)} />
    </div>
  );
}
