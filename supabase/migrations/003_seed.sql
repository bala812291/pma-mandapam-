-- ============================================================================
-- Migration 003: Initial Seed Data (Idempotent)
-- Roles, Permissions, Mandabam, Function Rates, 34 Vessels, Accounts, Settings
-- ============================================================================

-- 1. Roles (5 required roles)
INSERT INTO roles (code, name_en, name_ta, description) VALUES
  ('super_admin', 'Super Admin', 'தலைமை நிர்வாகி', 'Full application access across all modules and settings'),
  ('temple_admin', 'Temple Admin', 'கோவில் நிர்வாகி', 'Manage temple operations, bookings, vessels, festivals, and rates'),
  ('accountant', 'Accountant', 'கணக்காளர்', 'Manage payments, income, expenses, accounts, donations, and financial reports'),
  ('booking_manager', 'Booking Manager', 'முன்பதிவு மேலாளர்', 'Manage bookings, customers, and vessel issues/returns'),
  ('staff', 'Staff', 'பணியாளர்', 'Limited operational access to view schedules and issue/receive vessels')
ON CONFLICT (code) DO NOTHING;

-- 2. Permissions
INSERT INTO permissions (code, module, description) VALUES
  ('dashboard.view', 'dashboard', 'View admin dashboard KPIs and charts'),
  ('bookings.view', 'bookings', 'View bookings and calendar'),
  ('bookings.manage', 'bookings', 'Create, update, confirm, and cancel bookings'),
  ('function_rates.view', 'function_rates', 'View function rate settings'),
  ('function_rates.manage', 'function_rates', 'Edit, add, activate, and deactivate function rates'),
  ('vessels.view', 'vessels', 'View vessel master inventory'),
  ('vessels.manage', 'vessels', 'Add/edit vessels, update stock and daily rates'),
  ('vessel_issue.manage', 'vessel_issues', 'Issue vessels to customers'),
  ('vessel_receive.manage', 'vessel_returns', 'Receive returned vessels and mark damaged/missing'),
  ('customers.view', 'customers', 'View customers and history'),
  ('customers.manage', 'customers', 'Create and edit customer records'),
  ('payments.manage', 'payments', 'Collect payments and generate receipts'),
  ('income.manage', 'income', 'Manage temple income entries'),
  ('expenses.manage', 'expenses', 'Manage expense entries and bills'),
  ('donations.manage', 'donations', 'Record donations and issue donation receipts'),
  ('accounts.manage', 'accounts', 'Manage accounts, transfers, and reconciliation'),
  ('reports.view', 'reports', 'View and export financial and operational reports'),
  ('festivals.manage', 'festivals', 'Manage festivals, poojas, and blocked mandabam dates'),
  ('users.manage', 'users', 'Create and manage admin users and role permissions'),
  ('audit_logs.view', 'audit_logs', 'View immutable system audit logs'),
  ('settings.manage', 'settings', 'Update temple and system settings')
ON CONFLICT (code) DO NOTHING;

-- 3. Role -> Permission mapping
-- super_admin gets all permissions
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p WHERE r.code = 'super_admin'
ON CONFLICT DO NOTHING;

-- temple_admin gets all except user management/system critical overrides (can view audit logs & manage operations)
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN (
  'dashboard.view', 'bookings.view', 'bookings.manage', 'function_rates.view', 'function_rates.manage',
  'vessels.view', 'vessels.manage', 'vessel_issue.manage', 'vessel_receive.manage',
  'customers.view', 'customers.manage', 'payments.manage', 'income.manage', 'expenses.manage',
  'donations.manage', 'accounts.manage', 'reports.view', 'festivals.manage', 'audit_logs.view', 'settings.manage'
) WHERE r.code = 'temple_admin'
ON CONFLICT DO NOTHING;

