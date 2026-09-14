-- Add closed_at column to installment_plans to record when a delivery was closed
ALTER TABLE installment_plans ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ;

-- For existing closed plans without closed_at, default to current timestamp
UPDATE installment_plans 
SET closed_at = NOW() 
WHERE status = 'CERRADO' AND closed_at IS NULL;
