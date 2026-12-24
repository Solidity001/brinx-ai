/*
  Girnt Computational Trading Infrastructure
  Migration: 20261217000001_girnt_core_schema.sql
  Complete persistent data layer, integer minor-unit accounting, RLS policies,
  private storage bucket configuration, and Supabase Realtime publication.
*/

create extension if not exists "pgcrypto";

/* 01. Profiles */
create table if not exists public.profiles (
  id uuid primary key,
  display_name text,
  avatar_url text,
  role text not null default 'user' check (role in ('user', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

/* 02. Wallets & Signed Challenge Nonces */
create table if not exists public.wallets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  address text not null,
  chain_id integer not null default 46630,
  verified_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint wallets_address_lower_check check (address = lower(address)),
  constraint wallets_address_unique unique (address)
);

create index if not exists idx_wallets_user_id on public.wallets(user_id);

create table if not exists public.wallet_auth_nonces (
  nonce text primary key,
  address text not null,
  chain_id integer not null,
  domain text not null,
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  consumed_at timestamptz
);

create index if not exists idx_wallet_auth_nonces_address on public.wallet_auth_nonces(address);

/* 03. Market Assets */
create table if not exists public.market_assets (
  id text primary key,
  provider text not null,
  symbol text not null,
  name text not null,
  asset_type text not null check (asset_type in ('crypto', 'equity', 'etf', 'stock_token')),
  exchange text not null,
  currency text not null default 'USD',
  metadata jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint market_assets_provider_symbol_unique unique (provider, symbol, asset_type)
);

create index if not exists idx_market_assets_symbol on public.market_assets(symbol);
create index if not exists idx_market_assets_type on public.market_assets(asset_type);

/* 04. Watchlists & Watchlist Items */
create table if not exists public.watchlists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null default 'Primary Watchlist',
  created_at timestamptz not null default now()
);

create index if not exists idx_watchlists_user_id on public.watchlists(user_id);

create table if not exists public.watchlist_items (
  id uuid primary key default gen_random_uuid(),
  watchlist_id uuid not null references public.watchlists(id) on delete cascade,
  asset_id text not null,
  created_at timestamptz not null default now(),
  constraint watchlist_items_unique unique (watchlist_id, asset_id)
);

create index if not exists idx_watchlist_items_watchlist_id on public.watchlist_items(watchlist_id);

/* 05. Strategies & Strategy Versions (including future Marketplace preparation) */
create table if not exists public.strategies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  description text not null default '',
  visibility text not null default 'private' check (visibility in ('private', 'public')),
  marketplace_status text not null default 'draft' check (marketplace_status in ('draft', 'pending_validation', 'published', 'suspended')),
  execution_price_minor_units bigint not null default 0 check (execution_price_minor_units >= 0),
  current_version integer not null default 1 check (current_version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_strategies_user_id on public.strategies(user_id);
create index if not exists idx_strategies_visibility on public.strategies(visibility);

create table if not exists public.strategy_versions (
  id uuid primary key default gen_random_uuid(),
  strategy_id uuid not null references public.strategies(id) on delete cascade,
  version integer not null check (version >= 1),
  strategy_definition jsonb not null,
  definition_hash text not null,
  created_at timestamptz not null default now(),
  constraint strategy_versions_unique unique (strategy_id, version)
);

create index if not exists idx_strategy_versions_strategy_id on public.strategy_versions(strategy_id);
create index if not exists idx_strategy_versions_hash on public.strategy_versions(definition_hash);

/* 06. Compute Quotes (integer minor units, expiring, bound to input_hash) */
create table if not exists public.compute_quotes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  operation text not null check (operation in ('strategy_generate', 'backtest', 'optimize', 'simulate', 'portfolio_analyze')),
  tier text not null default 'free' check (tier in ('free', 'standard', 'advanced', 'deep', 'gpu_accelerated')),
  input_hash text not null,
  price_minor_units bigint not null check (price_minor_units >= 0),
  currency text not null default 'USDG',
  chain_id integer not null default 46630,
  token_address text not null default '',
  recipient_address text not null default '',
  expires_at timestamptz not null,
  status text not null default 'active' check (status in ('active', 'authorized', 'consumed', 'expired', 'cancelled')),
  created_at timestamptz not null default now()
);

create index if not exists idx_compute_quotes_user_id on public.compute_quotes(user_id);
create index if not exists idx_compute_quotes_status_expires on public.compute_quotes(status, expires_at);

/* 07. Compute Jobs */
create table if not exists public.compute_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  strategy_version_id uuid references public.strategy_versions(id) on delete set null,
  quote_id uuid references public.compute_quotes(id) on delete restrict,
  idempotency_key text,
  operation text not null check (operation in ('strategy_generate', 'backtest', 'optimize', 'simulate', 'portfolio_analyze')),
  provider text not null check (provider in ('ai_inference', 'cpu_quant', 'runpod_gpu')),
  execution_type text not null check (execution_type in ('Managed AI Inference', 'Quantitative Compute', 'GPU Accelerated')),
  status text not null default 'CREATED' check (
    status in (
      'CREATED',
      'AWAITING_PAYMENT',
      'QUEUED',
      'RUNNING',
      'VALIDATING',
      'COMPLETED',
      'FAILED',
      'CANCELLED',
      'REFUNDED'
    )
  ),
  progress integer check (progress is null or (progress >= 0 and progress <= 100)),
  input jsonb not null,
  input_hash text not null,
  max_authorized_minor_units bigint not null default 0 check (max_authorized_minor_units >= 0),
  provider_job_id text,
  hardware_metadata jsonb,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  error_code text,
  error_message text,
  constraint compute_jobs_user_idempotency_unique unique (user_id, idempotency_key),
  constraint compute_jobs_quote_unique unique (quote_id)
);

