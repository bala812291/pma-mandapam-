import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Plus, RotateCcw } from "lucide-react";
import { apiFetch } from "../lib/api";
import { formatDateDDMMYYYY, formatINR, getTodayIST, rupeesToPaise } from "../../shared/calculations";
import {
  ConfirmDialog,
  ErrorBanner,
  LoadingState,
  Modal,
  PageHeader,
  ReceiptPreviewModal,
  type ReceiptRecord,
  StatCard,
  StatusBadge,
  SuccessBanner
} from "../components/ui/CommonUi";

const INCOME_CATEGORIES = [
  "Pooja Income",
  "Festival Income",
  "Other Income",
  "Function Booking Income",
  "Vessel Rental Income",
  "Donations"
];

export function IncomePage() {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const today = getTodayIST();

  const [categoryFilter, setCategoryFilter] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [reverseTarget, setReverseTarget] = useState<Record<string, unknown> | null>(null);
  const [receipt, setReceipt] = useState<ReceiptRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [form, setForm] = useState({
    incomeDate: today,
    category: "Pooja Income",
    description: "",
    amountRupees: "",
    paymentMode: "cash",
    status: "posted" as "draft" | "posted",
    notes: ""
  });

  const incomeQuery = useQuery<{
    data: Array<Record<string, unknown>>;
    summary: { dailyPaise: number; monthlyPaise: number; yearlyPaise: number };
  }>({
    queryKey: ["income", categoryFilter],
    queryFn: () =>
      apiFetch(`/api/finance/income${categoryFilter ? `?category=${encodeURIComponent(categoryFilter)}` : ""}`)
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ data: Record<string, unknown>; receipt: ReceiptRecord | null }>("/api/finance/income", {
        method: "POST",
        body: JSON.stringify({
          incomeDate: form.incomeDate,
          category: form.category,
          description: form.description,
          amountPaise: rupeesToPaise(form.amountRupees),
          paymentMode: form.paymentMode,
          status: form.status,
          notes: form.notes,
          language: i18n.language === "ta" ? "ta" : "en"
        })
      }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["income"] });
      qc.invalidateQueries({ queryKey: ["dashboard-summary"] });
      setModalOpen(false);
      setForm({ incomeDate: today, category: "Pooja Income", description: "", amountRupees: "", paymentMode: "cash", status: "posted", notes: "" });
      setSuccess("Income entry saved.");
      if (res.receipt) setReceipt(res.receipt);
    },
    onError: (err) => setError((err as Error).message)
  });

  const reverseMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/finance/income/${id}/reverse`, {
        method: "POST",
        body: JSON.stringify({ reason: "Admin ledger reversal" })
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["income"] });
      qc.invalidateQueries({ queryKey: ["dashboard-summary"] });
      setReverseTarget(null);
      setSuccess("Income entry reversed with compensating ledger debit.");
    },
    onError: (err) => setError((err as Error).message)
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title={t("nav.income")}
        subtitle="Daily, monthly & yearly temple income tracking"
        actions={
          <button
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-[#541C2B] px-4 py-2.5 text-sm font-semibold text-[#FFF8E9]"
          >
            <Plus className="h-4 w-4" /> Add Income
          </button>
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard label="Daily Collection (Today)" value={formatINR(incomeQuery.data?.summary.dailyPaise || 0)} accent="green" />
        <StatCard label="Monthly Collection" value={formatINR(incomeQuery.data?.summary.monthlyPaise || 0)} accent="gold" />
        <StatCard label="Yearly Collection" value={formatINR(incomeQuery.data?.summary.yearlyPaise || 0)} accent="maroon" />
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      <div className="flex gap-2">
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="rounded-xl border border-[#C8A45D]/50 bg-white px-3 py-2 text-sm dark:bg-[#23191E]"
        >
          <option value="">All Income Categories</option>
          {INCOME_CATEGORIES.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
      </div>

      {incomeQuery.isLoading ? (
        <LoadingState />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-[#C8A45D]/40 bg-white shadow-sm dark:bg-[#23191E]">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-[#C8A45D]/30 bg-[#541C2B] text-xs uppercase text-[#FFF8E9]">
                <th className="p-3">Income ID</th>
                <th className="p-3">Date</th>
                <th className="p-3">Category</th>
                <th className="p-3">Description</th>
                <th className="p-3">Mode / Account</th>
                <th className="p-3 text-right">Amount</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {(incomeQuery.data?.data || []).map((row) => (
                <tr key={String(row.id)} className="border-b border-stone-100 dark:border-stone-800">
                  <td className="p-3 font-mono text-xs font-semibold">{String(row.income_code)}</td>
                  <td className="p-3">{formatDateDDMMYYYY(String(row.income_date))}</td>
                  <td className="p-3 font-medium">{String(row.category)}</td>
                  <td className="p-3">{String(row.description)}</td>
                  <td className="p-3 text-xs uppercase">{String(row.payment_mode)} • {String(row.account_name)}</td>
                  <td className="p-3 text-right font-bold text-emerald-700">{formatINR(Number(row.amount_paise))}</td>
                  <td className="p-3"><StatusBadge status={String(row.status)} /></td>
                  <td className="p-3 text-right">
                    {row.status === "posted" && row.source_type === "manual" && (
                      <button
                        onClick={() => setReverseTarget(row)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-500 px-2 py-1 text-xs text-rose-700 hover:bg-rose-50"
                      >
                        <RotateCcw className="h-3 w-3" /> Reverse
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={modalOpen} title="Add Temple Income" onClose={() => setModalOpen(false)}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold">Date*</label>
              <input type="date" required value={form.incomeDate} onChange={(e) => setForm({ ...form, incomeDate: e.target.value })} className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Category*</label>
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]">
                {INCOME_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Amount (₹)*</label>
              <input type="number" min={1} required value={form.amountRupees} onChange={(e) => setForm({ ...form, amountRupees: e.target.value })} className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Payment Mode</label>
              <select value={form.paymentMode} onChange={(e) => setForm({ ...form, paymentMode: e.target.value })} className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]">
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="bank_transfer">Bank Transfer</option>
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Description*</label>
            <input required value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="rounded-xl border px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="rounded-xl bg-[#541C2B] px-5 py-2 text-sm font-semibold text-white">Post Income</button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(reverseTarget)}
        title={`Reverse ${String(reverseTarget?.income_code || "")}`}
        message="Posted income entries cannot be silently deleted. This will post a reversing debit in the ledger."
        danger
        confirmLabel="Reverse Entry"
        onCancel={() => setReverseTarget(null)}
        onConfirm={() => reverseTarget && reverseMutation.mutate(String(reverseTarget.id))}
      />

      <ReceiptPreviewModal receipt={receipt} onClose={() => setReceipt(null)} />
    </div>
  );
}
