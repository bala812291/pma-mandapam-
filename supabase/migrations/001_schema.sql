-- ============================================================================
-- Sri Pattumuthu Ayyanar Temple & Mandabam Management System
-- Migration 001: Complete PostgreSQL Schema (27 tables, constraints, indexes)
-- Money is stored in integer paise (BIGINT, 1 INR = 100 paise).
-- Timezone convention: Asia/Kolkata.
-- ============================================================================

-- Uses PostgreSQL built-in gen_random_uuid() (PostgreSQL 13+)

-- Helper trigger function to maintain updated_at timestamps
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 1. Roles
CREATE TABLE IF NOT EXISTS roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE CHECK (code IN ('super_admin', 'temple_admin', 'accountant', 'booking_manager', 'staff')),
  name_en TEXT NOT NULL,
  name_ta TEXT NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Permissions
CREATE TABLE IF NOT EXISTS permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  module TEXT NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Role Permissions
CREATE TABLE IF NOT EXISTS role_permissions (
  role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id UUID NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (role_id, permission_id)
);

-- 4. Profiles (Admin Users - linked to Supabase auth.users.id)
CREATE TABLE IF NOT EXISTS profiles (
  id UUID PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  phone TEXT,
  role_id UUID NOT NULL REFERENCES roles(id),
  password_hash TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_profiles_updated_at BEFORE UPDATE ON profiles
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Login History
CREATE TABLE IF NOT EXISTS login_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  email TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('success', 'failed', 'logout')),
  ip_address TEXT,
  user_agent TEXT,
  failure_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Customers