create index if not exists idx_compute_jobs_user_id_created on public.compute_jobs(user_id, created_at desc);
create index if not exists idx_compute_jobs_status on public.compute_jobs(status);

/* 08. Compute Results */
create table if not exists public.compute_results (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null unique references public.compute_jobs(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  metrics jsonb not null default '{}'::jsonb,
  result_inline jsonb,
  result_storage_path text,
  dataset_hash text not null,
  engine_version text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_compute_results_user_id on public.compute_results(user_id);

/* 09. Payments (exact integer minor units, replay-proof unique chain+tx+log) */
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete restrict,
  quote_id uuid not null unique references public.compute_quotes(id) on delete restrict,
  job_id uuid references public.compute_jobs(id) on delete set null,
  chain_id integer not null,
  transaction_hash text not null,
  log_index integer not null check (log_index >= 0),
  payer_address text not null,
  recipient_address text not null,
  token_address text not null,
  amount_minor_units bigint not null check (amount_minor_units > 0),
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'failed', 'refunded')),
  failure_reason text,
  created_at timestamptz not null default now(),
  confirmed_at timestamptz,
  constraint payments_chain_tx_log_unique unique (chain_id, transaction_hash, log_index)
);

create index if not exists idx_payments_user_id on public.payments(user_id, created_at desc);

/* 10. Agent Profiles & Scoped API Keys */
create table if not exists public.agent_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  description text not null default '',
  framework text not null default 'custom',
  created_at timestamptz not null default now()
);

create index if not exists idx_agent_profiles_user_id on public.agent_profiles(user_id);

create table if not exists public.api_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  agent_profile_id uuid references public.agent_profiles(id) on delete set null,
  name text not null,
  key_hash text not null unique,
  key_prefix text not null,
  scopes text[] not null default array['markets:read', 'research:run', 'jobs:read']::text[],
  per_job_limit_minor_units bigint not null default 5000000 check (per_job_limit_minor_units >= 0),
  daily_budget bigint not null default 25000000 check (daily_budget >= 0),
  revoked_at timestamptz,
  last_used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_api_keys_user_id on public.api_keys(user_id);
create index if not exists idx_api_keys_hash on public.api_keys(key_hash);

/* 11. Usage Records */
create table if not exists public.usage_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  job_id uuid references public.compute_jobs(id) on delete set null,
  api_key_id uuid references public.api_keys(id) on delete set null,
  provider text not null,
  operation text not null,
  internal_cost bigint not null default 0 check (internal_cost >= 0),
  billed_amount bigint not null default 0 check (billed_amount >= 0),
  created_at timestamptz not null default now()
);

create index if not exists idx_usage_records_user_id_created on public.usage_records(user_id, created_at desc);

/* 12. GPU Early Access & User Feedback */
create table if not exists public.gpu_early_access (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  workload_type text not null,
  expected_frequency text not null,
  requested_compute_scale text not null,
  estimated_budget bigint not null default 0 check (estimated_budget >= 0),
  created_at timestamptz not null default now()
);

create table if not exists public.user_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  category text not null,
  message text not null,
  created_at timestamptz not null default now()
);

/* 13. Demand Validation Product Events & Admin Configuration + Audit Logs */
create table if not exists public.product_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  session_id text,
  event_name text not null,
  properties jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_product_events_name_created on public.product_events(event_name, created_at desc);

