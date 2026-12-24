import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Plus, Edit2, History, CheckCircle2, ShieldAlert, Search } from "lucide-react";
import { apiFetch } from "../lib/api";
import { formatDateDDMMYYYY, formatINR, paiseToRupees, rupeesToPaise } from "../../shared/calculations";
import {
  ErrorBanner,
  LoadingState,
  Modal,
  PageHeader,
  SuccessBanner
} from "../components/ui/CommonUi";
import { useAuth } from "../context/AuthContext";

interface FunctionRateRow {
  id: string;
  code: string;
  name_en: string;
  name_ta: string;
  base_rate_paise: string;
  special_rate_paise: string | null;
  effective_date: string;
  is_verified: boolean;
  is_active: boolean;
  description: string | null;
}

export function FunctionRatesPage() {
  const { t } = useTranslation();
  const { hasPermission } = useAuth();
  const canManage = hasPermission("function_rates.manage");
  const qc = useQueryClient();

  const [search, setSearch] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<FunctionRateRow | null>(null);
  const [historyTarget, setHistoryTarget] = useState<FunctionRateRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [form, setForm] = useState({
    nameEn: "",
    nameTa: "",
    baseRateRupees: "",
    specialRateRupees: "",
    effectiveDate: "",
    reason: "",
    isVerified: true,
    isActive: true,
    description: ""
  });

  const { data, isLoading } = useQuery<{ data: FunctionRateRow[] }>({
    queryKey: ["function-rates", search],
    queryFn: () =>
      apiFetch<{ data: FunctionRateRow[] }>(
        `/api/function-rates${search ? `?search=${encodeURIComponent(search)}` : ""}`
      )
  });

  const historyQuery = useQuery<{ data: Array<Record<string, unknown>> }>({
    queryKey: ["function-rate-history", historyTarget?.id],
    enabled: Boolean(historyTarget),
    queryFn: () => apiFetch(`/api/function-rates/${historyTarget!.id}/history`)
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        nameEn: form.nameEn,
        nameTa: form.nameTa,
        baseRatePaise: rupeesToPaise(form.baseRateRupees),
        specialRatePaise: form.specialRateRupees ? rupeesToPaise(form.specialRateRupees) : null,
        effectiveDate: form.effectiveDate || undefined,
        reason: form.reason || undefined,
        isVerified: form.isVerified,
        isActive: form.isActive,
        description: form.description || undefined
      };
      if (editing) {
        return apiFetch(`/api/function-rates/${editing.id}`, {
          method: "PATCH",
          body: JSON.stringify(payload)
        });
      }
      return apiFetch("/api/function-rates", {
        method: "POST",
        body: JSON.stringify(payload)
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["function-rates"] });
      setModalOpen(false);
      setSuccess("Function rate saved. Existing confirmed bookings remain unaffected.");
    },
    onError: (err) => setError((err as Error).message)
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Record<string, unknown> }) =>
      apiFetch(`/api/function-rates/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["function-rates"] });
      setSuccess("Function rate status updated.");
    },
    onError: (err) => setError((err as Error).message)
  });

  function openCreate() {
    setEditing(null);
    setForm({
      nameEn: "",
      nameTa: "",
      baseRateRupees: "",
      specialRateRupees: "",
      effectiveDate: new Date().toISOString().slice(0, 10),
      reason: "",
      isVerified: true,
      isActive: true,
      description: ""
    });
    setModalOpen(true);
  }

  function openEdit(row: FunctionRateRow) {
    setEditing(row);
    setForm({
      nameEn: row.name_en,
      nameTa: row.name_ta,
      baseRateRupees: String(paiseToRupees(Number(row.base_rate_paise))),
      specialRateRupees: row.special_rate_paise
        ? String(paiseToRupees(Number(row.special_rate_paise)))
        : "",
      effectiveDate: String(row.effective_date).slice(0, 10),
      reason: "",
      isVerified: row.is_verified,
      isActive: row.is_active,
      description: row.description || ""
    });
    setModalOpen(true);
  }

  return (
    <div>
      <PageHeader
        title={t("functionRates.title")}
        subtitle={t("functionRates.subtitle")}
        actions={
          canManage && (
            <button
              onClick={openCreate}
              className="inline-flex items-center gap-2 rounded-xl bg-[#541C2B] px-4 py-2.5 text-sm font-semibold text-[#FFF8E9] shadow hover:bg-[#3D121E]"
            >
              <Plus className="h-4 w-4" />
              {t("common.add")}
            </button>
          )
        }
      />

      <div className="mb-4 rounded-xl border border-[#C8A45D]/50 bg-[#FFF8E9] p-3 text-xs text-[#541C2B] dark:bg-[#2A1D23] dark:text-[#E6CE9A]">
        <strong>Note:</strong> {t("functionRates.snapshotNotice")}
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      <div className="mb-4 flex items-center gap-2">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-stone-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("common.search")}
            className="w-full rounded-xl border border-[#C8A45D]/50 bg-white py-2 pl-9 pr-3 text-sm dark:bg-[#23191E]"
          />
        </div>
      </div>

      {isLoading ? (
        <LoadingState />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-[#C8A45D]/40 bg-white shadow-sm dark:bg-[#23191E]">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#C8A45D]/30 bg-[#541C2B] text-xs uppercase text-[#FFF8E9]">
                <th className="p-3">Code</th>
                <th className="p-3">Function (EN / தமிழ்)</th>
                <th className="p-3 text-right">Base Rate</th>
                <th className="p-3 text-right">{t("functionRates.specialRate")}</th>
                <th className="p-3">{t("functionRates.effectiveDate")}</th>
                <th className="p-3">Verification</th>
                <th className="p-3">{t("common.status")}</th>
                <th className="p-3 text-right">{t("common.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {(data?.data || []).map((row) => (
                <tr key={row.id} className="border-b border-stone-100 hover:bg-[#FFF8E9]/40 dark:border-stone-800 dark:hover:bg-white/5">
                  <td className="p-3 font-mono text-xs font-semibold">{row.code}</td>
                  <td className="p-3">
                    <div className="font-semibold">{row.name_en}</div>
                    <div className="text-xs text-[#541C2B] dark:text-[#E6CE9A]">{row.name_ta}</div>
                  </td>
                  <td className="p-3 text-right font-bold">{formatINR(Number(row.base_rate_paise))}</td>
                  <td className="p-3 text-right">
                    {row.special_rate_paise ? formatINR(Number(row.special_rate_paise)) : "-"}
                  </td>
                  <td className="p-3 text-xs">{formatDateDDMMYYYY(row.effective_date)}</td>
                  <td className="p-3">
                    {row.is_verified ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                        <CheckCircle2 className="h-3 w-3" /> {t("functionRates.verified")}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                        <ShieldAlert className="h-3 w-3" /> Provisional
                      </span>
                    )}
                  </td>
                  <td className="p-3">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        row.is_active ? "bg-emerald-100 text-emerald-800" : "bg-stone-200 text-stone-600"
                      }`}
                    >
                      {row.is_active ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td className="p-3 text-right">
                    <div className="inline-flex flex-wrap justify-end gap-1.5">
                      <button
                        onClick={() => setHistoryTarget(row)}
                        className="rounded-lg border border-stone-300 p-1.5 text-xs hover:bg-stone-100 dark:border-stone-700"
                        title={t("functionRates.rateHistory")}
                      >
                        <History className="h-3.5 w-3.5" />
                      </button>
                      {canManage && (
                        <>
                          {!row.is_verified && (
                            <button
                              onClick={() =>
                                toggleMutation.mutate({ id: row.id, payload: { isVerified: true } })
                              }
                              className="rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800"
                            >
                              Verify
                            </button>
                          )}
                          <button
                            onClick={() => openEdit(row)}
                            className="rounded-lg border border-[#541C2B] p-1.5 text-xs text-[#541C2B] hover:bg-[#541C2B]/10 dark:border-[#C8A45D] dark:text-[#E6CE9A]"
                            title={t("common.edit")}
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() =>
                              toggleMutation.mutate({
                                id: row.id,
                                payload: { isActive: !row.is_active }
                              })
                            }
                            className="rounded-lg border border-stone-300 px-2 py-1 text-xs font-medium hover:bg-stone-100 dark:border-stone-700"
                          >
                            {row.is_active ? t("common.deactivate") : t("common.activate")}
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Create/Edit Modal */}
      <Modal
        open={modalOpen}
        title={editing ? `Edit Function Rate • ${editing.code}` : "Add New Function Rate"}
        onClose={() => setModalOpen(false)}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold">Function Name (English)*</label>
              <input
                required
                value={form.nameEn}
                onChange={(e) => setForm({ ...form, nameEn: e.target.value })}
                className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Function Name (Tamil)*</label>
              <input
                required
                value={form.nameTa}
                onChange={(e) => setForm({ ...form, nameTa: e.target.value })}
                className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Base Rate (INR ₹)*</label>
              <input
                type="number"
                min={0}
                step="1"
                required
                value={form.baseRateRupees}
                onChange={(e) => setForm({ ...form, baseRateRupees: e.target.value })}
                className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Special Rate (INR ₹)</label>
              <input
                type="number"
                min={0}
                step="1"
                value={form.specialRateRupees}
                onChange={(e) => setForm({ ...form, specialRateRupees: e.target.value })}
                className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Effective Date</label>
              <input
                type="date"
                value={form.effectiveDate}
                onChange={(e) => setForm({ ...form, effectiveDate: e.target.value })}
                className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Reason for Change</label>
              <input
                value={form.reason}
                onChange={(e) => setForm({ ...form, reason: e.target.value })}
                placeholder="e.g. Temple committee annual revision"
                className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
              />
            </div>
          </div>

          <div className="flex items-center gap-6 text-sm">
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.isVerified}
                onChange={(e) => setForm({ ...form, isVerified: e.target.checked })}
              />
              Verified Official Rate
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
              />
              Active for Bookings
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border px-4 py-2 text-sm"
            >
              {t("common.cancel")}
            </button>
            <button
              type="submit"
              disabled={saveMutation.isPending}
              className="rounded-xl bg-[#541C2B] px-5 py-2 text-sm font-semibold text-[#FFF8E9]"
            >
              {t("common.save")}
            </button>
          </div>
        </form>
      </Modal>

      {/* Rate History Modal */}
      <Modal
        open={Boolean(historyTarget)}
        title={`Rate History • ${historyTarget?.name_en || ""}`}
        onClose={() => setHistoryTarget(null)}
      >
        {historyQuery.isLoading ? (
          <LoadingState />
        ) : (
          <div className="space-y-2 text-xs">
            {(historyQuery.data?.data || []).length === 0 ? (
              <p className="text-stone-500">No rate changes recorded yet.</p>
            ) : (
              (historyQuery.data?.data || []).map((h) => (
                <div key={String(h.id)} className="rounded-xl border border-[#C8A45D]/40 p-3">
                  <div className="flex justify-between font-semibold">
                    <span>
                      {h.old_rate_paise !== null ? formatINR(Number(h.old_rate_paise)) : "New"} →{" "}
                      <span className="text-[#541C2B] dark:text-[#E6CE9A]">
                        {formatINR(Number(h.new_rate_paise))}
                      </span>
                    </span>
                    <span>Effective: {formatDateDDMMYYYY(String(h.effective_date))}</span>
                  </div>
                  <div className="mt-1 text-stone-500">
                    {String(h.reason || "-")} • By: {String(h.changed_by_name || "System")}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
