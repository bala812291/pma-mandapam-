import React from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { ThemeProvider } from "./context/ThemeContext";
import { AdminLayout } from "./components/layout/AdminLayout";
import { LoadingState } from "./components/ui/CommonUi";
import { LoginPage } from "./pages/LoginPage";
import { DashboardPage } from "./pages/DashboardPage";
import { BookingsPage } from "./pages/BookingsPage";
import { FunctionRatesPage } from "./pages/FunctionRatesPage";
import { VesselsPage } from "./pages/VesselsPage";
import { VesselIssuePage } from "./pages/VesselIssuePage";
import { VesselReceivePage } from "./pages/VesselReceivePage";
import { CustomersPage } from "./pages/CustomersPage";
import { PaymentsPage } from "./pages/PaymentsPage";
import { IncomePage } from "./pages/IncomePage";
import { ExpensesPage } from "./pages/ExpensesPage";
import { DonationsPage } from "./pages/DonationsPage";
import { AccountsPage } from "./pages/AccountsPage";
import { ReportsPage } from "./pages/ReportsPage";
import { FestivalsPage } from "./pages/FestivalsPage";
import { UsersPage } from "./pages/UsersPage";
import { AuditLogsPage } from "./pages/AuditLogsPage";
import { SettingsPage } from "./pages/SettingsPage";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: 1
    }
  }
});

function RequireAdmin({
  children,
  permissions
}: {
  children: React.ReactNode;
  permissions?: string[];
}) {
  const { user, loading, hasPermission } = useAuth();
  if (loading) return <LoadingState text="Verifying administrator session..." />;
  if (!user) return <Navigate to="/login" replace />;
  if (permissions && permissions.length > 0 && !hasPermission(...permissions)) {
    return <Navigate to="/dashboard" replace />;
  }
  return <>{children}</>;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              {/* Strictly admin-only login; zero public pages */}
              <Route path="/login" element={<LoginPage />} />

              <Route
                path="/"
                element={
                  <RequireAdmin>
                    <AdminLayout />
                  </RequireAdmin>
                }
              >
                <Route index element={<Navigate to="/dashboard" replace />} />
                <Route path="dashboard" element={<DashboardPage />} />
                <Route path="bookings" element={<RequireAdmin permissions={["bookings.view"]}><BookingsPage /></RequireAdmin>} />
                <Route path="function-rates" element={<RequireAdmin permissions={["function_rates.view"]}><FunctionRatesPage /></RequireAdmin>} />
                <Route path="vessels" element={<RequireAdmin permissions={["vessels.view"]}><VesselsPage /></RequireAdmin>} />
                <Route path="vessel-issues" element={<RequireAdmin permissions={["vessel_issue.manage", "vessels.view"]}><VesselIssuePage /></RequireAdmin>} />
                <Route path="vessel-returns" element={<RequireAdmin permissions={["vessel_receive.manage", "vessels.view"]}><VesselReceivePage /></RequireAdmin>} />
                <Route path="customers" element={<RequireAdmin permissions={["customers.view"]}><CustomersPage /></RequireAdmin>} />
                <Route path="payments" element={<RequireAdmin permissions={["payments.manage", "reports.view"]}><PaymentsPage /></RequireAdmin>} />
                <Route path="income" element={<RequireAdmin permissions={["income.manage", "reports.view"]}><IncomePage /></RequireAdmin>} />
                <Route path="expenses" element={<RequireAdmin permissions={["expenses.manage", "reports.view"]}><ExpensesPage /></RequireAdmin>} />
                <Route path="donations" element={<RequireAdmin permissions={["donations.manage", "reports.view"]}><DonationsPage /></RequireAdmin>} />
                <Route path="accounts" element={<RequireAdmin permissions={["accounts.manage", "reports.view"]}><AccountsPage /></RequireAdmin>} />
                <Route path="reports" element={<RequireAdmin permissions={["reports.view"]}><ReportsPage /></RequireAdmin>} />
                <Route path="festivals" element={<RequireAdmin permissions={["festivals.manage", "bookings.view"]}><FestivalsPage /></RequireAdmin>} />
                <Route path="users" element={<RequireAdmin permissions={["users.manage"]}><UsersPage /></RequireAdmin>} />
                <Route path="audit-logs" element={<RequireAdmin permissions={["audit_logs.view"]}><AuditLogsPage /></RequireAdmin>} />
                <Route path="settings" element={<RequireAdmin permissions={["settings.manage", "dashboard.view"]}><SettingsPage /></RequireAdmin>} />
              </Route>

              <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