create table if not exists public.platform_config (
  key text primary key,
  value jsonb not null,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  admin_user_id uuid not null references public.profiles(id) on delete restrict,
  action text not null,
  target_key text not null,
  previous_value jsonb,
  next_value jsonb,
  created_at timestamptz not null default now()
);

/* Row Level Security */
alter table public.profiles enable row level security;
alter table public.wallets enable row level security;
alter table public.wallet_auth_nonces enable row level security;
alter table public.market_assets enable row level security;
alter table public.watchlists enable row level security;
alter table public.watchlist_items enable row level security;
alter table public.strategies enable row level security;
alter table public.strategy_versions enable row level security;
alter table public.compute_quotes enable row level security;
alter table public.compute_jobs enable row level security;
alter table public.compute_results enable row level security;
alter table public.payments enable row level security;
alter table public.agent_profiles enable row level security;
alter table public.api_keys enable row level security;
alter table public.usage_records enable row level security;
alter table public.gpu_early_access enable row level security;
alter table public.user_feedback enable row level security;
alter table public.product_events enable row level security;
alter table public.platform_config enable row level security;
alter table public.admin_audit_logs enable row level security;

/* Profiles: users read & update own display fields only */
create policy "profiles_select_own" on public.profiles
  for select using (auth.uid() = id);

create policy "profiles_update_own" on public.profiles
  for update using (auth.uid() = id)
  with check (auth.uid() = id and role = 'user');

/* Wallets: read-only for owner; mutations exclusively via verified server worker */
create policy "wallets_select_own" on public.wallets
  for select using (auth.uid() = user_id);

/* Market assets: publicly readable */
create policy "market_assets_select_all" on public.market_assets
  for select using (true);

/* Watchlists & items: owner CRUD */
create policy "watchlists_owner_all" on public.watchlists
  for all using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "watchlist_items_owner_all" on public.watchlist_items
  for all using (
    exists (
      select 1 from public.watchlists w
      where w.id = watchlist_items.watchlist_id and w.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.watchlists w
      where w.id = watchlist_items.watchlist_id and w.user_id = auth.uid()
    )
  );

/* Strategies: owner full access; explicitly published strategies readable */
create policy "strategies_select_own_or_public" on public.strategies
  for select using (auth.uid() = user_id or visibility = 'public');

create policy "strategies_insert_own" on public.strategies
  for insert with check (auth.uid() = user_id);

create policy "strategies_update_own" on public.strategies
  for update using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "strategies_delete_own" on public.strategies
  for delete using (auth.uid() = user_id);

create policy "strategy_versions_select_own_or_public" on public.strategy_versions
  for select using (
    exists (
      select 1 from public.strategies s
      where s.id = strategy_versions.strategy_id
        and (s.user_id = auth.uid() or s.visibility = 'public')
    )
  );

create policy "strategy_versions_insert_own" on public.strategy_versions
  for insert with check (
    exists (
      select 1 from public.strategies s
      where s.id = strategy_versions.strategy_id and s.user_id = auth.uid()
    )
  );

/* Quotes, Jobs, Results, Payments, Usage: strictly read-only for owner; writes are server-controlled */
create policy "compute_quotes_select_own" on public.compute_quotes
  for select using (auth.uid() = user_id);

create policy "compute_jobs_select_own" on public.compute_jobs
  for select using (auth.uid() = user_id);

create policy "compute_results_select_own" on public.compute_results
  for select using (auth.uid() = user_id);

create policy "payments_select_own" on public.payments
  for select using (auth.uid() = user_id);

create policy "usage_records_select_own" on public.usage_records
  for select using (auth.uid() = user_id);

/* Agent profiles & API keys: owner read; server manages hashed key creation & revocation */
create policy "agent_profiles_select_own" on public.agent_profiles
  for select using (auth.uid() = user_id);

create policy "api_keys_select_own" on public.api_keys
  for select using (auth.uid() = user_id);

/* Feedback & GPU early access: owner read */
create policy "gpu_early_access_select_own" on public.gpu_early_access
  for select using (auth.uid() = user_id);

create policy "user_feedback_select_own" on public.user_feedback
  for select using (auth.uid() = user_id);

/* Private storage bucket for large compute result artifacts */
insert into storage.buckets (id, name, public)
values ('compute-results', 'compute-results', false)
on conflict (id) do nothing;

/* Realtime publication for authorized compute_jobs updates */
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.compute_jobs;
  end if;
exception
  when duplicate_object then null;
end $$;
