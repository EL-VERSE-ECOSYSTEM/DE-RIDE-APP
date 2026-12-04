-- Cancellation audit fields for wallet-funded bike rides and parcel jobs.
-- payment_status already tracks whether the passenger was refunded.
ALTER TABLE ride_orders ADD COLUMN IF NOT EXISTS cancellation_reason text;
ALTER TABLE ride_orders ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;
ALTER TABLE ride_orders ADD COLUMN IF NOT EXISTS refunded_at timestamptz;

ALTER TABLE parcel_orders ADD COLUMN IF NOT EXISTS cancellation_reason text;
ALTER TABLE parcel_orders ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;
ALTER TABLE parcel_orders ADD COLUMN IF NOT EXISTS refunded_at timestamptz;

CREATE INDEX IF NOT EXISTS ride_orders_cancelled_idx ON ride_orders(cancelled_at) WHERE status='CANCELLED';
CREATE INDEX IF NOT EXISTS parcel_orders_cancelled_idx ON parcel_orders(cancelled_at) WHERE status='CANCELLED';
