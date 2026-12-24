import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Plus, Search, Eye } from "lucide-react";
import { apiFetch } from "../lib/api";
import { formatDateDDMMYYYY, formatINR } from "../../shared/calculations";
import {
  ErrorBanner,
  LoadingState,
  Modal,
  PageHeader,
  StatusBadge,
  SuccessBanner
} from "../components/ui/CommonUi";

export function CustomersPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [form, setForm] = useState({ name: "", mobile: "", location: "", address: "", notes: "" });

  const listQuery = useQuery<{ data: Array<Record<string, unknown>> }>({
    queryKey: ["customers", search],
    queryFn: () =>
      apiFetch(`/api/customers${search ? `?search=${encodeURIComponent(search)}` : ""}`)
  });

  const detailQuery = useQuery<{
    data: Record<string, unknown>;
    bookings: Array<Record<string, unknown>>;
    vesselIssues: Array<Record<string, unknown>>;
    payments: Array<Record<string, unknown>>;
    receipts: Array<Record<string, unknown>>;
  }>({
    queryKey: ["customer-detail", detailId],
    enabled: Boolean(detailId),
    queryFn: () => apiFetch(`/api/customers/${detailId}`)
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch("/api/customers", { method: "POST", body: JSON.stringify(form) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["customers"] });
      setModalOpen(false);
      setForm({ name: "", mobile: "", location: "", address: "", notes: "" });
      setSuccess("Customer record created.");
    },
    onError: (err) => setError((err as Error).message)
  });

  return (
    <div>
      <PageHeader
        title={t("nav.customers")}
        subtitle="Temple & Mandabam customer directory and complete transaction history"
        actions={
          <button
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-[#541C2B] px-4 py-2.5 text-sm font-semibold text-[#FFF8E9]"
          >
            <Plus className="h-4 w-4" /> {t("common.add")}
          </button>
        }
      />

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      <div className="mb-4 relative max-w-sm">
        <Search className="absolute left-3 top-2.5 h-4 w-4 text-stone-400" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search customer name or mobile..."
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
                <th className="p-3">Customer ID</th>
                <th className="p-3">Name</th>
                <th className="p-3">Mobile</th>
                <th className="p-3">Location</th>
                <th className="p-3 text-right">Bookings / Vessels</th>
                <th className="p-3 text-right">Outstanding</th>
                <th className="p-3 text-right">History</th>
              </tr>
            </thead>
            <tbody>
              {(listQuery.data?.data || []).map((c) => (
                <tr key={String(c.id)} className="border-b border-stone-100 dark:border-stone-800">
                  <td className="p-3 font-mono text-xs font-semibold">{String(c.customer_code)}</td>
                  <td className="p-3 font-semibold">{String(c.name)}</td>
                  <td className="p-3">{String(c.mobile)}</td>
                  <td className="p-3">{String(c.location || "-")}</td>
                  <td className="p-3 text-right">
                    {String(c.booking_count)} / {String(c.vessel_issue_count)}
                  </td>
                  <td className="p-3 text-right font-bold text-rose-700">
                    {formatINR(Number(c.outstanding_balance_paise || 0))}
                  </td>
                  <td className="p-3 text-right">
                    <button
                      onClick={() => setDetailId(String(c.id))}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#541C2B] px-2.5 py-1 text-xs font-semibold text-[#541C2B] dark:border-[#C8A45D] dark:text-[#E6CE9A]"
                    >
                      <Eye className="h-3.5 w-3.5" /> View
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={modalOpen} title="Add New Customer" onClose={() => setModalOpen(false)}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold">Name*</label>
              <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Mobile*</label>
              <input required value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Location / Village</label>
              <input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Address</label>
              <input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="rounded-xl border px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="rounded-xl bg-[#541C2B] px-5 py-2 text-sm font-semibold text-white">Save</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(detailId)} title={`Customer History • ${String(detailQuery.data?.data?.name || "")}`} onClose={() => setDetailId(null)} maxWidth="max-w-3xl">
        {detailQuery.isLoading ? (
          <LoadingState />
        ) : (
          <div className="space-y-4 text-xs">
            <div className="rounded-xl bg-[#FFF8E9] p-3 dark:bg-[#2A1D23]">
              <strong>{String(detailQuery.data?.data?.name)}</strong> • {String(detailQuery.data?.data?.mobile)} • {String(detailQuery.data?.data?.location || "-")}
            </div>
            <div>
              <h4 className="mb-1.5 font-bold text-[#541C2B] dark:text-[#E6CE9A]">Bookings ({detailQuery.data?.bookings.length || 0})</h4>
              {(detailQuery.data?.bookings || []).map((b) => (
                <div key={String(b.id)} className="mb-1 flex justify-between rounded-lg border p-2 dark:border-stone-700">
                  <span>{String(b.booking_code)} • {formatDateDDMMYYYY(String(b.function_date))} • {String(b.function_type_name_snapshot)}</span>
                  <span className="flex items-center gap-2">
                    <StatusBadge status={String(b.booking_status)} />
                    <strong>Bal: {formatINR(Number(b.remaining_balance_paise))}</strong>
                  </span>
                </div>
              ))}
            </div>
            <div>
              <h4 className="mb-1.5 font-bold text-[#541C2B] dark:text-[#E6CE9A]">Vessel Issues ({detailQuery.data?.vesselIssues.length || 0})</h4>
              {(detailQuery.data?.vesselIssues || []).map((vi) => (
                <div key={String(vi.id)} className="mb-1 flex justify-between rounded-lg border p-2 dark:border-stone-700">
                  <span>{String(vi.issue_code)} • {formatDateDDMMYYYY(String(vi.issue_date))} ({String(vi.rental_days)}d)</span>
                  <span>Total: {formatINR(Number(vi.total_rental_paise))} • Bal: <strong>{formatINR(Number(vi.balance_paise))}</strong></span>
                </div>
              ))}
            </div>
            <div>
              <h4 className="mb-1.5 font-bold text-[#541C2B] dark:text-[#E6CE9A]">Payments ({detailQuery.data?.payments.length || 0})</h4>
              {(detailQuery.data?.payments || []).map((p, idx) => (
                <div key={idx} className="mb-1 flex justify-between rounded-lg border p-2 dark:border-stone-700">
                  <span>{String(p.payment_code)} ({String(p.source)}) • {formatDateDDMMYYYY(String(p.payment_date))}</span>
                  <strong className="text-emerald-700">{formatINR(Number(p.amount_paise))}</strong>
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
