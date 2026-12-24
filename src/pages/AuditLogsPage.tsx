import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Search, Shield } from "lucide-react";
import { apiFetch } from "../lib/api";
import { formatDateTimeIST } from "../../shared/calculations";
import { LoadingState, PageHeader } from "../components/ui/CommonUi";

export function AuditLogsPage() {
  const { t } = useTranslation();
  const [moduleFilter, setModuleFilter] = useState("");
  const [search, setSearch] = useState("");

  const query = useQuery<{ data: Array<Record<string, unknown>> }>({
    queryKey: ["audit-logs", moduleFilter, search],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (moduleFilter) qs.set("module", moduleFilter);
      if (search) qs.set("search", search);
      return apiFetch(`/api/admin/audit-logs?${qs.toString()}`);
    }
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("nav.auditLogs")}
        subtitle="Immutable system & financial audit trail (cannot be edited or deleted)"
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-stone-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search user email or action..."
            className="w-full rounded-xl border border-[#C8A45D]/50 bg-white py-2 pl-9 pr-3 text-sm dark:bg-[#23191E]"
          />
        </div>
        <select
          value={moduleFilter}
          onChange={(e) => setModuleFilter(e.target.value)}
          className="rounded-xl border border-[#C8A45D]/50 bg-white px-3 py-2 text-sm dark:bg-[#23191E]"
        >
          <option value="">All Modules</option>
          <option value="auth">Auth</option>
          <option value="bookings">Bookings</option>
          <option value="function_rates">Function Rates</option>
          <option value="vessels">Vessels</option>
          <option value="vessel_issues">Vessel Issues</option>
          <option value="vessel_returns">Vessel Returns</option>
          <option value="payments">Payments</option>
          <option value="income">Income</option>
          <option value="expenses">Expenses</option>
          <option value="donations">Donations</option>
          <option value="accounts">Accounts</option>
          <option value="users">Users</option>
          <option value="settings">Settings</option>
        </select>
      </div>

      {query.isLoading ? (
        <LoadingState />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-[#C8A45D]/40 bg-white shadow-sm dark:bg-[#23191E]">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b bg-[#541C2B] text-[#FFF8E9]">
                <th className="p-3">Time (IST)</th>
                <th className="p-3">Admin</th>
                <th className="p-3">Module</th>
                <th className="p-3">Action</th>
                <th className="p-3">Details</th>
              </tr>
            </thead>
            <tbody>
              {(query.data?.data || []).map((log) => (
                <tr key={String(log.id)} className="border-b border-stone-100 dark:border-stone-800">
                  <td className="p-3 whitespace-nowrap">{formatDateTimeIST(String(log.created_at))}</td>
                  <td className="p-3">
                    <div className="font-semibold">{String(log.user_email || "System")}</div>
                    <div className="text-[11px] text-stone-500">{String(log.user_role || "")}</div>
                  </td>
                  <td className="p-3">
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF8E9] px-2 py-0.5 font-semibold text-[#541C2B]">
                      <Shield className="h-3 w-3" /> {String(log.module)}
                    </span>
                  </td>
                  <td className="p-3 font-mono font-semibold">{String(log.action)}</td>
                  <td className="p-3 max-w-md truncate font-mono text-[11px] text-stone-600 dark:text-stone-300">
                    {JSON.stringify(log.details_json || {})}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
