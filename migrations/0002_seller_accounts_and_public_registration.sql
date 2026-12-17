-- CaixaFlow seller isolation, onboarding and subscription foundation.
-- Apply after reviewing against the live D1 database. This migration is additive.
PRAGMA foreign_keys = ON;

-- One authenticated seller owns one isolated workspace / customer wallet.
CREATE TABLE IF NOT EXISTS seller_accounts (
  user_id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL CHECK (length(display_name) BETWEEN 1 AND 120),
  subscription_plan TEXT NOT NULL DEFAULT 'monthly' CHECK (subscription_plan IN ('monthly','annual')),
  subscription_status TEXT NOT NULL DEFAULT 'pending' CHECK (subscription_status IN ('pending','trialing','active','past_due','cancelled','suspended')),
  current_period_start TEXT,
  current_period_end TEXT,
  billing_provider TEXT,
  billing_customer_id TEXT,
  billing_subscription_id TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_seller_accounts_status ON seller_accounts(subscription_status);

-- Platform-owner-issued invitations. Only token hashes are stored.
CREATE TABLE IF NOT EXISTS seller_invites (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  created_by_user_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  accepted_by_user_id TEXT UNIQUE,
  accepted_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Each seller gets a public customer-registration link / QR target.
-- The token is random and only its SHA-256 hash is persisted.
CREATE TABLE IF NOT EXISTS public_registration_links (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL UNIQUE,
  token_hash TEXT NOT NULL UNIQUE,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  rotated_at TEXT,
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
);

-- Idempotency and abuse controls for anonymous customer registrations.
CREATE TABLE IF NOT EXISTS public_registration_events (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (workspace_id, customer_id) REFERENCES customers(workspace_id, id) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_public_registration_events_workspace_created
  ON public_registration_events(workspace_id, created_at);

-- Customer identity is scoped to a seller workspace; same phone in another
-- seller's workspace is intentionally a different customer record.
CREATE INDEX IF NOT EXISTS idx_customers_workspace_phone
  ON customers(workspace_id, phone);
