-- ==================================================================================
-- MIGRATION 27: Expense approval workflow (expense_requests table)
-- Mirrors payment_records approval flow: pending expenses do not affect
-- financial_transactions or balance until approved by an authorized user.
-- ==================================================================================

CREATE TABLE IF NOT EXISTS expense_requests (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    business_id UUID REFERENCES businesses(id) ON DELETE CASCADE NOT NULL,
    user_id UUID REFERENCES auth.users(id) NOT NULL,
    category TEXT NOT NULL,
    amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
    description TEXT,
    transaction_date TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL,
    status TEXT CHECK (status IN ('PENDIENTE', 'APROBADO', 'DENEGADO')) DEFAULT 'PENDIENTE' NOT NULL,
    created_by_name TEXT,
    approved_by UUID REFERENCES auth.users(id),
    approved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_expense_requests_business_status
    ON expense_requests (business_id, status, created_at DESC);

ALTER TABLE expense_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Members can view expense requests" ON expense_requests;
DROP POLICY IF EXISTS "Members can insert expense requests" ON expense_requests;
DROP POLICY IF EXISTS "Members can update expense requests" ON expense_requests;
DROP POLICY IF EXISTS "Admins can delete expense requests" ON expense_requests;

CREATE POLICY "Members can view expense requests"
    ON expense_requests FOR SELECT
    USING (business_id IN (SELECT public.get_my_business_ids()));

CREATE POLICY "Members can insert expense requests"
    ON expense_requests FOR INSERT
    WITH CHECK (business_id IN (SELECT public.get_my_business_ids()));

CREATE POLICY "Members can update expense requests"
    ON expense_requests FOR UPDATE
    USING (business_id IN (SELECT public.get_my_business_ids()));

CREATE POLICY "Admins can delete expense requests"
    ON expense_requests FOR DELETE
    USING (business_id IN (SELECT public.get_my_admin_business_ids()));
