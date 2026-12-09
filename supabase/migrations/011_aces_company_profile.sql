-- Optional SQL migration for dedicated ACES Company Profile & Knowledge Base singleton table.
-- Note: ACES Leads automatically persists the ACES company profile even before this migration is run.

create table if not exists public.aces_company_profile (
  id integer primary key default 1 check (id = 1),
  data jsonb not null default '{}'::jsonb,
  updated_by uuid references public.team_members(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.aces_company_profile enable row level security;
