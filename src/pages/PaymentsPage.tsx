import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Search, FileText } from "lucide-react";
import { apiFetch } from "../lib/api";
import { formatDateDDMMYYYY, formatINR } from "../../shared/calculations";
import {
  LoadingState,
  PageHeader,
  ReceiptPreviewModal,
  type ReceiptRecord
} from "../components/ui/CommonUi";

export function PaymentsPage() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<"payments" | "receipts">("payments");
  const [search, setSearch] = useState("");
  const [receiptPreview, setReceiptPreview] = useState<ReceiptRecord | null>(null);

  const paymentsQuery = useQuery<{ data: Array<Record<string, unknown>> }>({
    queryKey: ["central-payments", search],
    enabled: tab === "payments",
    queryFn: () =>
      apiFetch(`/api/finance/payments${search ? `?search=${encodeURIComponent(search)}` : ""}`)
  });

  const receiptsQuery = useQuery<{ data: ReceiptRecord[] }>({
    queryKey: ["receipts-list", search],
    enabled: tab === "receipts",
    queryFn: () =>
      apiFetch(`/api/finance/receipts${search ? `?search=${encodeURIComponent(search)}` : ""}`)
  });

  return (
    <div>
      <PageHeader
        title={t("nav.payments")}
        subtitle="Central payment collections & immutable receipt registry"
        actions={
          <div className="inline-flex rounded-xl border border-[#C8A45D] bg-white p-0.5 dark:bg-[#23191E]">
            <button
              onClick={() => setTab("payments")}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${tab === "payments" ? "bg-[#541C2B] text-[#FFF8E9]" : ""}`}
            >
              All Payments
            </button>
            <button
              onClick={() => setTab("receipts")}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${tab === "receipts" ? "bg-[#541C2B] text-[#FFF8E9]" : ""}`}
            >
              Receipts Registry
            </button>
          </div>
        }
      />

      <div className="mb-4 relative max-w-sm">
        <Search className="absolute left-3 top-2.5 h-4 w-4 text-stone-400" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search payment, receipt, customer..."
          className="w-full rounded-xl border border-[#C8A45D]/50 bg-white py-2 pl-9 pr-3 text-sm dark:bg-[#23191E]"
        />
      </div>

      {tab === "payments" ? (
        paymentsQuery.isLoading ? (
          <LoadingState />
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-[#C8A45D]/40 bg-white shadow-sm dark:bg-[#23191E]">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-[#C8A45D]/30 bg-[#541C2B] text-xs uppercase text-[#FFF8E9]">
                  <th className="p-3">Payment ID</th>
                  <th className="p-3">Source</th>
                  <th className="p-3">Reference</th>
                  <th className="p-3">Customer / Donor</th>
                  <th className="p-3">Date</th>
                  <th className="p-3">Mode / Account</th>
                  <th className="p-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {(paymentsQuery.data?.data || []).map((p) => (
                  <tr key={String(p.id)} className="border-b border-stone-100 dark:border-stone-800">
                    <td className="p-3 font-mono text-xs font-semibold">{String(p.payment_code)}</td>
                    <td className="p-3 capitalize">{String(p.payment_source)}</td>
                    <td className="p-3 font-mono text-xs">{String(p.reference_code)}</td>
                    <td className="p-3 font-semibold">{String(p.customer_name)}</td>
                    <td className="p-3">{formatDateDDMMYYYY(String(p.payment_date))}</td>
                    <td className="p-3 text-xs uppercase">{String(p.payment_mode)} • {String(p.account_name)}</td>
                    <td className="p-3 text-right font-bold text-emerald-700">{formatINR(Number(p.amount_paise))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : receiptsQuery.isLoading ? (
        <LoadingState />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-[#C8A45D]/40 bg-white shadow-sm dark:bg-[#23191E]">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-[#C8A45D]/30 bg-[#541C2B] text-xs uppercase text-[#FFF8E9]">
                <th className="p-3">Receipt No</th>
                <th className="p-3">Type</th>
                <th className="p-3">Customer</th>
                <th className="p-3">Date</th>
                <th className="p-3 text-right">Paid</th>
                <th className="p-3 text-right">Balance</th>
                <th className="p-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {(receiptsQuery.data?.data || []).map((r) => (
                <tr key={r.id} className="border-b border-stone-100 dark:border-stone-800">
                  <td className="p-3 font-mono text-xs font-bold">{r.receipt_number}</td>
                  <td className="p-3 capitalize text-xs">{r.receipt_type.replace(/_/g, " ")}</td>
                  <td className="p-3 font-semibold">{r.customer_name}</td>
                  <td className="p-3">{formatDateDDMMYYYY(r.receipt_date)}</td>
                  <td className="p-3 text-right font-bold text-emerald-700">{formatINR(Number(r.paid_amount_paise))}</td>
                  <td className="p-3 text-right font-semibold text-rose-700">{formatINR(Number(r.balance_amount_paise))}</td>
                  <td className="p-3 text-right">
                    <button
                      onClick={() => setReceiptPreview(r)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#541C2B] px-2.5 py-1 text-xs font-semibold text-white"
                    >
                      <FileText className="h-3.5 w-3.5" /> View / PDF
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ReceiptPreviewModal receipt={receiptPreview} onClose={() => setReceiptPreview(null)} />
    </div>
  );
}
