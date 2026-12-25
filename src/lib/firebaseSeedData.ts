import type { RoleCode } from "../../shared/types";

export const ROLE_DEFINITIONS: Record<
  RoleCode,
  {
    code: RoleCode;
    name_en: string;
    name_ta: string;
    description: string;
    permissions: string[];
  }
> = {
  super_admin: {
    code: "super_admin",
    name_en: "Super Admin",
    name_ta: "தலைமை நிர்வாகி",
    description: "Full application access across all modules and settings",
    permissions: [
      "dashboard.view",
      "bookings.view",
      "bookings.manage",
      "function_rates.view",
      "function_rates.manage",
      "vessels.view",
      "vessels.manage",
      "vessel_issue.manage",
      "vessel_receive.manage",
      "customers.view",
      "customers.manage",
      "payments.manage",
      "income.manage",
      "expenses.manage",
      "donations.manage",
      "accounts.manage",
      "reports.view",
      "festivals.manage",
      "users.manage",
      "audit_logs.view",
      "settings.manage"
    ]
  },
  temple_admin: {
    code: "temple_admin",
    name_en: "Temple Admin",
    name_ta: "கோவில் நிர்வாகி",
    description: "Manage temple operations, bookings, vessels, festivals, and rates",
    permissions: [
      "dashboard.view",
      "bookings.view",
      "bookings.manage",
      "function_rates.view",
      "function_rates.manage",
      "vessels.view",
      "vessels.manage",
      "vessel_issue.manage",
      "vessel_receive.manage",
      "customers.view",
      "customers.manage",
      "payments.manage",
      "income.manage",
      "expenses.manage",
      "donations.manage",
      "accounts.manage",
      "reports.view",
      "festivals.manage",
      "audit_logs.view",
      "settings.manage"
    ]
  },
  accountant: {
    code: "accountant",
    name_en: "Accountant",
    name_ta: "கணக்காளர்",
    description: "Manage payments, income, expenses, accounts, donations, and financial reports",
    permissions: [
      "dashboard.view",
      "bookings.view",
      "function_rates.view",
      "vessels.view",
      "customers.view",
      "payments.manage",
      "income.manage",
      "expenses.manage",
      "donations.manage",
      "accounts.manage",
      "reports.view",
      "audit_logs.view"
    ]
  },
  booking_manager: {
    code: "booking_manager",
    name_en: "Booking Manager",
    name_ta: "முன்பதிவு மேலாளர்",
    description: "Manage bookings, customers, and vessel issues/returns",
    permissions: [
      "dashboard.view",
      "bookings.view",
      "bookings.manage",
      "function_rates.view",
      "vessels.view",
      "vessel_issue.manage",
      "vessel_receive.manage",
      "customers.view",
      "customers.manage",
      "payments.manage",
      "festivals.manage"
    ]
  },
  staff: {
    code: "staff",
    name_en: "Staff",
    name_ta: "பணியாளர்",
    description: "Limited operational access to view schedules and issue/receive vessels",
    permissions: [
      "dashboard.view",
      "bookings.view",
      "vessels.view",
      "vessel_issue.manage",
      "vessel_receive.manage",
      "customers.view"
    ]
  }
};

export const INITIAL_MANDABAM = {
  id: "mandabam-pma-main",
  code: "PMA-MAIN",
  name_en: "Sri Pattumuthu Ayyanar Mandabam",
  name_ta: "ஸ்ரீ பட்டுமுத்து ஐயனார் மண்டபம்",
  location: "Temple Main Campus",
  capacity: 600,
  is_active: true
};