CREATE TABLE IF NOT EXISTS customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  mobile TEXT NOT NULL,
  address TEXT,
  location TEXT,
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_customers_name ON customers (LOWER(name));
CREATE INDEX IF NOT EXISTS idx_customers_mobile ON customers (mobile);
CREATE TRIGGER trg_customers_updated_at BEFORE UPDATE ON customers
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 6. Mandabams
CREATE TABLE IF NOT EXISTS mandabams (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name_en TEXT NOT NULL,
  name_ta TEXT NOT NULL,
  location TEXT NOT NULL,
  capacity INTEGER NOT NULL DEFAULT 500 CHECK (capacity > 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_mandabams_updated_at BEFORE UPDATE ON mandabams
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 7. Function Types (Function Rate Settings - separate module)
CREATE TABLE IF NOT EXISTS function_types (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name_en TEXT NOT NULL,
  name_ta TEXT NOT NULL,
  base_rate_paise BIGINT NOT NULL CHECK (base_rate_paise >= 0),
  special_rate_paise BIGINT CHECK (special_rate_paise IS NULL OR special_rate_paise >= 0),
  effective_date DATE NOT NULL DEFAULT CURRENT_DATE,
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_function_types_updated_at BEFORE UPDATE ON function_types
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 8. Function Rate History
CREATE TABLE IF NOT EXISTS function_rate_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  function_type_id UUID NOT NULL REFERENCES function_types(id) ON DELETE CASCADE,
  old_rate_paise BIGINT,
  new_rate_paise BIGINT NOT NULL CHECK (new_rate_paise >= 0),
  old_special_rate_paise BIGINT,
  new_special_rate_paise BIGINT,
  effective_date DATE NOT NULL,
  reason TEXT,
  changed_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Bookings
CREATE TABLE IF NOT EXISTS bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_code TEXT NOT NULL UNIQUE,
  mandabam_id UUID NOT NULL REFERENCES mandabams(id),
  customer_id UUID NOT NULL REFERENCES customers(id),
  customer_name TEXT NOT NULL,
  contact_number TEXT NOT NULL,
  location TEXT,
  booking_date DATE NOT NULL,
  function_date DATE NOT NULL,
  function_slot TEXT NOT NULL DEFAULT 'full_day' CHECK (function_slot IN ('full_day', 'morning', 'evening')),
  function_type_id UUID NOT NULL REFERENCES function_types(id),
  function_type_name_snapshot TEXT NOT NULL,
  function_rate_snapshot_paise BIGINT NOT NULL CHECK (function_rate_snapshot_paise >= 0),
  discount_paise BIGINT NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
  manual_adjustment_paise BIGINT NOT NULL DEFAULT 0,
  final_amount_paise BIGINT NOT NULL CHECK (final_amount_paise >= 0),
  advance_paid_paise BIGINT NOT NULL DEFAULT 0 CHECK (advance_paid_paise >= 0),
  total_paid_paise BIGINT NOT NULL DEFAULT 0 CHECK (total_paid_paise >= 0),
  remaining_balance_paise BIGINT NOT NULL CHECK (remaining_balance_paise >= 0),
  payment_option TEXT NOT NULL DEFAULT 'cash',
  booking_status TEXT NOT NULL DEFAULT 'pending' CHECK (booking_status IN ('pending', 'confirmed', 'completed', 'cancelled')),
  payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'advance_paid', 'partially_paid', 'fully_paid', 'refunded')),
  notes TEXT,
  created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- CRITICAL CONSTRAINT: Prevent duplicate confirmed bookings for the same mandabam and function_date
CREATE UNIQUE INDEX IF NOT EXISTS uq_bookings_confirmed_mandabam_date
  ON bookings (mandabam_id, function_date)
  WHERE booking_status = 'confirmed';

CREATE INDEX IF NOT EXISTS idx_bookings_function_date ON bookings (function_date);
CREATE INDEX IF NOT EXISTS idx_bookings_status ON bookings (booking_status);
CREATE INDEX IF NOT EXISTS idx_bookings_customer ON bookings (customer_id);
CREATE TRIGGER trg_bookings_updated_at BEFORE UPDATE ON bookings
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 21. Financial Accounts (created before payments so FK references work)
CREATE TABLE IF NOT EXISTS financial_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_code TEXT NOT NULL UNIQUE,
  name_en TEXT NOT NULL,
  name_ta TEXT NOT NULL,
  account_type TEXT NOT NULL CHECK (account_type IN ('cash', 'bank', 'other')),
  opening_balance_paise BIGINT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_financial_accounts_updated_at BEFORE UPDATE ON financial_accounts
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 10. Booking Payments
CREATE TABLE IF NOT EXISTS booking_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_code TEXT NOT NULL UNIQUE,
  booking_id UUID NOT NULL REFERENCES bookings(id),
  customer_id UUID NOT NULL REFERENCES customers(id),
  payment_date DATE NOT NULL,
  amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
  payment_mode TEXT NOT NULL,
  transaction_ref TEXT,
  idempotency_key TEXT,
  account_id UUID NOT NULL REFERENCES financial_accounts(id),
  is_advance BOOLEAN NOT NULL DEFAULT FALSE,
  is_reversal BOOLEAN NOT NULL DEFAULT FALSE,
  reversal_of_id UUID REFERENCES booking_payments(id),
  notes TEXT,
  received_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_booking_payments_idempotency
  ON booking_payments (idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_booking_payments_txn_ref
  ON booking_payments (payment_mode, transaction_ref)
  WHERE transaction_ref IS NOT NULL AND transaction_ref <> '';

-- 11. Vessels (Vessel Management - separate module)
CREATE TABLE IF NOT EXISTS vessels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vessel_code TEXT NOT NULL UNIQUE,
  name_ta TEXT NOT NULL,
  name_en TEXT,
  category TEXT NOT NULL DEFAULT 'General',
  initial_stock INTEGER NOT NULL CHECK (initial_stock >= 0),
  available_stock INTEGER NOT NULL CHECK (available_stock >= 0),
  damaged_stock INTEGER NOT NULL DEFAULT 0 CHECK (damaged_stock >= 0),
  missing_stock INTEGER NOT NULL DEFAULT 0 CHECK (missing_stock >= 0),
  daily_rate_paise BIGINT CHECK (daily_rate_paise IS NULL OR daily_rate_paise >= 0),
  rate_configured BOOLEAN NOT NULL DEFAULT TRUE,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_vessels_updated_at BEFORE UPDATE ON vessels
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 12. Vessel Stock Movements
CREATE TABLE IF NOT EXISTS vessel_stock_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vessel_id UUID NOT NULL REFERENCES vessels(id),
  movement_type TEXT NOT NULL CHECK (movement_type IN (
    'initial', 'adjustment_add', 'adjustment_remove', 'issue',
    'return_usable', 'return_damaged', 'mark_missing', 'repair_restore'
  )),
  quantity_delta INTEGER NOT NULL,
  balance_after INTEGER NOT NULL CHECK (balance_after >= 0),
  reference_type TEXT,
  reference_id UUID,
  notes TEXT,
  created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_vessel_movements_vessel ON vessel_stock_movements (vessel_id, created_at DESC);

-- 13. Vessel Issues
CREATE TABLE IF NOT EXISTS vessel_issues (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  issue_code TEXT NOT NULL UNIQUE,
  customer_id UUID NOT NULL REFERENCES customers(id),
  customer_name TEXT NOT NULL,
  contact_number TEXT NOT NULL,
  location TEXT,
  booking_id UUID REFERENCES bookings(id) ON DELETE SET NULL,
  issue_date DATE NOT NULL,
  expected_return_date DATE NOT NULL,
  actual_return_date DATE,
  rental_days INTEGER NOT NULL CHECK (rental_days > 0),
  total_rental_paise BIGINT NOT NULL CHECK (total_rental_paise >= 0),
  advance_paid_paise BIGINT NOT NULL DEFAULT 0 CHECK (advance_paid_paise >= 0),
  total_paid_paise BIGINT NOT NULL DEFAULT 0 CHECK (total_paid_paise >= 0),
  balance_paise BIGINT NOT NULL CHECK (balance_paise >= 0),
  payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'advance_paid', 'partially_paid', 'fully_paid', 'refunded')),
  issue_status TEXT NOT NULL DEFAULT 'issued' CHECK (issue_status IN ('issued', 'partially_returned', 'returned', 'closed')),
  issued_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_vessel_issues_updated_at BEFORE UPDATE ON vessel_issues
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 14. Vessel Issue Items
CREATE TABLE IF NOT EXISTS vessel_issue_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  issue_id UUID NOT NULL REFERENCES vessel_issues(id) ON DELETE CASCADE,
  vessel_id UUID NOT NULL REFERENCES vessels(id),
  vessel_name_ta_snapshot TEXT NOT NULL,
  vessel_name_en_snapshot TEXT,
  issued_qty INTEGER NOT NULL CHECK (issued_qty > 0),
  daily_rate_paise BIGINT NOT NULL CHECK (daily_rate_paise >= 0),
  rental_days INTEGER NOT NULL CHECK (rental_days > 0),
  item_total_paise BIGINT NOT NULL CHECK (item_total_paise >= 0),
  returned_usable_qty INTEGER NOT NULL DEFAULT 0 CHECK (returned_usable_qty >= 0),
  damaged_qty INTEGER NOT NULL DEFAULT 0 CHECK (damaged_qty >= 0),
  missing_qty INTEGER NOT NULL DEFAULT 0 CHECK (missing_qty >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_vessel_issue_item_return_bounds
    CHECK (returned_usable_qty + damaged_qty + missing_qty <= issued_qty)
);

-- 15. Vessel Returns
CREATE TABLE IF NOT EXISTS vessel_returns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  return_code TEXT NOT NULL UNIQUE,
  issue_id UUID NOT NULL REFERENCES vessel_issues(id),
  customer_id UUID NOT NULL REFERENCES customers(id),
  return_date DATE NOT NULL,
  received_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 16. Vessel Return Items
CREATE TABLE IF NOT EXISTS vessel_return_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  return_id UUID NOT NULL REFERENCES vessel_returns(id) ON DELETE CASCADE,
  issue_item_id UUID NOT NULL REFERENCES vessel_issue_items(id),
  vessel_id UUID NOT NULL REFERENCES vessels(id),
  returned_usable_qty INTEGER NOT NULL DEFAULT 0 CHECK (returned_usable_qty >= 0),
  damaged_qty INTEGER NOT NULL DEFAULT 0 CHECK (damaged_qty >= 0),
  missing_qty INTEGER NOT NULL DEFAULT 0 CHECK (missing_qty >= 0),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 17. Vessel Payments
CREATE TABLE IF NOT EXISTS vessel_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_code TEXT NOT NULL UNIQUE,
  issue_id UUID NOT NULL REFERENCES vessel_issues(id),
  customer_id UUID NOT NULL REFERENCES customers(id),
  payment_date DATE NOT NULL,
  amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
  payment_mode TEXT NOT NULL,
  transaction_ref TEXT,
  idempotency_key TEXT,
  account_id UUID NOT NULL REFERENCES financial_accounts(id),
  is_advance BOOLEAN NOT NULL DEFAULT FALSE,
  is_reversal BOOLEAN NOT NULL DEFAULT FALSE,
  reversal_of_id UUID REFERENCES vessel_payments(id),
  notes TEXT,
  received_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_vessel_payments_idempotency
  ON vessel_payments (idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_vessel_payments_txn_ref
  ON vessel_payments (payment_mode, transaction_ref)
  WHERE transaction_ref IS NOT NULL AND transaction_ref <> '';

-- 18. Donations
CREATE TABLE IF NOT EXISTS donations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  donation_code TEXT NOT NULL UNIQUE,
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  donor_name TEXT NOT NULL,
  contact_number TEXT,
  address TEXT,
  donation_date DATE NOT NULL,
  category TEXT NOT NULL DEFAULT 'General Donation',
  purpose TEXT,
  amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
  payment_mode TEXT NOT NULL,
  transaction_ref TEXT,
  idempotency_key TEXT,
  account_id UUID NOT NULL REFERENCES financial_accounts(id),
  is_reversal BOOLEAN NOT NULL DEFAULT FALSE,
  reversal_of_id UUID REFERENCES donations(id),
  notes TEXT,
  received_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_donations_idempotency
  ON donations (idempotency_key) WHERE idempotency_key IS NOT NULL;

-- 19. Temple Income
CREATE TABLE IF NOT EXISTS income (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  income_code TEXT NOT NULL UNIQUE,
  income_date DATE NOT NULL,
  category TEXT NOT NULL CHECK (category IN (
    'Function Booking Income', 'Vessel Rental Income', 'Donations',
    'Pooja Income', 'Festival Income', 'Other Income'
  )),
  description TEXT NOT NULL,
  amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
  payment_mode TEXT NOT NULL,
  transaction_ref TEXT,
  account_id UUID NOT NULL REFERENCES financial_accounts(id),
  source_type TEXT NOT NULL DEFAULT 'manual' CHECK (source_type IN ('booking_payment', 'vessel_payment', 'donation', 'manual')),
  source_id UUID,
  status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('draft', 'posted', 'reversed')),
  notes TEXT,
  created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_income_updated_at BEFORE UPDATE ON income
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 20. Expenses
CREATE TABLE IF NOT EXISTS expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_code TEXT NOT NULL UNIQUE,
  expense_date DATE NOT NULL,
  category TEXT NOT NULL CHECK (category IN (
    'Temple Maintenance', 'Electricity', 'Water', 'Staff Salary',
    'Festival Expenses', 'Cleaning', 'Repairs', 'General Expenses'
  )),
  description TEXT NOT NULL,
  amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
  payment_mode TEXT NOT NULL,
  account_id UUID NOT NULL REFERENCES financial_accounts(id),
  bill_attachment_path TEXT,
  bill_attachment_name TEXT,
  status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'reversed')),
  reversal_of_id UUID REFERENCES expenses(id),
  notes TEXT,
  created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 22. Financial Transactions Ledger (Single Source of Truth for Accounts)
