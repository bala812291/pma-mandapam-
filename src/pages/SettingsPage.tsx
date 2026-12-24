import React, { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Download, Save } from "lucide-react";
import { apiFetch } from "../lib/api";
import type { RentalDayMode } from "../../shared/types";
import { ErrorBanner, LoadingState, PageHeader, SuccessBanner } from "../components/ui/CommonUi";
import { useAuth } from "../context/AuthContext";

export function SettingsPage() {
  const { t } = useTranslation();
  const { hasPermission } = useAuth();
  const canEdit = hasPermission("settings.manage");
  const qc = useQueryClient();

  const [rentalMode, setRentalMode] = useState<RentalDayMode>("inclusive");
  const [templeNameEn, setTempleNameEn] = useState("Sri Pattumuthu Ayyanar Temple & Mandabam");
  const [templeNameTa, setTempleNameTa] = useState("ஸ்ரீ பட்டுமுத்து ஐயனார் திருக்கோவில் மற்றும் மண்டபம்");
  const [templeAddress, setTempleAddress] = useState("Tamil Nadu, India");
  const [mandabamForm, setMandabamForm] = useState({ nameEn: "", nameTa: "", location: "", capacity: "500" });
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const settingsQuery = useQuery<{
    settings: Record<string, any>;
    mandabams: Array<Record<string, unknown>>;
  }>({
    queryKey: ["admin-settings"],
    queryFn: () => apiFetch("/api/admin/settings")
  });

  useEffect(() => {
    const s = settingsQuery.data?.settings;
    if (!s) return;
    if (s.rental_day_rule?.mode) setRentalMode(s.rental_day_rule.mode);
    if (s.temple_info?.name_en) setTempleNameEn(s.temple_info.name_en);
    if (s.temple_info?.name_ta) setTempleNameTa(s.temple_info.name_ta);
    if (s.temple_info?.address) setTempleAddress(s.temple_info.address);
  }, [settingsQuery.data]);

  const saveSettingMutation = useMutation({
    mutationFn: ({ key, value }: { key: string; value: unknown }) =>
      apiFetch(`/api/admin/settings/${key}`, {
        method: "PUT",
        body: JSON.stringify({ value })
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-settings"] });
      setSuccess("Settings saved.");
    },
    onError: (err) => setError((err as Error).message)
  });

  const addMandabamMutation = useMutation({
    mutationFn: () =>
      apiFetch("/api/admin/mandabams", {
        method: "POST",
        body: JSON.stringify({
          nameEn: mandabamForm.nameEn,
          nameTa: mandabamForm.nameTa,
          location: mandabamForm.location,
          capacity: Number(mandabamForm.capacity)
        })
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-settings"] });
      setMandabamForm({ nameEn: "", nameTa: "", location: "", capacity: "500" });
      setSuccess("Mandabam added.");
    },
    onError: (err) => setError((err as Error).message)
  });

  async function downloadBackup() {
    try {
      const data = await apiFetch("/api/admin/backup/export");
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `pma-temple-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (settingsQuery.isLoading) return <LoadingState />;

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("nav.settings")}
        subtitle="System rules, vessel rental day convention, mandabam setup & database backup"
        actions={
          canEdit && (
            <button
              onClick={downloadBackup}
              className="inline-flex items-center gap-2 rounded-xl bg-[#541C2B] px-4 py-2 text-sm font-semibold text-[#FFF8E9]"
            >
              <Download className="h-4 w-4" /> Export Full JSON Backup
            </button>
          )
        }
      />

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {/* Rental Day Counting Convention */}
      <div className="rounded-2xl border border-[#C8A45D]/40 bg-white p-5 shadow-sm dark:bg-[#23191E]">
        <h3 className="text-base font-bold text-[#541C2B] dark:text-[#E6CE9A]">
          Vessel Rental Day Counting Convention
        </h3>
        <p className="mt-1 text-xs text-stone-500">
          All vessel rentals use: Quantity × Daily Rate × Rental Days. Choose how Rental Days are counted from Issue Date to Return Date.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-4">
          <select
            disabled={!canEdit}
            value={rentalMode}
            onChange={(e) => setRentalMode(e.target.value as RentalDayMode)}
            className="rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
          >
            <option value="inclusive">Inclusive (Return - Issue + 1 day; same day = 1 day, 10th to 12th = 3 days)</option>
            <option value="exclusive_min1">Night/24h Difference (max(1, Return - Issue); 10th to 12th = 2 days)</option>
          </select>
          {canEdit && (
            <button
              onClick={() =>
                saveSettingMutation.mutate({
                  key: "rental_day_rule",
                  value: { mode: rentalMode, min_days: 1 }
                })
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#541C2B] px-4 py-2 text-xs font-semibold text-white"
            >
              <Save className="h-3.5 w-3.5" /> Save Convention
            </button>
          )}
        </div>
      </div>

      {/* Temple Info */}
      <div className="rounded-2xl border border-[#C8A45D]/40 bg-white p-5 shadow-sm dark:bg-[#23191E]">
        <h3 className="mb-3 text-base font-bold text-[#541C2B] dark:text-[#E6CE9A]">
          Temple Branding & Receipt Header
        </h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold">Temple Name (English)</label>
            <input disabled={!canEdit} value={templeNameEn} onChange={(e) => setTempleNameEn(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm dark:bg-[#2A1D23]" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Temple Name (Tamil)</label>
            <input disabled={!canEdit} value={templeNameTa} onChange={(e) => setTempleNameTa(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm dark:bg-[#2A1D23]" />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold">Address</label>
            <input disabled={!canEdit} value={templeAddress} onChange={(e) => setTempleAddress(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm dark:bg-[#2A1D23]" />
          </div>
        </div>
        {canEdit && (
          <button
            onClick={() =>
              saveSettingMutation.mutate({
                key: "temple_info",
                value: {
                  name_en: templeNameEn,
                  name_ta: templeNameTa,
                  address: templeAddress,
                  receipt_prefix: "PMA"
                }
              })
            }
            className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-[#541C2B] px-4 py-2 text-xs font-semibold text-white"
          >
            <Save className="h-3.5 w-3.5" /> Save Branding
          </button>
        )}
      </div>

      {/* Mandabams List */}
      <div className="rounded-2xl border border-[#C8A45D]/40 bg-white p-5 shadow-sm dark:bg-[#23191E]">
        <h3 className="mb-3 text-base font-bold text-[#541C2B] dark:text-[#E6CE9A]">Configured Mandabams</h3>
        <div className="space-y-2 text-xs">
          {(settingsQuery.data?.mandabams || []).map((m) => (
            <div key={String(m.id)} className="flex items-center justify-between rounded-xl border p-3 dark:border-stone-700">
              <div>
                <div className="font-bold">{String(m.name_en)} / {String(m.name_ta)}</div>
                <div className="text-stone-500">{String(m.location)} • Capacity: {String(m.capacity)}</div>
              </div>
              <span className="font-mono text-xs">{String(m.code)}</span>
            </div>
          ))}
        </div>

        {canEdit && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              addMandabamMutation.mutate();
            }}
            className="mt-4 grid grid-cols-1 gap-2 border-t pt-4 sm:grid-cols-5"
          >
            <input required placeholder="Name (EN)" value={mandabamForm.nameEn} onChange={(e) => setMandabamForm({ ...mandabamForm, nameEn: e.target.value })} className="rounded-xl border px-3 py-2 text-xs dark:bg-[#2A1D23]" />
            <input required placeholder="Name (TA)" value={mandabamForm.nameTa} onChange={(e) => setMandabamForm({ ...mandabamForm, nameTa: e.target.value })} className="rounded-xl border px-3 py-2 text-xs dark:bg-[#2A1D23]" />
            <input required placeholder="Location" value={mandabamForm.location} onChange={(e) => setMandabamForm({ ...mandabamForm, location: e.target.value })} className="rounded-xl border px-3 py-2 text-xs dark:bg-[#2A1D23]" />
            <input type="number" required placeholder="Capacity" value={mandabamForm.capacity} onChange={(e) => setMandabamForm({ ...mandabamForm, capacity: e.target.value })} className="rounded-xl border px-3 py-2 text-xs dark:bg-[#2A1D23]" />
            <button type="submit" className="rounded-xl bg-[#541C2B] px-3 py-2 text-xs font-semibold text-white">Add Mandabam</button>
          </form>
        )}
      </div>
    </div>
  );
}
