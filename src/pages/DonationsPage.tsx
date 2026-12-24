import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Plus, Search } from "lucide-react";
import { apiFetch } from "../lib/api";
import { formatDateDDMMYYYY, formatINR, getTodayIST, rupeesToPaise } from "../../shared/calculations";
import {
  ErrorBanner,
  LoadingState,
  Modal,
  PageHeader,
  ReceiptPreviewModal,
  type ReceiptRecord,
  SuccessBanner
} from "../components/ui/CommonUi";

export function DonationsPage() {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const today = getTodayIST();

  const [search, setSearch] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [receipt, setReceipt] = useState<ReceiptRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [form, setForm] = useState({
    donorName: "",
    contactNumber: "",
    address: "",
    donationDate: today,
    category: "General Donation",
    purpose: "",
    amountRupees: "",
    paymentMode: "cash",
    transactionRef: ""
  });

  const listQuery = useQuery<{ data: Array<Record<string, unknown>> }>({
    queryKey: ["donations", search],
    queryFn: () =>
      apiFetch(`/api/finance/donations${search ? `?search=${encodeURIComponent(search)}` : ""}`)
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ data: Record<string, unknown>; receipt: ReceiptRecord }>("/api/finance/donations", {
        method: "POST",
        body: JSON.stringify({
          donorName: form.donorName,
          contactNumber: form.contactNumber || undefined,
          address: form.address || undefined,
          donationDate: form.donationDate,
          category: form.category,
          purpose: form.purpose || undefined,
          amountPaise: rupeesToPaise(form.amountRupees),
          paymentMode: form.paymentMode,
          transactionRef: form.transactionRef || undefined,
          idempotencyKey: `don-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          language: i18n.language === "ta" ? "ta" : "en"
        })
      }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["donations"] });
      qc.invalidateQueries({ queryKey: ["dashboard-summary"] });
      setModalOpen(false);
      setForm({ donorName: "", contactNumber: "", address: "", donationDate: today, category: "General Donation", purpose: "", amountRupees: "", paymentMode: "cash", transactionRef: "" });
      setSuccess(`Donation ${String(res.data.donation_code)} recorded.`);
      if (res.receipt) setReceipt(res.receipt);
    },
    onError: (err) => setError((err as Error).message)
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("nav.donations")}
        subtitle="Internal admin donation register & receipt generation"
        actions={
          <button
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-[#541C2B] px-4 py-2.5 text-sm font-semibold text-[#FFF8E9]"
          >
            <Plus className="h-4 w-4" /> Record Donation
          </button>
        }
      />

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-2.5 h-4 w-4 text-stone-400" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search donor name or donation ID..."
          className="w-full rounded-xl border border-[#C8A45D]/50 bg-white py-2 pl-9 pr-3 text-sm dark:bg-[#23191E]"
        />
      </div>

      {listQuery.isLoading ? (
        <LoadingState />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-[#C8A45D]/40 bg-white shadow-sm dark:bg-[#23191E]">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-[#C8A45D]/30 bg-[#541C2B] text-xs uppercase text-[#FFF8E9]">
                <th className="p-3">Donation ID</th>
                <th className="p-3">Donor Name</th>
                <th className="p-3">Date</th>
                <th className="p-3">Category / Purpose</th>
                <th className="p-3">Mode</th>
                <th className="p-3 text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {(listQuery.data?.data || []).map((d) => (
                <tr key={String(d.id)} className="border-b border-stone-100 dark:border-stone-800">
                  <td className="p-3 font-mono text-xs font-semibold">{String(d.donation_code)}</td>
                  <td className="p-3">
                    <div className="font-semibold">{String(d.donor_name)}</div>
                    <div className="text-xs text-stone-500">{String(d.contact_number || "-")}</div>
                  </td>
                  <td className="p-3">{formatDateDDMMYYYY(String(d.donation_date))}</td>
                  <td className="p-3">{String(d.category)} {d.purpose ? `• ${d.purpose}` : ""}</td>
                  <td className="p-3 text-xs uppercase">{String(d.payment_mode)}</td>
                  <td className="p-3 text-right font-bold text-emerald-700">{formatINR(Number(d.amount_paise))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={modalOpen} title="Record Temple Donation" onClose={() => setModalOpen(false)}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold">Donor Name*</label>
              <input required value={form.donorName} onChange={(e) => setForm({ ...form, donorName: e.target.value })} className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Contact Number</label>
              <input value={form.contactNumber} onChange={(e) => setForm({ ...form, contactNumber: e.target.value })} className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Date*</label>
              <input type="date" required value={form.donationDate} onChange={(e) => setForm({ ...form, donationDate: e.target.value })} className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Amount (₹)*</label>
              <input type="number" min={1} required value={form.amountRupees} onChange={(e) => setForm({ ...form, amountRupees: e.target.value })} className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Category</label>
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]">
                <option value="General Donation">General Donation</option>
                <option value="Annadhanam">Annadhanam</option>
                <option value="Temple Renovation">Temple Renovation</option>
                <option value="Festival Sponsorship">Festival Sponsorship</option>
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
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Purpose / Notes</label>
            <input value={form.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value })} className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="rounded-xl border px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="rounded-xl bg-[#541C2B] px-5 py-2 text-sm font-semibold text-white">Save & Receipt</button>
          </div>
        </form>
      </Modal>

      <ReceiptPreviewModal receipt={receipt} onClose={() => setReceipt(null)} />
    </div>
  );
}
