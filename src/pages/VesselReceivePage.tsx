import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { PackagePlus, IndianRupee, Search, FileText } from "lucide-react";
import { apiFetch } from "../lib/api";
import {
  formatDateDDMMYYYY,
  formatINR,
  getTodayIST,
  paiseToRupees,
  rupeesToPaise
} from "../../shared/calculations";
import {
  ErrorBanner,
  LoadingState,
  Modal,
  PageHeader,
  ReceiptPreviewModal,
  type ReceiptRecord,
  StatusBadge,
  SuccessBanner
} from "../components/ui/CommonUi";

export function VesselReceivePage() {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const today = getTodayIST();

  const [search, setSearch] = useState("");
  const [selectedIssueId, setSelectedIssueId] = useState<string | null>(null);
  const [returnDate, setReturnDate] = useState(today);
  const [returnNotes, setReturnNotes] = useState("");
  const [itemInputs, setItemInputs] = useState<
    Record<string, { usable: number; damaged: number; missing: number }>
  >({});

  const [payIssue, setPayIssue] = useState<Record<string, unknown> | null>(null);
  const [payForm, setPayForm] = useState({
    amountRupees: "",
    paymentDate: today,
    paymentMode: "cash",
    transactionRef: ""
  });

  const [receipt, setReceipt] = useState<ReceiptRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const issuesQuery = useQuery<{ data: Array<Record<string, unknown>> }>({
    queryKey: ["vessel-issues", search],
    queryFn: () =>
      apiFetch(`/api/vessel-issues${search ? `?search=${encodeURIComponent(search)}` : ""}`)
  });

  const detailQuery = useQuery<{
    data: Record<string, unknown>;
    items: Array<Record<string, unknown>>;
    receipts: ReceiptRecord[];
  }>({
    queryKey: ["vessel-issue-detail", selectedIssueId],
    enabled: Boolean(selectedIssueId),
    queryFn: () => apiFetch(`/api/vessel-issues/${selectedIssueId}`)
  });

  const returnMutation = useMutation({
    mutationFn: () => {
      const items = (detailQuery.data?.items || [])
        .map((it) => {
          const id = String(it.id);
          const inp = itemInputs[id] || { usable: 0, damaged: 0, missing: 0 };
          return {
            issueItemId: id,
            returnedUsableQty: inp.usable,
            damagedQty: inp.damaged,
            missingQty: inp.missing
          };
        })
        .filter((x) => x.returnedUsableQty + x.damagedQty + x.missingQty > 0);

      return apiFetch<{ data: { returnCode: string; receipt: ReceiptRecord } }>(
        `/api/vessel-issues/${selectedIssueId}/returns`,
        {
          method: "POST",
          body: JSON.stringify({
            returnDate,
            notes: returnNotes,
            language: i18n.language === "ta" ? "ta" : "en",
            items
          })
        }
      );
    },
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["vessel-issues"] });
      qc.invalidateQueries({ queryKey: ["vessel-issue-detail"] });
      qc.invalidateQueries({ queryKey: ["vessels"] });
      qc.invalidateQueries({ queryKey: ["dashboard-summary"] });
      setSelectedIssueId(null);
      setItemInputs({});
      setSuccess(`Vessel return ${res.data.returnCode} recorded and stock updated.`);
      if (res.data.receipt) setReceipt(res.data.receipt);
    },
    onError: (err) => setError((err as Error).message)
  });

  const payMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ data: { receipt: ReceiptRecord } }>(
        `/api/vessel-issues/${payIssue!.id}/payments`,
        {
          method: "POST",
          body: JSON.stringify({
            amountPaise: rupeesToPaise(payForm.amountRupees),
            paymentDate: payForm.paymentDate,
            paymentMode: payForm.paymentMode,
            transactionRef: payForm.transactionRef || undefined,
            idempotencyKey: `vpay-${payIssue!.id}-${Date.now()}`,
            language: i18n.language === "ta" ? "ta" : "en"
          })
        }
      ),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["vessel-issues"] });
      qc.invalidateQueries({ queryKey: ["dashboard-summary"] });
      setPayIssue(null);
      setSuccess("Vessel rental payment recorded.");
      if (res.data.receipt) setReceipt(res.data.receipt);
    },
    onError: (err) => setError((err as Error).message)
  });

  async function openReceipt(issueId: string) {
    const res = await apiFetch<{ receipts: ReceiptRecord[] }>(`/api/vessel-issues/${issueId}`);
    if (res.receipts?.[0]) setReceipt(res.receipts[0]);
    else setError("No receipt found for this issue.");
  }

  return (
    <div>
      <PageHeader title={t("vesselReceive.title")} subtitle={t("vesselReceive.subtitle")} />

      <div className="mb-4 rounded-xl border border-[#C8A45D]/50 bg-[#FFF8E9] p-3 text-xs text-[#541C2B] dark:bg-[#2A1D23] dark:text-[#E6CE9A]">
        {t("vesselReceive.stockRuleNote")}
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      <div className="mb-4 flex items-center gap-2">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-stone-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search issue ID, customer name, mobile..."
            className="w-full rounded-xl border border-[#C8A45D]/50 bg-white py-2 pl-9 pr-3 text-sm dark:bg-[#23191E]"
          />
        </div>
      </div>

      {issuesQuery.isLoading ? (
        <LoadingState />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-[#C8A45D]/40 bg-white shadow-sm dark:bg-[#23191E]">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-[#C8A45D]/30 bg-[#541C2B] text-xs uppercase text-[#FFF8E9]">
                <th className="p-3">Issue ID</th>
                <th className="p-3">Customer</th>
                <th className="p-3">Dates / Days</th>
                <th className="p-3 text-right">Total Rental</th>
                <th className="p-3 text-right">Paid</th>
                <th className="p-3 text-right">Balance</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {(issuesQuery.data?.data || []).length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-stone-500">
                    {t("common.noData")}
                  </td>
                </tr>
              ) : (
                (issuesQuery.data?.data || []).map((vi) => (
                  <tr key={String(vi.id)} className="border-b border-stone-100 hover:bg-[#FFF8E9]/40 dark:border-stone-800">
                    <td className="p-3 font-mono text-xs font-bold">{String(vi.issue_code)}</td>
                    <td className="p-3">
                      <div className="font-semibold">{String(vi.customer_name)}</div>
                      <div className="text-xs text-stone-500">{String(vi.contact_number)}</div>
                    </td>
                    <td className="p-3 text-xs">
                      <div>Out: {formatDateDDMMYYYY(String(vi.issue_date))}</div>
                      <div>Due: {formatDateDDMMYYYY(String(vi.expected_return_date))} ({String(vi.rental_days)}d)</div>
                    </td>
                    <td className="p-3 text-right font-semibold">{formatINR(Number(vi.total_rental_paise))}</td>
                    <td className="p-3 text-right text-emerald-700 font-semibold">{formatINR(Number(vi.total_paid_paise))}</td>
                    <td className="p-3 text-right text-rose-700 font-bold">{formatINR(Number(vi.balance_paise))}</td>
                    <td className="p-3 space-y-1">
                      <div><StatusBadge status={String(vi.issue_status)} /></div>
                      <div><StatusBadge status={String(vi.payment_status)} /></div>
                    </td>
                    <td className="p-3 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        <button
                          onClick={() => openReceipt(String(vi.id))}
                          className="rounded-lg border border-stone-300 p-1.5 hover:bg-stone-100 dark:border-stone-700"
                          title="Latest Receipt"
                        >
                          <FileText className="h-3.5 w-3.5" />
                        </button>
                        {vi.issue_status !== "returned" && vi.issue_status !== "closed" && (
                          <button
                            onClick={() => {
                              setSelectedIssueId(String(vi.id));
                              setItemInputs({});
                              setReturnDate(today);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#541C2B] px-2.5 py-1 text-xs font-semibold text-white"
                          >
                            <PackagePlus className="h-3.5 w-3.5" /> Receive
                          </button>
                        )}
                        {Number(vi.balance_paise) > 0 && (
                          <button
                            onClick={() => {
                              setPayIssue(vi);
                              setPayForm({
                                amountRupees: String(paiseToRupees(Number(vi.balance_paise))),
                                paymentDate: today,
                                paymentMode: "cash",
                                transactionRef: ""
                              });
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white"
                          >
                            <IndianRupee className="h-3 w-3" /> Collect
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Return Recording Modal */}
      <Modal
        open={Boolean(selectedIssueId)}
        title={`Record Vessel Return • ${String(detailQuery.data?.data?.issue_code || "")}`}
        onClose={() => setSelectedIssueId(null)}
        maxWidth="max-w-3xl"
      >
        {detailQuery.isLoading ? (
          <LoadingState />
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              returnMutation.mutate();
            }}
            className="space-y-4"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold">{t("vesselReceive.returnDate")}*</label>
                <input
                  type="date"
                  required
                  value={returnDate}
                  onChange={(e) => setReturnDate(e.target.value)}
                  className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">{t("common.notes")}</label>
                <input
                  value={returnNotes}
                  onChange={(e) => setReturnNotes(e.target.value)}
                  className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
                />
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-[#C8A45D]/40">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-[#541C2B] text-[#FFF8E9]">
                    <th className="p-2.5">Vessel</th>
                    <th className="p-2.5 text-right">Issued</th>
                    <th className="p-2.5 text-right">Prev Ret</th>
                    <th className="p-2.5 text-right">Pending</th>
                    <th className="p-2.5 text-right">Usable Ret</th>
                    <th className="p-2.5 text-right">Damaged</th>
                    <th className="p-2.5 text-right">Missing</th>
                  </tr>
                </thead>
                <tbody>
                  {(detailQuery.data?.items || []).map((it) => {
                    const id = String(it.id);
                    const pending = Number(it.remaining_qty);
                    const cur = itemInputs[id] || { usable: 0, damaged: 0, missing: 0 };
                    const prevRet = Number(it.returned_usable_qty) + Number(it.damaged_qty);

                    return (
                      <tr key={id} className="border-b border-stone-100 dark:border-stone-800">
                        <td className="p-2.5 font-semibold">{String(it.vessel_name_ta_snapshot)}</td>
                        <td className="p-2.5 text-right">{String(it.issued_qty)}</td>
                        <td className="p-2.5 text-right">{prevRet}</td>
                        <td className="p-2.5 text-right font-bold text-amber-700">{pending}</td>
                        <td className="p-2.5 text-right">
                          <input
                            type="number"
                            min={0}
                            max={pending}
                            disabled={pending === 0}
                            value={cur.usable}
                            onChange={(e) =>
                              setItemInputs({
                                ...itemInputs,
                                [id]: { ...cur, usable: Math.max(0, Number(e.target.value)) }
                              })
                            }
                            className="w-16 rounded border px-1.5 py-1 text-right dark:bg-[#2A1D23]"
                          />
                        </td>
                        <td className="p-2.5 text-right">
                          <input
                            type="number"
                            min={0}
                            max={pending}
                            disabled={pending === 0}
                            value={cur.damaged}
                            onChange={(e) =>
                              setItemInputs({
                                ...itemInputs,
                                [id]: { ...cur, damaged: Math.max(0, Number(e.target.value)) }
                              })
                            }
                            className="w-16 rounded border px-1.5 py-1 text-right dark:bg-[#2A1D23]"
                          />
                        </td>
                        <td className="p-2.5 text-right">
                          <input
                            type="number"
                            min={0}
                            max={pending}
                            disabled={pending === 0}
                            value={cur.missing}
                            onChange={(e) =>
                              setItemInputs({
                                ...itemInputs,
                                [id]: { ...cur, missing: Math.max(0, Number(e.target.value)) }
                              })
                            }
                            className="w-16 rounded border px-1.5 py-1 text-right dark:bg-[#2A1D23]"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setSelectedIssueId(null)} className="rounded-xl border px-4 py-2 text-sm">
                Cancel
              </button>
              <button
                type="submit"
                disabled={returnMutation.isPending}
                className="rounded-xl bg-[#541C2B] px-5 py-2 text-sm font-semibold text-white"
              >
                Save Return & Update Stock
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Vessel Payment Modal */}
      <Modal
        open={Boolean(payIssue)}
        title={`Collect Vessel Rental • ${String(payIssue?.issue_code || "")}`}
        onClose={() => setPayIssue(null)}
        maxWidth="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            payMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="rounded-xl bg-[#FFF8E9] p-3 text-xs dark:bg-[#2A1D23]">
            Balance Due: <strong className="text-rose-700">{formatINR(Number(payIssue?.balance_paise || 0))}</strong>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Amount (₹)*</label>
            <input
              type="number"
              min={1}
              required
              value={payForm.amountRupees}
              onChange={(e) => setPayForm({ ...payForm, amountRupees: e.target.value })}
              className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Payment Mode</label>
            <select
              value={payForm.paymentMode}
              onChange={(e) => setPayForm({ ...payForm, paymentMode: e.target.value })}
              className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
            >
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              <option value="bank_transfer">Bank Transfer</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Transaction Ref</label>
            <input
              value={payForm.transactionRef}
              onChange={(e) => setPayForm({ ...payForm, transactionRef: e.target.value })}
              className="w-full rounded-xl border border-[#C8A45D]/50 px-3 py-2 text-sm dark:bg-[#2A1D23]"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setPayIssue(null)} className="rounded-xl border px-4 py-2 text-sm">
              Cancel
            </button>
            <button type="submit" disabled={payMutation.isPending} className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white">
              Collect Rental
            </button>
          </div>
        </form>
      </Modal>

      <ReceiptPreviewModal receipt={receipt} onClose={() => setReceipt(null)} />
    </div>
  );
}
