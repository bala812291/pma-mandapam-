import React, { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Lock, Mail, ShieldCheck, Languages, Loader2 } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { ErrorBanner } from "../components/ui/CommonUi";

export function LoginPage() {
  const { user, login } = useAuth();
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (user) {
    return <Navigate to="/dashboard" replace />;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email, password);
      navigate("/dashboard");
    } catch (err) {
      setError((err as Error).message || "Sign in failed");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-br from-[#541C2B] via-[#3D121E] to-[#260911] p-4">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border-2 border-[#C8A45D] bg-[#FFF8E9] shadow-2xl">
        {/* Temple Crest Header */}
        <div className="bg-[#541C2B] px-6 py-6 text-center text-[#FFF8E9]">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl border-2 border-[#C8A45D] bg-[#3D121E] text-2xl font-bold text-[#C8A45D]">
            ॐ
          </div>
          <h1 className="text-base font-bold text-[#E6CE9A]">
            ஸ்ரீ பட்டுமுத்து ஐயனார் திருக்கோவில் மண்டப நிர்வாகம்
          </h1>
          <h2 className="mt-1 text-sm font-semibold text-white">
            Sri Pattumuthu Ayyanar Temple & Mandabam
          </h2>
          <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-[#3D121E] px-3 py-1 text-[11px] font-medium text-[#E6CE9A]">
            <ShieldCheck className="h-3.5 w-3.5" />
            {t("brand.internalOnly")}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="p-6 text-[#292929]">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-lg font-bold text-[#541C2B]">{t("common.login")}</h3>
            <button
              type="button"
              onClick={() => {
                const next = i18n.language === "ta" ? "en" : "ta";
                i18n.changeLanguage(next);
                localStorage.setItem("pma_lang", next);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-[#C8A45D] px-2.5 py-1 text-xs font-semibold text-[#541C2B] hover:bg-[#C8A45D]/15"
            >
              <Languages className="h-3.5 w-3.5" />
              {i18n.language === "ta" ? "English" : "தமிழ்"}
            </button>
          </div>

          <ErrorBanner message={error} onDismiss={() => setError(null)} />

          <div className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[#541C2B]">
                {t("common.email")}
              </label>
              <div className="relative">
                <Mail className="absolute left-3 top-3 h-4 w-4 text-[#541C2B]/60" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@pmatemple.org"
                  className="w-full rounded-xl border border-[#C8A45D]/60 bg-white py-2.5 pl-10 pr-3 text-sm focus:border-[#541C2B] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[#541C2B]">
                {t("common.password")}
              </label>
              <div className="relative">
                <Lock className="absolute left-3 top-3 h-4 w-4 text-[#541C2B]/60" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-[#C8A45D]/60 bg-white py-2.5 pl-10 pr-3 text-sm focus:border-[#541C2B] focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#541C2B] py-3 text-sm font-bold text-[#FFF8E9] shadow-md transition hover:bg-[#3D121E] disabled:opacity-60"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {t("common.login")}
            </button>
          </div>

          <p className="mt-5 text-center text-[11px] text-[#292929]/65">
            No public registration. Contact Super Admin for authorized administrator credentials.
          </p>
        </form>
      </div>
    </div>
  );
}