export const INITIAL_FUNCTION_TYPES = [
  { id: "fn-marriage", code: "FN-MARRIAGE", name_en: "Marriage", name_ta: "திருமணம்", base_rate_paise: 6000000, special_rate_paise: null, is_verified: false, is_active: true, description: "Provisional reference rate - verify before final activation" },
  { id: "fn-new-home", code: "FN-NEW-HOME", name_en: "New Home Function", name_ta: "புதுமனை புகுவிழா", base_rate_paise: 600000, special_rate_paise: null, is_verified: false, is_active: true, description: "Provisional reference rate - verify before final activation" },
  { id: "fn-baby-shower", code: "FN-BABY-SHOWER", name_en: "Baby Shower", name_ta: "வளைகாப்பு", base_rate_paise: 600000, special_rate_paise: null, is_verified: false, is_active: true, description: "Provisional reference rate - verify before final activation" },
  { id: "fn-puberty", code: "FN-PUBERTY", name_en: "Puberty Function", name_ta: "பூப்புனித நீராட்டு விழா", base_rate_paise: 600000, special_rate_paise: null, is_verified: false, is_active: true, description: "Provisional reference rate - verify before final activation" },
  { id: "fn-alliance", code: "FN-ALLIANCE", name_en: "Alliance Function", name_ta: "நிச்சயதார்த்தம் / சம்பந்த விழா", base_rate_paise: 500000, special_rate_paise: null, is_verified: false, is_active: true, description: "Provisional reference rate - verify before final activation" },
  { id: "fn-meeting", code: "FN-MEETING", name_en: "Meeting", name_ta: "கூட்டம்", base_rate_paise: 200000, special_rate_paise: null, is_verified: false, is_active: true, description: "Provisional reference rate - verify before final activation" }
];

