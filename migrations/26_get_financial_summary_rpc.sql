-- ==================================================================================
-- MIGRATION 26: High-performance financial summary and balance calculation via Postgres RPC
-- Solves the silent 1,000-row PostgREST limit and accelerates balance calculations
-- ==================================================================================

-- 1. Function: get_financial_summary
-- Calculates total income, total expenses, cash adjustments, profit, and balance in a single database roundtrip.
CREATE OR REPLACE FUNCTION get_financial_summary(
    p_business_id UUID,
    p_start_date TIMESTAMPTZ DEFAULT NULL,
    p_end_date TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSON AS $$
DECLARE
    v_total_income NUMERIC := 0;
    v_total_expenses NUMERIC := 0;
    v_adjustments NUMERIC := 0;
    v_profit NUMERIC := 0;
    v_balance NUMERIC := 0;
BEGIN
    -- 1. Total Ingresos (ventas, cuotas, iniciales - excluyendo ajustes de caja)
    SELECT COALESCE(SUM(amount), 0) INTO v_total_income
    FROM financial_transactions
    WHERE business_id = p_business_id
      AND type = 'INGRESO'
      AND category != 'AJUSTE_CAJA'
      AND (p_start_date IS NULL OR transaction_date >= p_start_date)
      AND (p_end_date IS NULL OR transaction_date <= p_end_date);

    -- 2. Total Egresos (compras de vehículos, gastos operativos, retiros, etc.)
    SELECT COALESCE(SUM(amount), 0) INTO v_total_expenses
    FROM financial_transactions
    WHERE business_id = p_business_id
      AND type = 'EGRESO'
      AND (p_start_date IS NULL OR transaction_date >= p_start_date)
      AND (p_end_date IS NULL OR transaction_date <= p_end_date);

    -- 3. Total Ajustes de Caja (dinero agregado directamente sin ser ingreso de venta)
    SELECT COALESCE(SUM(amount), 0) INTO v_adjustments
    FROM financial_transactions
    WHERE business_id = p_business_id
      AND category = 'AJUSTE_CAJA'
      AND (p_start_date IS NULL OR transaction_date >= p_start_date)
      AND (p_end_date IS NULL OR transaction_date <= p_end_date);

    v_profit := v_total_income - v_total_expenses;
    v_balance := v_total_income + v_adjustments - v_total_expenses;

    RETURN json_build_object(
        'totalIncome', v_total_income,
        'totalExpenses', v_total_expenses,
        'adjustments', v_adjustments,
        'profit', v_profit,
        'balance', v_balance
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 2. Function: get_balance_global
-- Returns the global cumulative balance of a business.
CREATE OR REPLACE FUNCTION get_balance_global(p_business_id UUID)
RETURNS NUMERIC AS $$
DECLARE
    v_balance NUMERIC := 0;
BEGIN
    SELECT COALESCE(
        SUM(
            CASE 
                WHEN type = 'INGRESO' THEN amount 
                WHEN type = 'EGRESO' THEN -amount 
                ELSE 0 
            END
        ), 0
    ) INTO v_balance
    FROM financial_transactions
    WHERE business_id = p_business_id;

    RETURN v_balance;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