-- accountant
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN (
  'dashboard.view', 'bookings.view', 'function_rates.view', 'vessels.view',
  'customers.view', 'payments.manage', 'income.manage', 'expenses.manage',
  'donations.manage', 'accounts.manage', 'reports.view', 'audit_logs.view'
) WHERE r.code = 'accountant'
ON CONFLICT DO NOTHING;

-- booking_manager
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN (
  'dashboard.view', 'bookings.view', 'bookings.manage', 'function_rates.view',
  'vessels.view', 'vessel_issue.manage', 'vessel_receive.manage',
  'customers.view', 'customers.manage', 'payments.manage', 'festivals.manage'
) WHERE r.code = 'booking_manager'
ON CONFLICT DO NOTHING;

-- staff
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN (
  'dashboard.view', 'bookings.view', 'vessels.view',
  'vessel_issue.manage', 'vessel_receive.manage', 'customers.view'
) WHERE r.code = 'staff'
ON CONFLICT DO NOTHING;

-- 4. Default Mandabam
INSERT INTO mandabams (code, name_en, name_ta, location, capacity)
VALUES (
  'PMA-MAIN',
  'Sri Pattumuthu Ayyanar Mandabam',
  'ஸ்ரீ பட்டுமுத்து ஐயனார் மண்டபம்',
  'Temple Main Campus',
  600
)
ON CONFLICT (code) DO NOTHING;

-- 5. Initial Function Rates (Provisional reference values from handwritten notes)
INSERT INTO function_types (code, name_en, name_ta, base_rate_paise, effective_date, is_verified, is_active, description) VALUES
  ('FN-MARRIAGE', 'Marriage', 'திருமணம்', 6000000, CURRENT_DATE, FALSE, TRUE, 'Provisional reference rate - verify before final activation'),
  ('FN-NEW-HOME', 'New Home Function', 'புதுமனை புகுவிழா', 600000, CURRENT_DATE, FALSE, TRUE, 'Provisional reference rate - verify before final activation'),
  ('FN-BABY-SHOWER', 'Baby Shower', 'வளைகாப்பு', 600000, CURRENT_DATE, FALSE, TRUE, 'Provisional reference rate - verify before final activation'),
  ('FN-PUBERTY', 'Puberty Function', 'பூப்புனித நீராட்டு விழா', 600000, CURRENT_DATE, FALSE, TRUE, 'Provisional reference rate - verify before final activation'),
  ('FN-ALLIANCE', 'Alliance Function', 'நிச்சயதார்த்தம் / சம்பந்த விழா', 500000, CURRENT_DATE, FALSE, TRUE, 'Provisional reference rate - verify before final activation'),
  ('FN-MEETING', 'Meeting', 'கூட்டம்', 200000, CURRENT_DATE, FALSE, TRUE, 'Provisional reference rate - verify before final activation')
ON CONFLICT (code) DO NOTHING;

