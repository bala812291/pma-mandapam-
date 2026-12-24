import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ArrowLeftRight, Plus, CheckCircle2, FileText } from "lucide-react";
import { apiFetch } from "../lib/api";
import { formatDateDDMMYYYY, formatINR, getTodayIST, rupeesToPaise } from "../../shared/calculations";
import { ErrorBanner, LoadingState, Modal, PageHeader, SuccessBanner } from "../components/ui/CommonUi";

export function AccountsPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const today = getTodayIST();

  const [addOpen, setAddOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [ledgerAccountId, setLedgerAccountId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [accForm, setAccForm] = useState({
    nameEn: "",
    nameTa: "",
    accountType: "other" as "cash" | "bank" | "other",
    openingBalanceRupees: "0"
  });

  const [txForm, setTxForm] = useState({
    fromAccountId: "",
    toAccountId: "",
    amountRupees: "",
    transferDate: today,
    notes: ""
  });

  const accountsQuery = useQuery<{ data: Array<Record<string, unknown>> }>({
    queryKey: ["accounts"],
    queryFn: () => apiFetch("/api/finance/accounts")
  });

  const reconciliationQuery = useQuery<{ data: Array<Record<string, unknown>> }>({
    queryKey: ["accounts-reconciliation"],
    queryFn: () => apiFetch("/api/finance/accounts/reconciliation")
  });

  const ledgerQuery = useQuery<{ data: Array<Record<string, unknown>> }>({
    queryKey: ["account-ledger", ledgerAccountId],
    enabled: Boolean(ledgerAccountId),
    queryFn: () => apiFetch(`/api/finance/accounts/${ledgerAccountId}/ledger`)
  });

  const createAccMutation = useMutation({
    mutationFn: () =>
      apiFetch("/api/finance/accounts", {
        method: "POST",
        body: JSON.stringify({
          nameEn: accForm.nameEn,
          nameTa: accForm.nameTa,
          accountType: accForm.accountType,
          openingBalancePaise: rupeesToPaise(accForm.openingBalanceRupees || "0")
        })
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["accounts"] });
      qc.invalidateQueries({ queryKey: ["accounts-reconciliation"] });
      setAddOpen(false);
      setSuccess("Account created.");
    },
    onError: (err) => setError((err as Error).message)
  });

  const transferMutation = useMutation({
    mutationFn: () =>
      apiFetch("/api/finance/accounts/transfer", {
        method: "POST",
        body: JSON.stringify({
          fromAccountId: txForm.fromAccountId,
          toAccountId: txForm.toAccountId,
          amountPaise: rupeesToPaise(txForm.amountRupees),
          transferDate: txForm.transferDate,
          notes: txForm.notes
        })
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["accounts"] });
      qc.invalidateQueries({ queryKey: ["accounts-reconciliation"] });
      qc.invalidateQueries({ queryKey: ["dashboard-summary"] });
      setTransferOpen(false);
      setSuccess("Account transfer recorded in transaction ledger.");
    },
    onError: (err) => setError((err as Error).message)
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title={t("nav.accounts")}
        subtitle="Cash in Hand, Bank Accounts, Transfers & Ledger Reconciliation (Closing = Opening + Credits - Debits)"
        actions={
          <div className="flex gap-2">
            <button
              onClick={() => setTransferOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl border border-[#541C2B] px-4 py-2 text-sm font-semibold text-[#541C2B] dark:border-[#C8A45D] dark:text-[#E6CE9A]"
            >
              <ArrowLeftRight className="h-4 w-4" /> Transfer
            </button>
            <button
              onClick={() => setAddOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-[#541C2B] px-4 py-2 text-sm font-semibold text-[#FFF8E9]"
            >
              <Plus className="h-4 w-4" /> Add Account
            </button>
          </div>
        }
      />

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {accountsQuery.isLoading ? (
        <LoadingState />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {(accountsQuery.data?.data || []).map((a) => (
            <div key={String(a.id)} className="rounded-2xl border border-[#C8A45D]/40 bg-white p-4 shadow-sm dark:bg-[#23191E]">
              <div className="flex items-start justify-between">
                <div>
                  <div className="font-mono text-xs text-stone-500">{String(a.account_code)}</div>
                  <h3 className="text-base font-bold text-[#541C2B] dark:text-[#E6CE9A]">{String(a.name_en)}</h3>
                  <div className="text-xs text-stone-500">{String(a.name_ta)}</div>
                </div>
                <span className="rounded-full bg-[#FFF8E9] px-2.5 py-0.5 text-xs font-semibold uppercase text-[#541C2B]">
                  {String(a.account_type)}
                </span>
              </div>
              <div className="mt-4 space-y-1 text-xs">
                <div className="flex justify-between"><span>Opening Balance:</span><span>{formatINR(Number(a.opening_balance_paise))}</span></div>
                <div className="flex justify-between text-emerald-700"><span>Credits (+):</span><span>{formatINR(Number(a.total_credits_paise))}</span></div>
                <div className="flex justify-between text-rose-700"><span>Debits (-):</span><span>{formatINR(Number(a.total_debits_paise))}</span></div>
                <div className="flex justify-between border-t pt-1.5 text-sm font-bold">
                  <span>Closing Balance:</span>
                  <span className="text-[#541C2B] dark:text-[#E6CE9A]">{formatINR(Number(a.closing_balance_paise))}</span>
                </div>
              </div>
              <button
                onClick={() => setLedgerAccountId(String(a.id))}
                className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#C8A45D] py-1.5 text-xs font-semibold hover:bg-[#FFF8E9] dark:hover:bg-white/5"
              >
                <FileText className="h-3.5 w-3.5" /> View Account Ledger
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Reconciliation Table */}
      <div className="rounded-2xl border border-[#C8A45D]/40 bg-white p-4 shadow-sm dark:bg-[#23191E]">
        <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-[#541C2B] dark:text-[#E6CE9A]">
          <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Ledger Reconciliation Summary
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b bg-[#541C2B] text-[#FFF8E9]">
                <th className="p-2.5">Account</th>
                <th className="p-2.5 text-right">Txns</th>
                <th className="p-2.5 text-right">Opening</th>
                <th className="p-2.5 text-right">Ledger Credits</th>
                <th className="p-2.5 text-right">Ledger Debits</th>
                <th className="p-2.5 text-right">Reconciled Closing</th>
              </tr>
            </thead>
            <tbody>
              {(reconciliationQuery.data?.data || []).map((r) => (
                <tr key={String(r.id)} className="border-b border-stone-100 dark:border-stone-800">
                  <td className="p-2.5 font-semibold">{String(r.name_en)}</td>
                  <td className="p-2.5 text-right">{String(r.transaction_count)}</td>
                  <td className="p-2.5 text-right">{formatINR(Number(r.opening_balance_paise))}</td>
                  <td className="p-2.5 text-right text-emerald-700">{formatINR(Number(r.ledger_credits_paise))}</td>
                  <td className="p-2.5 text-right text-rose-700">{formatINR(Number(r.ledger_debits_paise))}</td>
                  <td className="p-2.5 text-right font-bold">{formatINR(Number(r.computed_closing_paise))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Account Modal */}
      <Modal open={addOpen} title="Add Financial Account" onClose={() => setAddOpen(false)} maxWidth="max-w-md">
        <form onSubmit={(e) => { e.preventDefault(); createAccMutation.mutate(); }} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-semibold">Account Name (English)*</label>
            <input required value={accForm.nameEn} onChange={(e) => setAccForm({ ...accForm, nameEn: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm dark:bg-[#2A1D23]" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Account Name (Tamil)*</label>
            <input required value={accForm.nameTa} onChange={(e) => setAccForm({ ...accForm, nameTa: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm dark:bg-[#2A1D23]" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Type</label>
            <select value={accForm.accountType} onChange={(e) => setAccForm({ ...accForm, accountType: e.target.value as "cash" | "bank" | "other" })} className="w-full rounded-xl border px-3 py-2 text-sm dark:bg-[#2A1D23]">
              <option value="cash">Cash</option>
              <option value="bank">Bank</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Opening Balance (₹)</label>
            <input type="number" value={accForm.openingBalanceRupees} onChange={(e) => setAccForm({ ...accForm, openingBalanceRupees: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm dark:bg-[#2A1D23]" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setAddOpen(false)} className="rounded-xl border px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="rounded-xl bg-[#541C2B] px-4 py-2 text-sm font-semibold text-white">Create</button>
          </div>
        </form>
      </Modal>

      {/* Transfer Modal */}
      <Modal open={transferOpen} title="Transfer Between Accounts" onClose={() => setTransferOpen(false)} maxWidth="max-w-md">
        <form onSubmit={(e) => { e.preventDefault(); transferMutation.mutate(); }} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-semibold">From Account*</label>
            <select required value={txForm.fromAccountId} onChange={(e) => setTxForm({ ...txForm, fromAccountId: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm dark:bg-[#2A1D23]">
              <option value="">-- Select --</option>
              {(accountsQuery.data?.data || []).map((a) => <option key={String(a.id)} value={String(a.id)}>{String(a.name_en)}</option>)}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">To Account*</label>
            <select required value={txForm.toAccountId} onChange={(e) => setTxForm({ ...txForm, toAccountId: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm dark:bg-[#2A1D23]">
              <option value="">-- Select --</option>
              {(accountsQuery.data?.data || []).map((a) => <option key={String(a.id)} value={String(a.id)}>{String(a.name_en)}</option>)}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Amount (₹)*</label>
            <input type="number" min={1} required value={txForm.amountRupees} onChange={(e) => setTxForm({ ...txForm, amountRupees: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm dark:bg-[#2A1D23]" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Transfer Date*</label>
            <input type="date" required value={txForm.transferDate} onChange={(e) => setTxForm({ ...txForm, transferDate: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm dark:bg-[#2A1D23]" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Notes</label>
            <input value={txForm.notes} onChange={(e) => setTxForm({ ...txForm, notes: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm dark:bg-[#2A1D23]" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setTransferOpen(false)} className="rounded-xl border px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="rounded-xl bg-[#541C2B] px-4 py-2 text-sm font-semibold text-white">Execute Transfer</button>
          </div>
        </form>
      </Modal>

      {/* Account Ledger Modal */}
      <Modal open={Boolean(ledgerAccountId)} title="Account Transaction Ledger" onClose={() => setLedgerAccountId(null)} maxWidth="max-w-3xl">
        {ledgerQuery.isLoading ? (
          <LoadingState />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b bg-[#541C2B] text-[#FFF8E9]">
                  <th className="p-2">Txn Code</th>
                  <th className="p-2">Date</th>
                  <th className="p-2">Category</th>
                  <th className="p-2">Description</th>
                  <th className="p-2 text-right">Credit</th>
                  <th className="p-2 text-right">Debit</th>
                </tr>
              </thead>
              <tbody>
                {(ledgerQuery.data?.data || []).map((t) => (
                  <tr key={String(t.id)} className="border-b border-stone-100 dark:border-stone-800">
                    <td className="p-2 font-mono">{String(t.txn_code)}</td>
                    <td className="p-2">{formatDateDDMMYYYY(String(t.txn_date))}</td>
                    <td className="p-2">{String(t.category)}</td>
                    <td className="p-2">{String(t.description)}</td>
                    <td className="p-2 text-right font-semibold text-emerald-700">
                      {t.direction === "credit" ? formatINR(Number(t.amount_paise)) : "-"}
                    </td>
                    <td className="p-2 text-right font-semibold text-rose-700">
                      {t.direction === "debit" ? formatINR(Number(t.amount_paise)) : "-"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>
    </div>
  );
}
