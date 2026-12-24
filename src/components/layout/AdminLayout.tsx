import React, { useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  LayoutDashboard,
  CalendarCheck2,
  Tags,
  Package,
  PackageMinus,
  PackagePlus,
  Users,
  IndianRupee,
  TrendingUp,
  Receipt,
  HeartHandshake,
  Landmark,
  FileBarChart2,
  Sparkles,
  UserCog,
  ShieldAlert,
  Settings,
  Menu,
  X,
  LogOut,
  Sun,
  Moon,
  Languages
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useTheme } from "../../context/ThemeContext";

interface NavItem {
  to: string;
  labelKey: string;
  icon: React.ReactNode;
  permissions: string[];
}

export function AdminLayout() {
  const { t, i18n } = useTranslation();
  const { user, logout, hasPermission } = useAuth();
  const { dark, toggleDark } = useTheme();
  const navigate = useNavigate();
  const [drawerOpen, setDrawerOpen] = useState(false);

  // ALL 17 SEPARATE ADMIN SIDEBAR MENUS (Function Rate Settings and Vessel Management strictly separate)
  const navItems: NavItem[] = [
    { to: "/dashboard", labelKey: "nav.dashboard", icon: <LayoutDashboard className="h-4 w-4" />, permissions: ["dashboard.view"] },
    { to: "/bookings", labelKey: "nav.bookings", icon: <CalendarCheck2 className="h-4 w-4" />, permissions: ["bookings.view"] },
    { to: "/function-rates", labelKey: "nav.functionRates", icon: <Tags className="h-4 w-4" />, permissions: ["function_rates.view"] },
    { to: "/vessels", labelKey: "nav.vessels", icon: <Package className="h-4 w-4" />, permissions: ["vessels.view"] },
    { to: "/vessel-issues", labelKey: "nav.vesselIssue", icon: <PackageMinus className="h-4 w-4" />, permissions: ["vessel_issue.manage", "vessels.view"] },
    { to: "/vessel-returns", labelKey: "nav.vesselReceive", icon: <PackagePlus className="h-4 w-4" />, permissions: ["vessel_receive.manage", "vessels.view"] },
    { to: "/customers", labelKey: "nav.customers", icon: <Users className="h-4 w-4" />, permissions: ["customers.view"] },
    { to: "/payments", labelKey: "nav.payments", icon: <IndianRupee className="h-4 w-4" />, permissions: ["payments.manage", "reports.view"] },
    { to: "/income", labelKey: "nav.income", icon: <TrendingUp className="h-4 w-4" />, permissions: ["income.manage", "reports.view"] },
    { to: "/expenses", labelKey: "nav.expenses", icon: <Receipt className="h-4 w-4" />, permissions: ["expenses.manage", "reports.view"] },
    { to: "/donations", labelKey: "nav.donations", icon: <HeartHandshake className="h-4 w-4" />, permissions: ["donations.manage", "reports.view"] },
    { to: "/accounts", labelKey: "nav.accounts", icon: <Landmark className="h-4 w-4" />, permissions: ["accounts.manage", "reports.view"] },
    { to: "/reports", labelKey: "nav.reports", icon: <FileBarChart2 className="h-4 w-4" />, permissions: ["reports.view"] },
    { to: "/festivals", labelKey: "nav.festivals", icon: <Sparkles className="h-4 w-4" />, permissions: ["festivals.manage", "bookings.view"] },
    { to: "/users", labelKey: "nav.users", icon: <UserCog className="h-4 w-4" />, permissions: ["users.manage"] },
    { to: "/audit-logs", labelKey: "nav.auditLogs", icon: <ShieldAlert className="h-4 w-4" />, permissions: ["audit_logs.view"] },
    { to: "/settings", labelKey: "nav.settings", icon: <Settings className="h-4 w-4" />, permissions: ["settings.manage", "dashboard.view"] }
  ];

  const visibleItems = navItems.filter((item) => hasPermission(...item.permissions));

  function toggleLanguage() {
    const next = i18n.language === "ta" ? "en" : "ta";
    i18n.changeLanguage(next);
    localStorage.setItem("pma_lang", next);
  }

  async function handleLogout() {
    await logout();
    navigate("/login");
  }

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#541C2B] text-[#FFF8E9]">
      {/* Brand header */}
      <div className="flex items-center gap-3 border-b border-[#C8A45D]/30 px-4 py-4">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#C8A45D] bg-[#3D121E] text-[#C8A45D] font-bold">
          ॐ
        </div>
        <div className="min-w-0">
          <div className="truncate text-sm font-bold text-[#E6CE9A]">{t("brand.shortTitle")}</div>
          <div className="truncate text-[11px] text-[#FFF8E9]/75">
            {i18n.language === "ta" ? "ஸ்ரீ பட்டுமுத்து ஐயனார்" : "Sri Pattumuthu Ayyanar"}
          </div>
        </div>
      </div>

      {/* 17 Navigation Menus */}
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-2.5 py-3">
        {visibleItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            onClick={() => setDrawerOpen(false)}
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
                isActive
                  ? "bg-[#C8A45D] text-[#292929] font-semibold shadow-sm"
                  : "text-[#FFF8E9]/90 hover:bg-white/10 hover:text-white"
              }`
            }
          >
            {item.icon}
            <span className="truncate">{t(item.labelKey)}</span>
          </NavLink>
        ))}
      </nav>

      {/* Admin Footer */}
      <div className="border-t border-[#C8A45D]/30 p-3">
        <div className="mb-2 rounded-lg bg-[#3D121E] px-3 py-2 text-xs">
          <div className="truncate font-semibold text-[#E6CE9A]">{user?.fullName}</div>
          <div className="truncate text-[#FFF8E9]/70">
            {i18n.language === "ta" ? user?.roleNameTa : user?.roleNameEn}
          </div>
        </div>
        <button
          onClick={handleLogout}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#C8A45D]/40 px-3 py-2 text-xs font-semibold text-[#FFF8E9] hover:bg-white/10"
        >
          <LogOut className="h-4 w-4" />
          {t("common.logout")}
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#FFF8E9] text-[#292929] dark:bg-[#161114] dark:text-[#F5ECE3]">
      {/* Desktop Fixed Sidebar */}
      <aside className="no-print hidden w-64 shrink-0 border-r border-[#C8A45D]/30 lg:block">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/60" onClick={() => setDrawerOpen(false)} />
          <div className="relative z-10 w-72 max-w-[85vw] shadow-2xl">
            <button
              onClick={() => setDrawerOpen(false)}
              className="absolute right-3 top-3 rounded-lg bg-black/20 p-1.5 text-white"
            >
              <X className="h-5 w-5" />
            </button>
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="no-print sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-[#C8A45D]/40 bg-white/95 px-4 py-3 backdrop-blur-sm dark:bg-[#1E1519]/95">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setDrawerOpen(true)}
              className="rounded-lg border border-[#C8A45D]/40 p-2 text-[#541C2B] hover:bg-[#FFF8E9] dark:text-[#E6CE9A] dark:hover:bg-white/10 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <div className="truncate text-sm font-bold text-[#541C2B] dark:text-[#E6CE9A] sm:text-base">
                {t("brand.title")}
              </div>
              <div className="hidden text-[11px] text-[#292929]/60 dark:text-[#F5ECE3]/60 sm:block">
                {t("brand.internalOnly")} • IST (Asia/Kolkata) • DD-MM-YYYY
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Language Switcher (preserves form state in place!) */}
            <button
              type="button"
              onClick={toggleLanguage}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#C8A45D] bg-[#FFF8E9] px-3 py-2 text-xs font-bold text-[#541C2B] hover:bg-[#C8A45D]/20 dark:bg-[#2A1D23] dark:text-[#E6CE9A]"
              title="Switch Tamil / English"
            >
              <Languages className="h-4 w-4" />
              <span>{i18n.language === "ta" ? "English" : "தமிழ்"}</span>
            </button>

            {/* Theme Toggle */}
            <button
              type="button"
              onClick={toggleDark}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#C8A45D]/40 p-2 text-xs font-medium text-[#541C2B] hover:bg-[#FFF8E9] dark:text-[#E6CE9A] dark:hover:bg-white/10"
              title="Toggle Light/Dark theme"
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
