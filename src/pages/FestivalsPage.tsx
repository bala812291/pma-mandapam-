import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Plus, Lock } from "lucide-react";
import { apiFetch } from "../lib/api";
import { formatDateDDMMYYYY, formatINR, getTodayIST, rupeesToPaise } from "../../shared/calculations";
import { ErrorBanner, LoadingState, Modal, PageHeader, SuccessBanner } from "../components/ui/CommonUi";

export function FestivalsPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const today = getTodayIST();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [form, setForm] = useState({
    titleEn: "",
    titleTa: "",
    eventDate: today,
    endDate: "",
    eventType: "festival" as "festival" | "pooja" | "special_event" | "blocked_date",
    blocksMandabam: false,
    budgetRupees: "0",
    notes: ""
  });

  const listQuery = useQuery<{ data: Array<Record<string, unknown>> }>({
    queryKey: ["festivals"],
    queryFn: () => apiFetch("/api/admin/festivals")
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch("/api/admin/festivals", {
        method: "POST",
        body: JSON.stringify({
          titleEn: form.titleEn,
          titleTa: form.titleTa,
          eventDate: form.eventDate,
          endDate: form.endDate || null,
          eventType: form.eventType,
          blocksMandabam: form.blocksMandabam,
          budgetPaise: rupeesToPaise(form.budgetRupees || "0"),
          notes: form.notes
        })
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["festivals"] });
      qc.invalidateQueries({ queryKey: ["bookings-calendar"] });
      setOpen(false);
      setSuccess("Festival / event saved.");
    },
    onError: (err) => setError((err as Error).message)
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("nav.festivals")}
        subtitle="Manage temple festivals, special poojas & mandabam blocked dates"
        actions={
          <button onClick={() => setOpen(true)} className="inline-flex items-center gap-2 rounded-xl bg-[#541C2B] px-4 py-2.5 text-sm font-semibold text-[#FFF8E9]">
            <Plus className="h-4 w-4" /> Add Festival / Event
          </button>
        }
      />

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {listQuery.isLoading ? (
        <LoadingState />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {(listQuery.data?.data || []).map((f) => (
            <div key={String(f.id)} className="rounded-2xl border border-[#C8A45D]/40 bg-white p-4 shadow-sm dark:bg-[#23191E]">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="font-mono text-xs text-stone-500">{String(f.event_code)}</span>
                  <h3 className="text-base font-bold text-[#541C2B] dark:text-[#E6CE9A]">{String(f.title_en)}</h3>
                  <div className="text-xs font-medium">{String(f.title_ta)}</div>
                </div>
                {Boolean(f.blocks_mandabam) && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-stone-200 px-2.5 py-0.5 text-[11px] font-semibold text-stone-800">
                    <Lock className="h-3 w-3" /> Blocks Mandabam
                  </span>
                )}
              </div>
              <div className="mt-3 text-xs text-stone-600 dark:text-stone-300">
                <div>Date: <strong>{formatDateDDMMYYYY(String(f.event_date))}</strong>{f.end_date ? ` → ${formatDateDDMMYYYY(String(f.end_date))}` : ""}</div>
                <div>Type: <span className="capitalize">{String(f.event_type).replace(/_/g, " ")}</span> • Budget: {formatINR(Number(f.budget_paise || 0))}</div>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={open} title="Add Temple Festival / Event" onClose={() => setOpen(false)}>
        <form onSubmit={(e) => { e.preventDefault(); createMutation.mutate(); }} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold">Title (English)*</label>
              <input required value={form.titleEn} onChange={(e) => setForm({ ...form, titleEn: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm dark:bg-[#2A1D23]" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Title (Tamil)*</label>
              <input required value={form.titleTa} onChange={(e) => setForm({ ...form, titleTa: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm dark:bg-[#2A1D23]" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Start Date*</label>
              <input type="date" required value={form.eventDate} onChange={(e) => setForm({ ...form, eventDate: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm dark:bg-[#2A1D23]" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">End Date (Optional)</label>
              <input type="date" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm dark:bg-[#2A1D23]" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Event Type</label>
              <select value={form.eventType} onChange={(e) => setForm({ ...form, eventType: e.target.value as "festival" | "pooja" | "special_event" | "blocked_date" })} className="w-full rounded-xl border px-3 py-2 text-sm dark:bg-[#2A1D23]">
                <option value="festival">Festival</option>
                <option value="pooja">Pooja</option>
                <option value="special_event">Special Event</option>
                <option value="blocked_date">Blocked Date / Maintenance</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Estimated Budget (₹)</label>
              <input type="number" min={0} value={form.budgetRupees} onChange={(e) => setForm({ ...form, budgetRupees: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm dark:bg-[#2A1D23]" />
            </div>
          </div>
          <label className="inline-flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={form.blocksMandabam} onChange={(e) => setForm({ ...form, blocksMandabam: e.target.checked })} />
            Block Mandabam Bookings on these dates (shows Grey on Calendar)
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setOpen(false)} className="rounded-xl border px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="rounded-xl bg-[#541C2B] px-5 py-2 text-sm font-semibold text-white">Save Event</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
