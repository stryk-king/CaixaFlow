-- Rate limiting for anonymous public customer registration.
-- Additive: does not alter existing customer, receivable or seller records.
CREATE TABLE IF NOT EXISTS public_registration_rate_limits (
  rate_key TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  request_count INTEGER NOT NULL CHECK (request_count >= 1),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_public_registration_rate_limits_updated
  ON public_registration_rate_limits(updated_at);
