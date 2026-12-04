-- Optional SQL migration for dedicated partners table & outreach tracking columns.
-- Note: The app automatically persists partners and outreach metadata even before this migration is run.

create table if not exists public.partners (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete set null,
  partner_name text not null,
  contact_name text not null default '',
  contact_email text not null default '',
  website text not null default '',
  status text not null default 'active'
    check (status in ('active', 'onboarding', 'negotiating', 'paused', 'completed')),
  agreed_rate text not null default '',
  billing_cycle text not null default '',
  contracts jsonb not null default '[]'::jsonb,
  jobs jsonb not null default '[]'::jsonb,
  next_action text not null default '',
  next_action_date date,
  owner_id uuid references public.team_members(id) on delete set null,
  notes text not null default '',
  created_by uuid references public.team_members(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_partners_status on public.partners (status);
create index if not exists idx_partners_next_action_date on public.partners (next_action_date);

alter table public.partners enable row level security;

alter table public.outreach_logs
  add column if not exists sent_from_email text default '',
  add column if not exists recipient_email text default '',
  add column if not exists is_external boolean not null default false,
  add column if not exists external_source text default '';
