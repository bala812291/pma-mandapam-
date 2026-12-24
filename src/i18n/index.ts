import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { en } from "./en";
import { ta } from "./ta";

const savedLang = typeof window !== "undefined" ? localStorage.getItem("pma_lang") || "en" : "en";

i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    ta: { translation: ta }
  },
  lng: savedLang,
  fallbackLng: "en",
  interpolation: {
    escapeValue: false
  }
});

export default i18n;
