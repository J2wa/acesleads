-- Optional SQL migration for dedicated Company Intel & Saved Tool Snapshots.
-- Note: ACES Leads automatically persists saved company intel even before this migration is run.

create table if not exists public.company_intel (
  company_id uuid primary key references public.companies(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_by uuid references public.team_members(id) on delete set null,
  updated_at timestamptz not null default now()
);

create index if not exists idx_company_intel_updated_at on public.company_intel (updated_at desc);

alter table public.company_intel enable row level security;
