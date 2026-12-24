-- ============================================================================
-- Migration 002: Supabase Row-Level Security (RLS) & Storage Policies
-- Run in Supabase SQL Editor / supabase db push after 001_schema.sql.
-- Note: Backend API uses service_role key with explicit RBAC checks, and RLS
-- prevents any direct unauthenticated / unauthorized client access via anon key.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT AS $$
  SELECT r.code
  FROM profiles p
  JOIN roles r ON r.id = p.role_id
  WHERE p.id = auth.uid() AND p.is_active = TRUE
  LIMIT 1;
$$ LANGUAGE sql STABLE SECURITY DEFINER;

CREATE OR REPLACE FUNCTION public.is_active_admin()
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles WHERE id = auth.uid() AND is_active = TRUE
  );
$$ LANGUAGE sql STABLE SECURITY DEFINER;

-- Enable RLS across all tables
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOR tbl IN
    SELECT tablename FROM pg_tables WHERE schemaname = 'public'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
  END LOOP;
END $$;

-- Read access for authenticated active admin profiles (no public anon access)
CREATE POLICY "Admins read own profile or super_admin reads all" ON profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.current_user_role() = 'super_admin');

CREATE POLICY "Super admin manages profiles" ON profiles
  FOR ALL TO authenticated
  USING (public.current_user_role() = 'super_admin')
  WITH CHECK (public.current_user_role() = 'super_admin');

-- Audit logs: append-only for active admins, read-only for super_admin/temple_admin/accountant
CREATE POLICY "Audit logs read authorized" ON audit_logs
  FOR SELECT TO authenticated
  USING (public.current_user_role() IN ('super_admin', 'temple_admin', 'accountant'));

CREATE POLICY "Audit logs insert active admin" ON audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (public.is_active_admin());

-- Operational tables: active authenticated admins only (fine-grained RBAC enforced by API)
DO $$
DECLARE
  tbl TEXT;
  op_tables TEXT[] := ARRAY[
    'roles', 'permissions', 'role_permissions', 'login_history',
    'customers', 'mandabams', 'function_types', 'function_rate_history',
    'bookings', 'booking_payments', 'vessels', 'vessel_stock_movements',
    'vessel_issues', 'vessel_issue_items', 'vessel_returns', 'vessel_return_items',
    'vessel_payments', 'donations', 'income', 'expenses',
    'financial_accounts', 'financial_transactions', 'receipts',
    'app_settings', 'festivals_events'
  ];
BEGIN
  FOREACH tbl IN ARRAY op_tables LOOP
    EXECUTE format(
      'CREATE POLICY "Active admins access %1$s" ON public.%1$I FOR ALL TO authenticated USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());',
      tbl
    );
  END LOOP;
END $$;

-- Private Supabase Storage bucket for expense bills & attachments
INSERT INTO storage.buckets (id, name, public)
VALUES ('temple-bills', 'temple-bills', FALSE)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Authenticated active admins upload bills"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'temple-bills' AND public.is_active_admin());

CREATE POLICY "Authenticated active admins read bills"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'temple-bills' AND public.is_active_admin());