-- 6. Initial 34 Vessels from PMA Inventory Spreadsheet (Original Tamil names preserved)
INSERT INTO vessels (vessel_code, name_ta, name_en, category, initial_stock, available_stock, daily_rate_paise, rate_configured, description) VALUES
  ('VSL-001', '50 படி லவி', '50 Padi Lavi', 'Lavi / Large Vessels', 1, 1, 5000, TRUE, 'Initial inventory seed - daily rental rate'),
  ('VSL-002', '45 படி லவி', '45 Padi Lavi', 'Lavi / Large Vessels', 1, 1, 5000, TRUE, 'Initial inventory seed - daily rental rate'),
  ('VSL-003', '40 படி லவி', '40 Padi Lavi', 'Lavi / Large Vessels', 1, 1, 5000, TRUE, 'Initial inventory seed - daily rental rate'),
  ('VSL-004', '35 படி லவி', '35 Padi Lavi', 'Lavi / Large Vessels', 1, 1, 5000, TRUE, 'Initial inventory seed - daily rental rate'),
  ('VSL-005', '30 படி லவி', '30 Padi Lavi', 'Lavi / Large Vessels', 1, 1, 5000, TRUE, 'Initial inventory seed - daily rental rate'),
  ('VSL-006', '25 படி லவி', '25 Padi Lavi', 'Lavi / Large Vessels', 1, 1, 5000, TRUE, 'Initial inventory seed - daily rental rate'),
  ('VSL-007', '20 படி லவி', '20 Padi Lavi', 'Lavi / Large Vessels', 1, 1, 3000, TRUE, 'Initial inventory seed - daily rental rate'),
  ('VSL-008', '15 படி லவி', '15 Padi Lavi', 'Lavi / Large Vessels', 1, 1, 3000, TRUE, 'Initial inventory seed - daily rental rate'),
  ('VSL-009', '12 படி லவி', '12 Padi Lavi', 'Lavi / Large Vessels', 1, 1, 3000, TRUE, 'Initial inventory seed - daily rental rate'),
  ('VSL-010', '10 படி லவி', '10 Padi Lavi', 'Lavi / Large Vessels', 1, 1, 3000, TRUE, 'Initial inventory seed - daily rental rate'),
  ('VSL-011', '8 படி லவி', '8 Padi Lavi', 'Lavi / Large Vessels', 1, 1, 3000, TRUE, 'Initial inventory seed - daily rental rate'),
  ('VSL-012', '5 படி லவி', '5 Padi Lavi', 'Lavi / Large Vessels', 1, 1, 3000, TRUE, 'Initial inventory seed - daily rental rate'),
  ('VSL-013', '3 படி லவி', '3 Padi Lavi', 'Lavi / Large Vessels', 1, 1, 3000, TRUE, 'Initial inventory seed - daily rental rate'),
  ('VSL-014', 'லேடிமிடி', 'Ledimidi', 'Cooking Vessels', 12, 12, NULL, FALSE, 'Daily rental rate to be configured by Super Admin'),
  ('VSL-015', 'அன்னசட்டி', 'Annasatti', 'Cooking Vessels', 9, 9, 1000, TRUE, 'Initial inventory seed - daily rental rate'),
  ('VSL-016', 'இட்லிசட்டி', 'Idlisatti', 'Cooking Vessels', 1, 1, 5000, TRUE, 'Initial inventory seed - daily rental rate'),
  ('VSL-017', 'வடசட்டி', 'Vadasatti', 'Cooking Vessels', 1, 1, 1000, TRUE, 'Initial inventory seed - daily rental rate'),
  ('VSL-018', 'வாழி', 'Vaazhi', 'Buckets & Containers', 19, 19, 1000, TRUE, 'Initial inventory seed - daily rental rate'),
  ('VSL-019', 'வாழிக்கரண்டி', 'Vaazhikarandi', 'Ladles & Spoons', 15, 15, 300, TRUE, 'Initial inventory seed - daily rental rate'),
  ('VSL-020', 'இரும்பு கரண்டி', 'Iron Ladle', 'Ladles & Spoons', 2, 2, 1500, TRUE, 'Initial inventory seed - daily rental rate'),
  ('VSL-021', 'பால்கண்டி', 'Paalkandi', 'Ladles & Spoons', 1, 1, 1000, TRUE, 'Initial inventory seed - daily rental rate'),
  ('VSL-022', 'வாஸ் ஜக்கு', 'Wash Jug', 'Water & Serving', 6, 6, 300, TRUE, 'Initial inventory seed - daily rental rate'),
  ('VSL-023', 'தண்ணீர் கேத்தல்', 'Water Kettle', 'Water & Serving', 2, 2, 300, TRUE, 'Initial inventory seed - daily rental rate'),
  ('VSL-024', 'தண்ணீர் மக்கு', 'Water Mug', 'Water & Serving', 2, 2, 300, TRUE, 'Initial inventory seed - daily rental rate'),
  ('VSL-025', 'மிக்கலி', 'Mikkali', 'Tools & Appliances', 1, 1, 2500, TRUE, 'Initial inventory seed - daily rental rate'),
  ('VSL-026', 'குத்துசட்டி', 'Kuthusatti', 'Cooking Vessels', 1, 1, 1000, TRUE, 'Initial inventory seed - daily rental rate'),
  ('VSL-027', 'அன்னசகடை', 'Annasakadai', 'Serving', 2, 2, 1000, TRUE, 'Initial inventory seed - daily rental rate'),
  ('VSL-028', 'அன்னகூட்டு', 'Annakootu', 'Serving', 10, 10, 300, TRUE, 'Initial inventory seed - daily rental rate'),
  ('VSL-029', 'அரிவாள் மனை', 'Arivaal Manai', 'Tools & Appliances', 4, 4, 1000, TRUE, 'Initial inventory seed - daily rental rate'),
  ('VSL-030', 'திருவி', 'Thiruvi (Coconut Scraper)', 'Tools & Appliances', 1, 1, 2500, TRUE, 'Initial inventory seed - daily rental rate'),
  ('VSL-031', 'சிலிண்டர் அடுப்பு', 'Cylinder Stove', 'Tools & Appliances', 3, 3, 2800, TRUE, 'Initial inventory seed - daily rental rate'),
  ('VSL-032', 'பந்தி டேபிள்', 'Panthi Table', 'Furniture', 15, 15, 2000, TRUE, 'Initial inventory seed - daily rental rate'),
  ('VSL-033', 'பந்தி சேர்', 'Panthi Chair', 'Furniture', 50, 50, 1000, TRUE, 'Initial inventory seed - daily rental rate'),
  ('VSL-034', 'மொய்பேடின்', 'Moi Basin / Pedin', 'Serving', 1, 1, 2500, TRUE, 'Initial inventory seed - daily rental rate')