CREATE TABLE IF NOT EXISTS financial_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  txn_code TEXT NOT NULL UNIQUE,
  txn_date DATE NOT NULL,
  account_id UUID NOT NULL REFERENCES financial_accounts(id),
  direction TEXT NOT NULL CHECK (direction IN ('credit', 'debit')),
  amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  reference_type TEXT NOT NULL,
  reference_id UUID NOT NULL,
  payment_mode TEXT NOT NULL,
  transaction_ref TEXT,
  is_reversal BOOLEAN NOT NULL DEFAULT FALSE,
  reversal_of_id UUID REFERENCES financial_transactions(id),
  created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fin_txn_account_date ON financial_transactions (account_id, txn_date);
CREATE INDEX IF NOT EXISTS idx_fin_txn_ref ON financial_transactions (reference_type, reference_id);

-- 23. Receipts (Immutable issued records)
CREATE TABLE IF NOT EXISTS receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_number TEXT NOT NULL UNIQUE,
  receipt_type TEXT NOT NULL CHECK (receipt_type IN (
    'booking', 'advance_payment', 'final_payment',
    'vessel_issue', 'vessel_return', 'vessel_rental',
    'donation', 'general_income'
  )),
  reference_type TEXT NOT NULL,
  reference_id UUID NOT NULL,
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  customer_name TEXT NOT NULL,
  receipt_date DATE NOT NULL,
  total_amount_paise BIGINT NOT NULL DEFAULT 0,
  paid_amount_paise BIGINT NOT NULL DEFAULT 0,
  balance_amount_paise BIGINT NOT NULL DEFAULT 0,
  payment_mode TEXT,
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  language TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'ta')),
  issued_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  reprint_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_receipts_ref ON receipts (reference_type, reference_id);

-- 24. Audit Logs (Append-Only Immutable)
CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  user_email TEXT,
  user_role TEXT,
  action TEXT NOT NULL,
  module TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_module ON audit_logs (module);

CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Audit logs are immutable and cannot be updated or deleted';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_no_update ON audit_logs;
CREATE TRIGGER trg_audit_logs_no_update
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();

-- 25. App Settings
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value_json JSONB NOT NULL,
  description TEXT,
  updated_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 26. Festivals and Events (Sidebar #14 + Calendar blocked dates)
CREATE TABLE IF NOT EXISTS festivals_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_code TEXT NOT NULL UNIQUE,
  title_en TEXT NOT NULL,
  title_ta TEXT NOT NULL,
  event_date DATE NOT NULL,
  end_date DATE,
  event_type TEXT NOT NULL CHECK (event_type IN ('festival', 'pooja', 'special_event', 'blocked_date')),
  mandabam_id UUID REFERENCES mandabams(id) ON DELETE SET NULL,
  blocks_mandabam BOOLEAN NOT NULL DEFAULT FALSE,
  budget_paise BIGINT NOT NULL DEFAULT 0 CHECK (budget_paise >= 0),
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_festivals_events_updated_at BEFORE UPDATE ON festivals_events
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
