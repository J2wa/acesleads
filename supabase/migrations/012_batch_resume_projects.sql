-- Optional SQL migration for Employee Master Profile extensions, ACES Projects,
-- Versioned Project Resumes, and Batch Resume Runs.
-- Note: ACES Leads automatically persists all of these via Supabase csv_imports JSONB fallback
-- even before this migration is executed.

alter table if exists public.employees
  add column if not exists preferred_resume_name text not null default '',
  add column if not exists team_member_id uuid references public.team_members(id) on delete set null,
  add column if not exists contact_visibility jsonb not null default '{"show_email":true,"show_phone":false,"show_location":true,"show_linkedin":true,"show_portfolio":true}'::jsonb,
  add column if not exists work_experiences jsonb not null default '[]'::jsonb,
  add column if not exists education jsonb not null default '[]'::jsonb,
  add column if not exists languages jsonb not null default '[]'::jsonb,
  add column if not exists tools jsonb not null default '[]'::jsonb,
  add column if not exists certifications jsonb not null default '[]'::jsonb,
  add column if not exists profile_updated_at timestamptz not null default now();

create table if not exists public.resume_projects (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  project_category text not null default 'custom',
  status text not null default 'active',
  data jsonb not null default '{}'::jsonb,
  created_by uuid references public.team_members(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_resume_projects_updated_at on public.resume_projects (updated_at desc);

alter table public.resume_projects enable row level security;

create table if not exists public.project_resumes (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  employee_id uuid not null,
  version integer not null default 1,
  status text not null default 'finalized',
  data jsonb not null default '{}'::jsonb,
  generated_by uuid references public.team_members(id) on delete set null,
  generated_at timestamptz not null default now()
);

create index if not exists idx_project_resumes_project_id on public.project_resumes (project_id);
create index if not exists idx_project_resumes_employee_id on public.project_resumes (employee_id);
create index if not exists idx_project_resumes_generated_at on public.project_resumes (generated_at desc);

alter table public.project_resumes enable row level security;

create table if not exists public.resume_batch_runs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  data jsonb not null default '{}'::jsonb,
  created_by uuid references public.team_members(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_resume_batch_runs_project_id on public.resume_batch_runs (project_id);

alter table public.resume_batch_runs enable row level security;
