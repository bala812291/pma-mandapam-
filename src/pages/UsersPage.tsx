import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { UserPlus, KeyRound } from "lucide-react";
import { apiFetch } from "../lib/api";
import { formatDateTimeIST } from "../../shared/calculations";
import { ErrorBanner, LoadingState, Modal, PageHeader, SuccessBanner } from "../components/ui/CommonUi";

export function UsersPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [resetUser, setResetUser] = useState<Record<string, unknown> | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [form, setForm] = useState({
    email: "",
    fullName: "",
    phone: "",
    roleCode: "staff",
    password: ""
  });

  const usersQuery = useQuery<{ data: Array<Record<string, unknown>> }>({
    queryKey: ["admin-users"],
    queryFn: () => apiFetch("/api/admin/users")
  });

  const loginHistoryQuery = useQuery<{ data: Array<Record<string, unknown>> }>({
    queryKey: ["login-history"],
    queryFn: () => apiFetch("/api/auth/login-history")
  });

  const createMutation = useMutation({
    mutationFn: () => apiFetch("/api/admin/users", { method: "POST", body: JSON.stringify(form) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-users"] });
      setCreateOpen(false);
      setForm({ email: "", fullName: "", phone: "", roleCode: "staff", password: "" });
      setSuccess("Administrator account created.");
    },
    onError: (err) => setError((err as Error).message)
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Record<string, unknown> }) =>
      apiFetch(`/api/admin/users/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-users"] });
      setResetUser(null);
      setNewPassword("");
      setSuccess("Administrator account updated.");
    },
    onError: (err) => setError((err as Error).message)
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("nav.users")}
        subtitle="Role-based administrator accounts & login history (No public registration)"
        actions={
          <button onClick={() => setCreateOpen(true)} className="inline-flex items-center gap-2 rounded-xl bg-[#541C2B] px-4 py-2.5 text-sm font-semibold text-[#FFF8E9]">
            <UserPlus className="h-4 w-4" /> Add Admin User
          </button>
        }
      />

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {usersQuery.isLoading ? (
        <LoadingState />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-[#C8A45D]/40 bg-white shadow-sm dark:bg-[#23191E]">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b bg-[#541C2B] text-xs uppercase text-[#FFF8E9]">
                <th className="p-3">Full Name</th>
                <th className="p-3">Email</th>
                <th className="p-3">Role</th>
                <th className="p-3">Last Login</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {(usersQuery.data?.data || []).map((u) => (
                <tr key={String(u.id)} className="border-b border-stone-100 dark:border-stone-800">
                  <td className="p-3 font-semibold">{String(u.full_name)}</td>
                  <td className="p-3">{String(u.email)}</td>
                  <td className="p-3">
                    <select
                      value={String(u.role_code)}
                      onChange={(e) =>
                        updateMutation.mutate({ id: String(u.id), payload: { roleCode: e.target.value } })
                      }
                      className="rounded-lg border px-2 py-1 text-xs dark:bg-[#2A1D23]"
                    >
                      <option value="super_admin">Super Admin</option>
                      <option value="temple_admin">Temple Admin</option>
                      <option value="accountant">Accountant</option>
                      <option value="booking_manager">Booking Manager</option>
                      <option value="staff">Staff</option>
                    </select>
                  </td>
                  <td className="p-3 text-xs">{u.last_login_at ? formatDateTimeIST(String(u.last_login_at)) : "Never"}</td>
                  <td className="p-3">
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${u.is_active ? "bg-emerald-100 text-emerald-800" : "bg-stone-200 text-stone-700"}`}>
                      {u.is_active ? "Active" : "Disabled"}
                    </span>
                  </td>
                  <td className="p-3 text-right">
                    <div className="inline-flex gap-1.5">
                      <button
                        onClick={() => setResetUser(u)}
                        className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs"
                        title="Reset Password"
                      >
                        <KeyRound className="h-3 w-3" /> Reset PW
                      </button>
                      <button
                        onClick={() =>
                          updateMutation.mutate({ id: String(u.id), payload: { isActive: !u.is_active } })
                        }
                        className="rounded-lg border px-2 py-1 text-xs"
                      >
                        {u.is_active ? "Disable" : "Enable"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Login History */}
      <div className="rounded-2xl border border-[#C8A45D]/40 bg-white p-4 shadow-sm dark:bg-[#23191E]">
        <h3 className="mb-3 text-sm font-bold text-[#541C2B] dark:text-[#E6CE9A]">Recent Login History</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b text-stone-500">
                <th className="p-2">Time (IST)</th>
                <th className="p-2">Email</th>
                <th className="p-2">Status</th>
                <th className="p-2">IP</th>
                <th className="p-2">Details</th>
              </tr>
            </thead>
            <tbody>
              {(loginHistoryQuery.data?.data || []).slice(0, 20).map((lh) => (
                <tr key={String(lh.id)} className="border-b border-stone-100 dark:border-stone-800">
                  <td className="p-2">{formatDateTimeIST(String(lh.created_at))}</td>
                  <td className="p-2">{String(lh.email)}</td>
                  <td className="p-2 uppercase font-semibold">{String(lh.status)}</td>
                  <td className="p-2">{String(lh.ip_address || "-")}</td>
                  <td className="p-2">{String(lh.failure_reason || "-")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create User Modal */}
      <Modal open={createOpen} title="Create Authorized Admin User" onClose={() => setCreateOpen(false)}>
        <form onSubmit={(e) => { e.preventDefault(); createMutation.mutate(); }} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold">Full Name*</label>
              <input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm dark:bg-[#2A1D23]" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Email*</label>
              <input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm dark:bg-[#2A1D23]" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Role*</label>
              <select value={form.roleCode} onChange={(e) => setForm({ ...form, roleCode: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm dark:bg-[#2A1D23]">
                <option value="super_admin">Super Admin</option>
                <option value="temple_admin">Temple Admin</option>
                <option value="accountant">Accountant</option>
                <option value="booking_manager">Booking Manager</option>
                <option value="staff">Staff</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Initial Password (min 8 chars)*</label>
              <input type="password" required minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="w-full rounded-xl border px-3 py-2 text-sm dark:bg-[#2A1D23]" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="rounded-xl border px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="rounded-xl bg-[#541C2B] px-5 py-2 text-sm font-semibold text-white">Create Admin</button>
          </div>
        </form>
      </Modal>

      {/* Password Reset Modal */}
      <Modal open={Boolean(resetUser)} title={`Reset Password • ${String(resetUser?.email || "")}`} onClose={() => setResetUser(null)} maxWidth="max-w-sm">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (resetUser) updateMutation.mutate({ id: String(resetUser.id), payload: { newPassword } });
          }}
          className="space-y-3"
        >
          <div>
            <label className="mb-1 block text-xs font-semibold">New Password (min 8 chars)*</label>
            <input type="password" required minLength={8} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm dark:bg-[#2A1D23]" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setResetUser(null)} className="rounded-xl border px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="rounded-xl bg-[#541C2B] px-4 py-2 text-sm font-semibold text-white">Update Password</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
