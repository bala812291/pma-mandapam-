import React from "react";
import { AlertCircle, CheckCircle2, Loader2, Printer, Download, X } from "lucide-react";
import { formatDateDDMMYYYY, formatINR } from "../../../shared/calculations";
import { downloadReceiptPdf } from "../../lib/pdfExport";
import { apiFetch } from "../../lib/api";

export function PageHeader({
  title,
  subtitle,
  actions
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-3 border-b border-[#C8A45D]/40 pb-4 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-[#541C2B] dark:text-[#E6CE9A] sm:text-2xl">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-1 text-sm text-[#292929]/75 dark:text-[#F5ECE3]/75">{subtitle}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function StatCard({
  label,
  value,
  sublabel,
  accent = "maroon",
  icon
}: {
  label: string;
  value: string | number;
  sublabel?: string;
  accent?: "maroon" | "gold" | "green" | "amber" | "red";
  icon?: React.ReactNode;
}) {
  const borderColors: Record<string, string> = {
    maroon: "border-l-[#541C2B]",
    gold: "border-l-[#C8A45D]",
    green: "border-l-emerald-600",
    amber: "border-l-amber-500",
    red: "border-l-rose-600"
  };

  return (
    <div
      className={`rounded-xl border border-[#C8A45D]/35 border-l-4 ${borderColors[accent]} bg-white p-4 shadow-sm transition-shadow hover:shadow-md dark:bg-[#23191E] dark:border-[#C8A45D]/25`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-[#292929]/65 dark:text-[#F5ECE3]/65">
          {label}
        </span>
        {icon && <span className="text-[#541C2B] dark:text-[#C8A45D]">{icon}</span>}
      </div>
      <div className="mt-2 text-2xl font-bold text-[#292929] dark:text-white">{value}</div>
      {sublabel && (
        <div className="mt-1 text-xs text-[#292929]/60 dark:text-[#F5ECE3]/60">{sublabel}</div>
      )}
    </div>
  );
}

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const styles: Record<string, string> = {
    confirmed: "bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/60 dark:text-rose-200",
    pending: "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-200",
    completed: "bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-200",
    cancelled: "bg-stone-200 text-stone-700 border-stone-300 dark:bg-stone-800 dark:text-stone-300",
    fully_paid: "bg-emerald-100 text-emerald-800 border-emerald-300",
    advance_paid: "bg-sky-100 text-sky-800 border-sky-300",
    partially_paid: "bg-amber-100 text-amber-800 border-amber-300",
    unpaid: "bg-rose-100 text-rose-800 border-rose-300",
    issued: "bg-amber-100 text-amber-800 border-amber-300",
    partially_returned: "bg-sky-100 text-sky-800 border-sky-300",
    returned: "bg-emerald-100 text-emerald-800 border-emerald-300",
    posted: "bg-emerald-100 text-emerald-800 border-emerald-300",
    draft: "bg-amber-100 text-amber-800 border-amber-300",
    reversed: "bg-stone-200 text-stone-700 border-stone-300"
  };

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
        styles[status] || "bg-stone-100 text-stone-800 border-stone-300"
      }`}
    >
      {label || status.replace(/_/g, " ")}
    </span>
  );
}

export function LoadingState({ text = "Loading..." }: { text?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-16 text-[#541C2B] dark:text-[#C8A45D]">
      <Loader2 className="h-8 w-8 animate-spin" />
      <span className="text-sm font-medium">{text}</span>
    </div>
  );
}

export function ErrorBanner({ message, onDismiss }: { message: string | null; onDismiss?: () => void }) {
  if (!message) return null;
  return (
    <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-900 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200">
      <div className="flex items-center gap-2">
        <AlertCircle className="h-4 w-4 shrink-0" />
        <span>{message}</span>
      </div>
      {onDismiss && (
        <button onClick={onDismiss} className="rounded p-1 hover:bg-rose-200/50">
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

export function SuccessBanner({ message, onDismiss }: { message: string | null; onDismiss?: () => void }) {
  if (!message) return null;
  return (
    <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200">
      <div className="flex items-center gap-2">
        <CheckCircle2 className="h-4 w-4 shrink-0" />
        <span>{message}</span>
      </div>
      {onDismiss && (
        <button onClick={onDismiss} className="rounded p-1 hover:bg-emerald-200/50">
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

export function Modal({
  open,
  title,
  onClose,
  children,
  maxWidth = "max-w-2xl"
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 backdrop-blur-xs">
      <div
        className={`flex max-h-[92vh] w-full ${maxWidth} flex-col overflow-hidden rounded-2xl border border-[#C8A45D]/50 bg-white shadow-2xl dark:bg-[#1E1519]`}
      >
        <div className="flex items-center justify-between border-b border-[#C8A45D]/30 bg-[#541C2B] px-5 py-3.5 text-[#FFF8E9]">
          <h2 className="text-base font-bold sm:text-lg">{title}</h2>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#FFF8E9]/80 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "Confirm",
  danger = false,
  onConfirm,
  onCancel
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <Modal open={open} title={title} onClose={onCancel} maxWidth="max-w-md">
      <p className="text-sm text-[#292929] dark:text-[#F5ECE3]">{message}</p>
      <div className="mt-5 flex justify-end gap-2">
        <button
          onClick={onCancel}
          className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium hover:bg-stone-100 dark:border-stone-700 dark:hover:bg-stone-800"
        >
          Cancel
        </button>
        <button
          onClick={onConfirm}
          className={`rounded-lg px-4 py-2 text-sm font-semibold text-white ${
            danger ? "bg-rose-700 hover:bg-rose-800" : "bg-[#541C2B] hover:bg-[#3D121E]"
          }`}
        >
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

export interface ReceiptRecord {
  id: string;
  receipt_number: string;
  receipt_type: string;
  reference_type: string;
  reference_id: string;
  customer_name: string;
  receipt_date: string;
  total_amount_paise: number | string;
  paid_amount_paise: number | string;
  balance_amount_paise: number | string;
  payment_mode?: string | null;
  language?: "en" | "ta";
  payload_json?: Record<string, unknown>;
  reprint_count?: number;
}

export function ReceiptPreviewModal({
  receipt,
  onClose,
  onReprinted
}: {
  receipt: ReceiptRecord | null;
  onClose: () => void;
  onReprinted?: () => void;
}) {
  if (!receipt) return null;

  const payload = receipt.payload_json || {};
  const payloadItems = Array.isArray(payload.items)
    ? (payload.items as Array<Record<string, unknown>>).map((it) => ({
        name: String(it.nameTa || it.vesselNameTa || it.nameEn || "-"),
        qty: String(it.qty ?? it.issuedQty ?? it.returnedUsableQty ?? "-"),
        rate: it.dailyRatePaise ? formatINR(Number(it.dailyRatePaise)) : "-",
        days: it.rentalDays ? String(it.rentalDays) : "-",
        total: it.itemTotalPaise ? formatINR(Number(it.itemTotalPaise)) : "-"
      }))
    : undefined;

  const detailsRows: Array<[string, string]> = Object.entries(payload)
    .filter(([k]) => k !== "items")
    .map(([k, v]) => [k.replace(/([A-Z])/g, " $1").trim(), String(v ?? "")]);

  async function handleDownload() {
    if (!receipt) return;
    await apiFetch(`/api/finance/receipts/${receipt.id}/reprint`, { method: "POST" }).catch(() => {});
    downloadReceiptPdf({
      receiptNumber: receipt.receipt_number,
      receiptType: receipt.receipt_type,
      customerName: receipt.customer_name,
      receiptDate: receipt.receipt_date,
      referenceId: String(payload.bookingCode || payload.issueCode || payload.donationCode || receipt.reference_id),
      totalAmountPaise: Number(receipt.total_amount_paise),
      paidAmountPaise: Number(receipt.paid_amount_paise),
      balanceAmountPaise: Number(receipt.balance_amount_paise),
      paymentMode: receipt.payment_mode,
      language: receipt.language || "en",
      detailsRows,
      items: payloadItems
    });
    onReprinted?.();
  }

  async function handlePrint() {
    if (!receipt) return;
    await apiFetch(`/api/finance/receipts/${receipt.id}/reprint`, { method: "POST" }).catch(() => {});
    window.print();
    onReprinted?.();
  }

  return (
    <Modal open={Boolean(receipt)} title={`Receipt • ${receipt.receipt_number}`} onClose={onClose}>
      <div className="rounded-xl border-2 border-[#C8A45D] bg-[#FFF8E9] p-5 text-[#292929]">
        <div className="border-b-2 border-[#541C2B] pb-3 text-center">
          <div className="text-sm font-bold text-[#541C2B]">
            ஸ்ரீ பட்டுமுத்து ஐயனார் திருக்கோவில் மற்றும் மண்டபம்
          </div>
          <div className="text-base font-bold text-[#541C2B]">
            Sri Pattumuthu Ayyanar Temple & Mandabam
          </div>
          <div className="mt-1 text-xs font-semibold uppercase tracking-wider text-[#541C2B]/80">
            {receipt.receipt_type.replace(/_/g, " ")} Receipt
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 text-sm">
          <div>
            <span className="font-semibold">Receipt No:</span> {receipt.receipt_number}
          </div>
          <div className="text-right">
            <span className="font-semibold">Date:</span> {formatDateDDMMYYYY(receipt.receipt_date)}
          </div>
          <div>
            <span className="font-semibold">Customer:</span> {receipt.customer_name}
          </div>
          <div className="text-right">
            <span className="font-semibold">Mode:</span> {(receipt.payment_mode || "N/A").toUpperCase()}
          </div>
        </div>

        {detailsRows.length > 0 && (
          <div className="mt-4 rounded-lg border border-[#C8A45D]/40 bg-white p-3 text-xs">
            {detailsRows.map(([k, v]) => (
              <div key={k} className="flex justify-between py-1 border-b border-stone-100 last:border-0">
                <span className="font-medium capitalize text-stone-600">{k}</span>
                <span className="font-semibold">{v}</span>
              </div>
            ))}
          </div>
        )}

        {payloadItems && payloadItems.length > 0 && (
          <table className="mt-4 w-full border-collapse text-xs">
            <thead>
              <tr className="bg-[#541C2B] text-[#FFF8E9]">
                <th className="p-2 text-left">Item</th>
                <th className="p-2 text-right">Qty</th>
                <th className="p-2 text-right">Rate/Day</th>
                <th className="p-2 text-right">Days</th>
                <th className="p-2 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {payloadItems.map((it, idx) => (
                <tr key={idx} className="border-b border-[#C8A45D]/30 bg-white">
                  <td className="p-2 font-medium">{it.name}</td>
                  <td className="p-2 text-right">{it.qty}</td>
                  <td className="p-2 text-right">{it.rate}</td>
                  <td className="p-2 text-right">{it.days}</td>
                  <td className="p-2 text-right font-semibold">{it.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <div className="mt-4 flex flex-col items-end gap-1 border-t border-[#C8A45D] pt-3 text-sm">
          <div>
            Total Amount: <span className="font-semibold">{formatINR(Number(receipt.total_amount_paise), true)}</span>
          </div>
          <div>
            Paid Amount: <span className="font-bold text-emerald-700">{formatINR(Number(receipt.paid_amount_paise), true)}</span>
          </div>
          <div>
            Balance Due: <span className="font-bold text-rose-700">{formatINR(Number(receipt.balance_amount_paise), true)}</span>
          </div>
        </div>

        <div className="mt-8 flex justify-between text-xs text-stone-600">
          <div className="border-t border-stone-400 pt-1">Customer Signature</div>
          <div className="border-t border-stone-400 pt-1">Authorized Temple Admin</div>
        </div>
      </div>

      <div className="no-print mt-4 flex flex-wrap justify-end gap-2">
        <button
          onClick={handlePrint}
          className="inline-flex items-center gap-2 rounded-lg border border-[#541C2B] px-4 py-2 text-sm font-semibold text-[#541C2B] hover:bg-[#541C2B]/10"
        >
          <Printer className="h-4 w-4" /> Print
        </button>
        <button
          onClick={handleDownload}
          className="inline-flex items-center gap-2 rounded-lg bg-[#541C2B] px-4 py-2 text-sm font-semibold text-[#FFF8E9] hover:bg-[#3D121E]"
        >
          <Download className="h-4 w-4" /> Download PDF
        </button>
      </div>
    </Modal>
  );
}