export const INITIAL_VESSELS = [
  { id: "vsl-001", vessel_code: "VSL-001", name_ta: "50 படி லவி", name_en: "50 Padi Lavi", category: "Lavi / Large Vessels", initial_stock: 1, available_stock: 1, daily_rate_paise: 5000, rate_configured: true },
  { id: "vsl-002", vessel_code: "VSL-002", name_ta: "45 படி லவி", name_en: "45 Padi Lavi", category: "Lavi / Large Vessels", initial_stock: 1, available_stock: 1, daily_rate_paise: 5000, rate_configured: true },
  { id: "vsl-003", vessel_code: "VSL-003", name_ta: "40 படி லவி", name_en: "40 Padi Lavi", category: "Lavi / Large Vessels", initial_stock: 1, available_stock: 1, daily_rate_paise: 5000, rate_configured: true },
  { id: "vsl-004", vessel_code: "VSL-004", name_ta: "35 படி லவி", name_en: "35 Padi Lavi", category: "Lavi / Large Vessels", initial_stock: 1, available_stock: 1, daily_rate_paise: 5000, rate_configured: true },
  { id: "vsl-005", vessel_code: "VSL-005", name_ta: "30 படி லவி", name_en: "30 Padi Lavi", category: "Lavi / Large Vessels", initial_stock: 1, available_stock: 1, daily_rate_paise: 5000, rate_configured: true },
  { id: "vsl-006", vessel_code: "VSL-006", name_ta: "25 படி லவி", name_en: "25 Padi Lavi", category: "Lavi / Large Vessels", initial_stock: 1, available_stock: 1, daily_rate_paise: 5000, rate_configured: true },
  { id: "vsl-007", vessel_code: "VSL-007", name_ta: "20 படி லவி", name_en: "20 Padi Lavi", category: "Lavi / Large Vessels", initial_stock: 1, available_stock: 1, daily_rate_paise: 3000, rate_configured: true },
  { id: "vsl-008", vessel_code: "VSL-008", name_ta: "15 படி லவி", name_en: "15 Padi Lavi", category: "Lavi / Large Vessels", initial_stock: 1, available_stock: 1, daily_rate_paise: 3000, rate_configured: true },
  { id: "vsl-009", vessel_code: "VSL-009", name_ta: "12 படி லவி", name_en: "12 Padi Lavi", category: "Lavi / Large Vessels", initial_stock: 1, available_stock: 1, daily_rate_paise: 3000, rate_configured: true },
  { id: "vsl-010", vessel_code: "VSL-010", name_ta: "10 படி லவி", name_en: "10 Padi Lavi", category: "Lavi / Large Vessels", initial_stock: 1, available_stock: 1, daily_rate_paise: 3000, rate_configured: true },
  { id: "vsl-011", vessel_code: "VSL-011", name_ta: "8 படி லவி", name_en: "8 Padi Lavi", category: "Lavi / Large Vessels", initial_stock: 1, available_stock: 1, daily_rate_paise: 3000, rate_configured: true },
  { id: "vsl-012", vessel_code: "VSL-012", name_ta: "5 படி லவி", name_en: "5 Padi Lavi", category: "Lavi / Large Vessels", initial_stock: 1, available_stock: 1, daily_rate_paise: 3000, rate_configured: true },
  { id: "vsl-013", vessel_code: "VSL-013", name_ta: "3 படி லவி", name_en: "3 Padi Lavi", category: "Lavi / Large Vessels", initial_stock: 1, available_stock: 1, daily_rate_paise: 3000, rate_configured: true },
  { id: "vsl-014", vessel_code: "VSL-014", name_ta: "லேடிமிடி", name_en: "Ledimidi", category: "Cooking Vessels", initial_stock: 12, available_stock: 12, daily_rate_paise: null, rate_configured: false },
  { id: "vsl-015", vessel_code: "VSL-015", name_ta: "அன்னசட்டி", name_en: "Annasatti", category: "Cooking Vessels", initial_stock: 9, available_stock: 9, daily_rate_paise: 1000, rate_configured: true },
  { id: "vsl-016", vessel_code: "VSL-016", name_ta: "இட்லிசட்டி", name_en: "Idlisatti", category: "Cooking Vessels", initial_stock: 1, available_stock: 1, daily_rate_paise: 5000, rate_configured: true },
  { id: "vsl-017", vessel_code: "VSL-017", name_ta: "வடசட்டி", name_en: "Vadasatti", category: "Cooking Vessels", initial_stock: 1, available_stock: 1, daily_rate_paise: 1000, rate_configured: true },
  { id: "vsl-018", vessel_code: "VSL-018", name_ta: "வாழி", name_en: "Vaazhi", category: "Buckets & Containers", initial_stock: 19, available_stock: 19, daily_rate_paise: 1000, rate_configured: true },
  { id: "vsl-019", vessel_code: "VSL-019", name_ta: "வாழிக்கரண்டி", name_en: "Vaazhikarandi", category: "Ladles & Spoons", initial_stock: 15, available_stock: 15, daily_rate_paise: 300, rate_configured: true },
  { id: "vsl-020", vessel_code: "VSL-020", name_ta: "இரும்பு கரண்டி", name_en: "Iron Ladle", category: "Ladles & Spoons", initial_stock: 2, available_stock: 2, daily_rate_paise: 1500, rate_configured: true },
  { id: "vsl-021", vessel_code: "VSL-021", name_ta: "பால்கண்டி", name_en: "Paalkandi", category: "Ladles & Spoons", initial_stock: 1, available_stock: 1, daily_rate_paise: 1000, rate_configured: true },
  { id: "vsl-022", vessel_code: "VSL-022", name_ta: "வாஸ் ஜக்கு", name_en: "Wash Jug", category: "Water & Serving", initial_stock: 6, available_stock: 6, daily_rate_paise: 300, rate_configured: true },
  { id: "vsl-023", vessel_code: "VSL-023", name_ta: "தண்ணீர் கேத்தல்", name_en: "Water Kettle", category: "Water & Serving", initial_stock: 2, available_stock: 2, daily_rate_paise: 300, rate_configured: true },
  { id: "vsl-024", vessel_code: "VSL-024", name_ta: "தண்ணீர் மக்கு", name_en: "Water Mug", category: "Water & Serving", initial_stock: 2, available_stock: 2, daily_rate_paise: 300, rate_configured: true },
  { id: "vsl-025", vessel_code: "VSL-025", name_ta: "மிக்கலி", name_en: "Mikkali", category: "Tools & Appliances", initial_stock: 1, available_stock: 1, daily_rate_paise: 2500, rate_configured: true },
  { id: "vsl-026", vessel_code: "VSL-026", name_ta: "குத்துசட்டி", name_en: "Kuthusatti", category: "Cooking Vessels", initial_stock: 1, available_stock: 1, daily_rate_paise: 1000, rate_configured: true },
  { id: "vsl-027", vessel_code: "VSL-027", name_ta: "அன்னசகடை", name_en: "Annasakadai", category: "Serving", initial_stock: 2, available_stock: 2, daily_rate_paise: 1000, rate_configured: true },
  { id: "vsl-028", vessel_code: "VSL-028", name_ta: "அன்னகூட்டு", name_en: "Annakootu", category: "Serving", initial_stock: 10, available_stock: 10, daily_rate_paise: 300, rate_configured: true },
  { id: "vsl-029", vessel_code: "VSL-029", name_ta: "அரிவாள் மனை", name_en: "Arivaal Manai", category: "Tools & Appliances", initial_stock: 4, available_stock: 4, daily_rate_paise: 1000, rate_configured: true },
  { id: "vsl-030", vessel_code: "VSL-030", name_ta: "திருவி", name_en: "Thiruvi (Coconut Scraper)", category: "Tools & Appliances", initial_stock: 1, available_stock: 1, daily_rate_paise: 2500, rate_configured: true },
  { id: "vsl-031", vessel_code: "VSL-031", name_ta: "சிலிண்டர் அடுப்பு", name_en: "Cylinder Stove", category: "Tools & Appliances", initial_stock: 3, available_stock: 3, daily_rate_paise: 2800, rate_configured: true },
  { id: "vsl-032", vessel_code: "VSL-032", name_ta: "பந்தி டேபிள்", name_en: "Panthi Table", category: "Furniture", initial_stock: 15, available_stock: 15, daily_rate_paise: 2000, rate_configured: true },
  { id: "vsl-033", vessel_code: "VSL-033", name_ta: "பந்தி சேர்", name_en: "Panthi Chair", category: "Furniture", initial_stock: 50, available_stock: 50, daily_rate_paise: 1000, rate_configured: true },
  { id: "vsl-034", vessel_code: "VSL-034", name_ta: "மொய்பேடின்", name_en: "Moi Basin / Pedin", category: "Serving", initial_stock: 1, available_stock: 1, daily_rate_paise: 2500, rate_configured: true }
];

