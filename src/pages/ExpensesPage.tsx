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
  StatusBadge,
  SuccessBanner
} from "../components/ui/CommonUi";

const EXPENSE_CATEGORIES = [
  "Temple Maintenance",
  "Electricity",
  "Water",
  "Staff Salary",
  "Festival Expenses",
  "Cleaning",
  "Repairs",
  "General Expenses"
];

export function ExpensesPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const today = getTodayIST();

  const [categoryFilter, setCategoryFilter] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [reverseTarget, setReverseTarget] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [form, setForm] = useState({
    expenseDate: today,
    category: "Temple Maintenance",
    description: "",
    amountRupees: "",
    paymentMode: "cash",
    accountId: "",
    billAttachmentName: "",
    billAttachmentPath: ""
  });

  const expensesQuery = useQuery<{ data: Array<Record<string, unknown>> }>({
    queryKey: ["expenses", categoryFilter],
    queryFn: () =>
      apiFetch(`/api/finance/expenses${categoryFilter ? `?category=${encodeURIComponent(categoryFilter)}` : ""}`)
  });

  const accountsQuery = useQuery<{ data: Array<{ id: string; name_en: string; account_type: string }> }>({
    queryKey: ["accounts"],
    queryFn: () => apiFetch("/api/finance/accounts")
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch("/api/finance/expenses", {
        method: "POST",
        body: JSON.stringify({
          expenseDate: form.expenseDate,
          category: form.category,
          description: form.description,
          amountPaise: rupeesToPaise(form.amountRupees),
          paymentMode: form.paymentMode,
          accountId: form.accountId || undefined,
          billAttachmentName: form.billAttachmentName || undefined,
          billAttachmentPath: form.billAttachmentPath || undefined
        })
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["expenses"] });
      qc.invalidateQueries({ queryKey: ["accounts"] });
      qc.invalidateQueries({ queryKey: ["dashboard-summary"] });
      setModalOpen(false);
      setForm({ expenseDate: today, category: "Temple Maintenance", description: "", amountRupees: "", paymentMode: "cash", accountId: "", billAttachmentName: "", billAttachmentPath: "" });
      setSuccess("Expense posted to financial ledger.");
    },
    onError: (err) => setError((err as Error).message)
  });

  const reverseMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/finance/expenses/${id}/reverse`, {
        method: "POST",
        body: JSON.stringify({ reason: "Admin expense reversal" })
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["expenses"] });
      qc.invalidateQueries({ queryKey: ["accounts"] });
      qc.invalidateQueries({ queryKey: ["dashboard-summary"] });
      setReverseTarget(null);
      setSuccess("Expense reversed with compensating ledger credit.");
    },
    onError: (err) => setError((err as Error).message)
  });

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await apiFetch<{ path: string; fileName: string }>("/api/finance/expenses/upload-bill", {
          method: "POST",
          body: JSON.stringify({
            fileName: file.name,
            contentType: file.type,
            base64Data: String(reader.result)
          })
        });
        setForm((prev) => ({
          ...prev,
          billAttachmentPath: res.path,
          billAttachmentName: res.fileName
        }));
      } catch (err) {
        setError((err as Error).message);
      }
    };
    reader.readAsDataURL(file);
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("nav.expenses")}
        subtitle="Track temple maintenance, utility bills, salaries & festival expenses"
        actions={
          <button
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-[#541C2B] px-4 py-2.5 text-sm font-semibold text-[#FFF8E9]"
          >
            <Plus className="h-4 w-4" /> Add Expense
          </button>
        }
      />

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      <div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="rounded-xl border border-[#C8A45D]/50 bg-white px-3 py-2 text-sm dark:bg-[#23191E]"
        >
          <option value="">All Expense Categories</option>
          {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>

      {expensesQuery.isLoading ? (
        <LoadingState />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-[#C8A45D]/40 bg-white shadow-sm dark:bg-[#23191E]">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-[#C8A45D]/30 bg-[#541C2B] text-xs uppercase text-[#FFF8E9]">
                <th className="p-3">Expense ID</th>
                <th className="p-3">Date</th>
                <th className="p-3">Category</th>
                <th className="p-3">Description</th>
                <th className="p-3">Paid From</th>
                <th className="p-3">Bill</th>
                <th className="p-3 text-right">Amount</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {(expensesQuery.data?.data || []).map((row) => (
                <tr key={String(row.id)} className="border-b border-stone-100 dark:border-stone-800">
                  <td className="p-3 font-mono text-xs font-semibold">{String(row.expense_code)}</td>
                  <td className="p-3">{formatDateDDMMYYYY(String(row.expense_date))}</td>
                  <td className="p-3 font-medium">{String(row.category)}</td>
                  <td className="p-3">{String(row.description)}</td>
                  <td className="p-3 text-xs">{String(row.account_name)} ({String(row.payment_mode)})</td>
                  <td className="p-3 text-xs">{String(row.bill_attachment_name || "-")}</td>
                  <td className="p-3 text-right font-bold text-rose-700">{formatINR(Number(row.amount_paise))}</td>
                  <td className="p-3"><StatusBadge status={String(row.status)} /></td>
                  <td className="p-3 text-right">
                    {row.status === "posted" && (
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

      <Modal open={modalOpen} title="Record Expense" onClose={() => setModalOpen(false)}>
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
              <input type="date" required value={form.expenseDate} onChange={(e) => setForm({ ...form, expenseDate: e.target.value })} className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Category*</label>
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]">
                {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Amount (₹)*</label>
              <input type="number" min={1} required value={form.amountRupees} onChange={(e) => setForm({ ...form, amountRupees: e.target.value })} className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Paid From Account</label>
              <select value={form.accountId} onChange={(e) => setForm({ ...form, accountId: e.target.value })} className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]">
                <option value="">Auto by Payment Mode</option>
                {(accountsQuery.data?.data || []).map((a) => (
                  <option key={a.id} value={a.id}>{a.name_en}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Payment Mode</label>
              <select value={form.paymentMode} onChange={(e) => setForm({ ...form, paymentMode: e.target.value })} className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]">
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="bank_transfer">Bank Transfer</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Bill Attachment (Optional)</label>
              <input type="file" onChange={handleFileSelect} className="w-full text-xs" />
              {form.billAttachmentName && <span className="text-[11px] text-emerald-700">Attached: {form.billAttachmentName}</span>}
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Description*</label>
            <input required value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="rounded-xl border px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="rounded-xl bg-[#541C2B] px-5 py-2 text-sm font-semibold text-white">Save Expense</button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(reverseTarget)}
        title={`Reverse ${String(reverseTarget?.expense_code || "")}`}
        message="Expenses are immutable once posted. This will create a reversing credit entry."
        danger
        confirmLabel="Reverse Expense"
        onCancel={() => setReverseTarget(null)}
        onConfirm={() => reverseTarget && reverseMutation.mutate(String(reverseTarget.id))}
      />
    </div>
  );
}