ON CONFLICT (vessel_code) DO NOTHING;

-- Initial stock movement log for vessels without movements yet
INSERT INTO vessel_stock_movements (vessel_id, movement_type, quantity_delta, balance_after, reference_type, notes)
SELECT v.id, 'initial', v.initial_stock, v.available_stock, 'seed', 'Initial spreadsheet inventory seed'
FROM vessels v
WHERE NOT EXISTS (
  SELECT 1 FROM vessel_stock_movements m WHERE m.vessel_id = v.id AND m.movement_type = 'initial'
);

-- 7. Financial Accounts
INSERT INTO financial_accounts (account_code, name_en, name_ta, account_type, opening_balance_paise) VALUES
  ('ACC-CASH', 'Cash in Hand', 'கையிருப்பு ரொக்கம்', 'cash', 0),
  ('ACC-BANK', 'Temple Bank Account', 'கோவில் வங்கி கணக்கு', 'bank', 0)
ON CONFLICT (account_code) DO NOTHING;

-- 8. App Settings
INSERT INTO app_settings (key, value_json, description) VALUES
  ('temple_info', '{"name_en":"Sri Pattumuthu Ayyanar Temple & Mandabam","name_ta":"ஸ்ரீ பட்டுமுத்து ஐயனார் திருக்கோவில் மற்றும் மண்டபம்","address":"Tamil Nadu, India","phone":"","receipt_prefix":"PMA"}', 'Temple branding and receipt header settings'),
  ('rental_day_rule', '{"mode":"inclusive","min_days":1}', 'Vessel rental day counting convention: inclusive (return - issue + 1) or exclusive_min1 (max(1, return - issue))'),
  ('payment_modes', '["cash","upi","bank_transfer","card","cheque"]', 'Enabled payment modes across bookings, vessels, income, and donations'),
  ('localization', '{"default_language":"en","timezone":"Asia/Kolkata","date_format":"DD-MM-YYYY","currency":"INR"}', 'Regional and formatting defaults')
ON CONFLICT (key) DO NOTHING;