export const INITIAL_ACCOUNTS = [
  { id: "acc-cash", account_code: "ACC-CASH", name_en: "Cash in Hand", name_ta: "கையிருப்பு ரொக்கம்", account_type: "cash", opening_balance_paise: 0, is_active: true },
  { id: "acc-bank", account_code: "ACC-BANK", name_en: "Temple Bank Account", name_ta: "கோவில் வங்கி கணக்கு", account_type: "bank", opening_balance_paise: 0, is_active: true }
];

export const INITIAL_SETTINGS = [
  {
    key: "temple_info",
    value_json: {
      name_en: "Sri Pattumuthu Ayyanar Temple & Mandabam",
      name_ta: "ஸ்ரீ பட்டுமுத்து ஐயனார் திருக்கோவில் மற்றும் மண்டபம்",
      address: "Tamil Nadu, India",
      phone: "",
      receipt_prefix: "PMA"
    },
    description: "Temple branding and receipt header settings"
  },
  {
    key: "rental_day_rule",
    value_json: { mode: "inclusive", min_days: 1 },
    description: "Vessel rental day counting convention"
  },
  {
    key: "payment_modes",
    value_json: ["cash", "upi", "bank_transfer", "card", "cheque"],
    description: "Enabled payment modes"
  },
  {
    key: "localization",
    value_json: {
      default_language: "en",
      timezone: "Asia/Kolkata",
      date_format: "DD-MM-YYYY",
      currency: "INR"
    },
    description: "Regional and formatting defaults"
  }
];
