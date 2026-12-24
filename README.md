# PMA Temple & Mandabam Management System
**ஸ்ரீ பட்டுமுத்து ஐயனார் திருக்கோவில் மண்டப நிர்வாகம்**  
**Sri Pattumuthu Ayyanar Temple & Mandabam Management System**

An internal, bilingual (Tamil & English), role-based administration dashboard and financial ledger system built for temple and mandabam operations, deployable directly on **Vercel** with **Supabase (PostgreSQL, Auth, Storage)**.

> **Internal Admin Only**: There is no public website, public booking portal, public registration, or public donation page. All modules require authorized administrator authentication.

## Key Modules (17 Separate Sidebar Menus)
1. **Dashboard**: 14 live KPIs + Booking, Income, Expense, Vessel Availability, and Outstanding Payment overviews with Recharts visualizations.
2. **Booking Management**: 16-field booking form, Monthly/Weekly/Daily color-coded calendar (Green=Available, Red=Confirmed, Yellow=Pending, Grey=Blocked), duplicate confirmed booking prevention, payment collection, and PDF receipts.
3. **Function Rate Settings (`விழா கட்டண நிர்வாகம்`)**: Separate module for managing function rates, rate change history, verification status, and effective dates without altering historical booking snapshots.
4. **Vessel Management (`பாத்திரங்கள் நிர்வாகம்`)**: Separate module seeded with all 34 original Tamil inventory items, stock adjustments, non-negative stock constraints, and configurable per-day rates.
5. **Vessel Issue (`பாத்திரங்கள் கொடுத்தல்`)**: Multi-item vessel issuing using the strict per-day formula (`Qty × Daily Rate × Rental Days`), stock deduction, advance payment, and issue receipt.
6. **Vessel Receive (`பாத்திரங்கள் பெறுதல்`)**: Return recording separating usable returned vessels (restored to available stock) from damaged and missing vessels (tracked separately), plus rental balance collection.
7. **Customer Management**: Customer directory with complete booking, vessel, payment, and receipt history.
8. **Payment Management**: Central payment ledger and immutable receipt registry with PDF download/reprint.
9. **Temple Income**: Daily/monthly/yearly totals, draft editing, posted reversals, and income receipts.
10. **Expense Management**: Categorized expenses, account deduction, Supabase Storage bill attachments, and reversal entries.
11. **Donation Management**: Donor tracking, category/purpose logging, auto-income posting, and donation receipts.
12. **Accounts Management**: Cash in Hand, Bank Account, configurable accounts, transfers, and ledger reconciliation (`Closing = Opening + Credits - Debits`).
13. **Finance Reports**: All 16 financial and operational reports with date/status filters, Print, PDF (jsPDF), and Excel (ExcelJS) exports.
14. **Festivals and Events**: Temple festivals, poojas, and mandabam date blocking.
15. **User Management**: 5-role RBAC (`super_admin`, `temple_admin`, `accountant`, `booking_manager`, `staff`), admin user creation, password reset, and login history.
16. **Audit Logs**: Append-only immutable database audit log.
17. **Settings**: Rental day counting convention (`inclusive` vs `exclusive_min1`), temple branding, mandabam configuration, and full JSON backup export.

## Local Development

```bash
npm install
cp .env.example .env
# Fill in SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, DATABASE_URL
# (If DATABASE_URL is omitted in local dev, server/dev.ts uses embedded PGlite PostgreSQL with seeded admin@pmatemple.org / Admin@1234)
npm run dev
```

## Database Migrations & Admin Seed

```bash
npm run db:migrate
npm run db:seed
```

## Automated Tests & Build

```bash
npm test
npm run build
```
