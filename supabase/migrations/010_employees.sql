-- Optional SQL migration for dedicated Employees & Talent Bench table.
-- Note: ACES Leads automatically persists employees even before this migration is run.

create table if not exists public.employees (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  email text not null default '',
  domain text not null default '',
  role_title text not null default '',
  skills jsonb not null default '[]'::jsonb,
  credentials text not null default '',
  experience_years numeric,
  location text not null default '',
  availability text not null default 'available'
    check (availability in ('available', 'assigned', 'on_project', 'inactive')),
  hourly_rate text not null default '',
  phone text not null default '',
  linkedin_url text not null default '',
  portfolio_url text not null default '',
  resume_text text not null default '',
  resume_filename text not null default '',
  resume_url text not null default '',
  tailored_resumes jsonb not null default '[]'::jsonb,
  notes text not null default '',
  created_by uuid references public.team_members(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_employees_email on public.employees (lower(email));
create index if not exists idx_employees_domain on public.employees (domain);
create index if not exists idx_employees_availability on public.employees (availability);
create index if not exists idx_employees_updated_at on public.employees (updated_at desc);

alter table public.employees enable row level security;
