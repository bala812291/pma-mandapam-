import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Plus, Edit2, History, SlidersHorizontal, Search, AlertTriangle } from "lucide-react";
import { apiFetch } from "../lib/api";
import { formatDateTimeIST, formatINR, paiseToRupees, rupeesToPaise } from "../../shared/calculations";
import {
  ErrorBanner,
  LoadingState,
  Modal,
  PageHeader,
  SuccessBanner
} from "../components/ui/CommonUi";
import { useAuth } from "../context/AuthContext";

interface VesselRow {
  id: string;
  vessel_code: string;
  name_ta: string;
  name_en: string | null;
  category: string;
  initial_stock: number;
  available_stock: number;
  damaged_stock: number;
  missing_stock: number;
  currently_issued_qty: number;
  daily_rate_paise: string | null;
  rate_configured: boolean;
  description: string | null;
  is_active: boolean;
}

export function VesselsPage() {
  const { t } = useTranslation();
  const { hasPermission } = useAuth();
  const canManage = hasPermission("vessels.manage");
  const qc = useQueryClient();

  const [search, setSearch] = useState("");
  const [editModal, setEditModal] = useState(false);
  const [editing, setEditing] = useState<VesselRow | null>(null);
  const [stockTarget, setStockTarget] = useState<VesselRow | null>(null);
  const [historyTarget, setHistoryTarget] = useState<VesselRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [form, setForm] = useState({
    nameTa: "",
    nameEn: "",
    category: "Cooking Vessels",
    initialStock: "1",
    dailyRateRupees: "",
    description: "",
    isActive: true
  });

  const [stockForm, setStockForm] = useState({
    delta: "1",
    reason: "",
    target: "available" as "available" | "repair_from_damaged"
  });

  const vesselsQuery = useQuery<{ data: VesselRow[] }>({
    queryKey: ["vessels", search],
    queryFn: () =>
      apiFetch(`/api/vessels${search ? `?search=${encodeURIComponent(search)}` : ""}`)
  });

  const historyQuery = useQuery<{
    movements: Array<Record<string, unknown>>;
    issues: Array<Record<string, unknown>>;
  }>({
    queryKey: ["vessel-history", historyTarget?.id],
    enabled: Boolean(historyTarget),
    queryFn: () => apiFetch(`/api/vessels/${historyTarget!.id}/history`)
  });

  const saveMutation = useMutation({
    mutationFn: () => {
      const dailyRatePaise =
        form.dailyRateRupees.trim() === "" ? null : rupeesToPaise(form.dailyRateRupees);
      if (editing) {
        return apiFetch(`/api/vessels/${editing.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            nameTa: form.nameTa,
            nameEn: form.nameEn || null,
            category: form.category,
            dailyRatePaise,
            description: form.description || null,
            isActive: form.isActive
          })
        });
      }
      return apiFetch("/api/vessels", {
        method: "POST",
        body: JSON.stringify({
          nameTa: form.nameTa,
          nameEn: form.nameEn || null,
          category: form.category,
          initialStock: Number(form.initialStock),
          dailyRatePaise,
          description: form.description || null,
          isActive: form.isActive
        })
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["vessels"] });
      setEditModal(false);
      setSuccess("Vessel master updated.");
    },
    onError: (err) => setError((err as Error).message)
  });

  const stockMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/vessels/${stockTarget!.id}/stock`, {
        method: "POST",
        body: JSON.stringify({
          delta: Number(stockForm.delta),
          reason: stockForm.reason,
          target: stockForm.target
        })
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["vessels"] });
      setStockTarget(null);
      setSuccess("Vessel stock adjusted and logged.");
    },
    onError: (err) => setError((err as Error).message)
  });

  function openAdd() {
    setEditing(null);
    setForm({
      nameTa: "",
      nameEn: "",
      category: "Cooking Vessels",
      initialStock: "1",
      dailyRateRupees: "",
      description: "",
      isActive: true
    });
    setEditModal(true);
  }

  function openEdit(v: VesselRow) {
    setEditing(v);
    setForm({
      nameTa: v.name_ta,
      nameEn: v.name_en || "",
      category: v.category,
      initialStock: String(v.initial_stock),
      dailyRateRupees: v.daily_rate_paise !== null ? String(paiseToRupees(Number(v.daily_rate_paise))) : "",
      description: v.description || "",
      isActive: v.is_active
    });
    setEditModal(true);
  }

  return (
    <div>
      <PageHeader
        title={t("vessels.title")}
        subtitle={t("vessels.subtitle")}
        actions={
          canManage && (
            <button
              onClick={openAdd}
              className="inline-flex items-center gap-2 rounded-xl bg-[#541C2B] px-4 py-2.5 text-sm font-semibold text-[#FFF8E9] shadow hover:bg-[#3D121E]"
            >
              <Plus className="h-4 w-4" />
              {t("common.add")}
            </button>
          )
        }
      />

      <div className="mb-4 rounded-xl border border-[#C8A45D]/50 bg-[#FFF8E9] p-3 text-xs font-medium text-[#541C2B] dark:bg-[#2A1D23] dark:text-[#E6CE9A]">
        {t("vessels.perDayRule")}
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      <div className="mb-4 flex items-center gap-2">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-stone-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search Tamil / English vessel name or code..."
            className="w-full rounded-xl border border-[#C8A45D]/50 bg-white py-2 pl-9 pr-3 text-sm dark:bg-[#23191E]"
          />
        </div>
      </div>

      {vesselsQuery.isLoading ? (
        <LoadingState />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-[#C8A45D]/40 bg-white shadow-sm dark:bg-[#23191E]">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-[#C8A45D]/30 bg-[#541C2B] text-xs uppercase text-[#FFF8E9]">
                <th className="p-3">ID</th>
                <th className="p-3">Vessel (தமிழ் / English)</th>
                <th className="p-3 text-right">Initial</th>
                <th className="p-3 text-right">Available</th>
                <th className="p-3 text-right">Issued</th>
                <th className="p-3 text-right">Damaged / Missing</th>
                <th className="p-3 text-right">Rate / Day</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {(vesselsQuery.data?.data || []).map((v) => (
                <tr key={v.id} className="border-b border-stone-100 hover:bg-[#FFF8E9]/40 dark:border-stone-800">
                  <td className="p-3 font-mono text-xs font-semibold">{v.vessel_code}</td>
                  <td className="p-3">
                    <div className="font-bold text-[#541C2B] dark:text-[#E6CE9A]">{v.name_ta}</div>
                    <div className="text-xs text-stone-500">
                      {v.name_en || "-"} • {v.category}
                    </div>
                  </td>
                  <td className="p-3 text-right font-medium">{v.initial_stock}</td>
                  <td className="p-3 text-right font-bold text-emerald-700 dark:text-emerald-300">
                    {v.available_stock}
                  </td>
                  <td className="p-3 text-right font-semibold text-amber-700">{v.currently_issued_qty}</td>
                  <td className="p-3 text-right text-xs">
                    <span className="text-rose-700">{v.damaged_stock}</span> /{" "}
                    <span className="text-stone-600">{v.missing_stock}</span>
                  </td>
                  <td className="p-3 text-right">
                    {v.rate_configured && v.daily_rate_paise !== null ? (
                      <span className="font-bold">{formatINR(Number(v.daily_rate_paise))}/day</span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                        <AlertTriangle className="h-3 w-3" /> {t("vessels.rateNotConfigured")}
                      </span>
                    )}
                  </td>
                  <td className="p-3 text-right">
                    <div className="inline-flex gap-1.5">
                      <button
                        onClick={() => setHistoryTarget(v)}
                        className="rounded-lg border border-stone-300 p-1.5 hover:bg-stone-100 dark:border-stone-700"
                        title={t("vessels.stockHistory")}
                      >
                        <History className="h-3.5 w-3.5" />
                      </button>
                      {canManage && (
                        <>
                          <button
                            onClick={() => {
                              setStockTarget(v);
                              setStockForm({ delta: "1", reason: "", target: "available" });
                            }}
                            className="rounded-lg border border-amber-500 p-1.5 text-amber-700 hover:bg-amber-50"
                            title={t("vessels.adjustStock")}
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => openEdit(v)}
                            className="rounded-lg border border-[#541C2B] p-1.5 text-[#541C2B] hover:bg-[#541C2B]/10 dark:border-[#C8A45D] dark:text-[#E6CE9A]"
                            title={t("common.edit")}
                          >
                            <Edit2 className="h-3.5 w-3.5" />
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

      {/* Add/Edit Vessel Modal */}
      <Modal
        open={editModal}
        title={editing ? `Edit Vessel • ${editing.vessel_code}` : "Add New Vessel"}
        onClose={() => setEditModal(false)}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold">{t("vessels.nameTa")}*</label>
              <input
                required
                value={form.nameTa}
                onChange={(e) => setForm({ ...form, nameTa: e.target.value })}
                className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">{t("vessels.nameEn")}</label>
              <input
                value={form.nameEn}
                onChange={(e) => setForm({ ...form, nameEn: e.target.value })}
                className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">{t("vessels.category")}</label>
              <input
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">{t("vessels.dailyRate")} (₹/Day)</label>
              <input
                type="number"
                min={0}
                value={form.dailyRateRupees}
                onChange={(e) => setForm({ ...form, dailyRateRupees: e.target.value })}
                placeholder="Leave empty if unconfigured"
                className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
              />
            </div>
            {!editing && (
              <div>
                <label className="mb-1 block text-xs font-semibold">{t("vessels.initialStock")}*</label>
                <input
                  type="number"
                  min={0}
                  required
                  value={form.initialStock}
                  onChange={(e) => setForm({ ...form, initialStock: e.target.value })}
                  className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
                />
              </div>
            )}
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Description</label>
            <input
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
            />
          </div>
          <label className="inline-flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
            />
            Active for Issue
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEditModal(false)} className="rounded-xl border px-4 py-2 text-sm">
              Cancel
            </button>
            <button type="submit" disabled={saveMutation.isPending} className="rounded-xl bg-[#541C2B] px-5 py-2 text-sm font-semibold text-[#FFF8E9]">
              Save Vessel
            </button>
          </div>
        </form>
      </Modal>

      {/* Adjust Stock Modal */}
      <Modal
        open={Boolean(stockTarget)}
        title={`Adjust Stock • ${stockTarget?.name_ta || ""}`}
        onClose={() => setStockTarget(null)}
        maxWidth="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            stockMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="rounded-xl bg-[#FFF8E9] p-3 text-xs dark:bg-[#2A1D23]">
            Available: <strong>{stockTarget?.available_stock}</strong> • Damaged:{" "}
            <strong>{stockTarget?.damaged_stock}</strong>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Adjustment Type</label>
            <select
              value={stockForm.target}
              onChange={(e) => setStockForm({ ...stockForm, target: e.target.value as "available" | "repair_from_damaged" })}
              className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
            >
              <option value="available">Add / Remove Stock (+/-)</option>
              <option value="repair_from_damaged">Restore Repaired Vessels from Damaged Stock</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Quantity Delta (use negative to reduce)</label>
            <input
              type="number"
              required
              value={stockForm.delta}
              onChange={(e) => setStockForm({ ...stockForm, delta: e.target.value })}
              className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Reason*</label>
            <input
              required
              value={stockForm.reason}
              onChange={(e) => setStockForm({ ...stockForm, reason: e.target.value })}
              placeholder="e.g. New purchase / Physical verification"
              className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setStockTarget(null)} className="rounded-xl border px-4 py-2 text-sm">
              Cancel
            </button>
            <button type="submit" disabled={stockMutation.isPending} className="rounded-xl bg-[#541C2B] px-4 py-2 text-sm font-semibold text-white">
              Apply Adjustment
            </button>
          </div>
        </form>
      </Modal>

      {/* Stock History Modal */}
      <Modal
        open={Boolean(historyTarget)}
        title={`Vessel History • ${historyTarget?.name_ta || ""}`}
        onClose={() => setHistoryTarget(null)}
      >
        {historyQuery.isLoading ? (
          <LoadingState />
        ) : (
          <div className="space-y-3 text-xs">
            <h4 className="font-bold text-[#541C2B] dark:text-[#E6CE9A]">Stock Movements</h4>
            {(historyQuery.data?.movements || []).map((m) => (
              <div key={String(m.id)} className="flex justify-between rounded-lg border p-2.5 dark:border-stone-700">
                <div>
                  <span className="font-semibold uppercase">{String(m.movement_type)}</span>
                  <div className="text-stone-500">{String(m.notes || "-")}</div>
                  <div className="text-[11px] text-stone-400">{formatDateTimeIST(String(m.created_at))}</div>
                </div>
                <div className="text-right">
                  <div className={`font-bold ${Number(m.quantity_delta) >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                    {Number(m.quantity_delta) >= 0 ? `+${String(m.quantity_delta)}` : String(m.quantity_delta)}
                  </div>
                  <div className="text-stone-500">Bal: {String(m.balance_after)}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}
