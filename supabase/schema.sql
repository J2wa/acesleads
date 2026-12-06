-- ============================================================================
-- ACES Leads (leads.acesintelligence.xyz) — Supabase PostgreSQL Schema
-- Run this SQL in your Supabase Dashboard → SQL Editor to initialize the DB.
-- ============================================================================

create extension if not exists "pgcrypto";

-- 1. Team Members & Invite-Only Access Control
create table if not exists public.team_members (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique,
  email text unique not null,
  full_name text not null,
  role text not null default 'member' check (role in ('admin', 'manager', 'member')),
  title text not null default '',
  active boolean not null default true,
  invited_by uuid references public.team_members(id) on delete set null,
  last_login_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_team_members_email_lower on public.team_members (lower(email));

-- 2. Companies
create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  website text,
  domain text unique,
  industry text,
  region text,
  company_size text,
  source text not null default 'Manual',
  source_url text,
  source_post_title text not null default '',
  source_post_excerpt text not null default '',
  source_posted_at text not null default '',
  date_found date not null default current_date,
  buying_signal text,
  proposed_pitch text,
  service_fit text[] not null default '{}',
  fit_tier text not null default 'medium' check (fit_tier in ('high', 'medium', 'exploratory')),
  priority text not null default '' check (priority in ('', 'P0', 'P1', 'P2')),
  recent_funding text not null default '',
  funding_date text not null default '',
  outreach_wave text not null default '',
  instagram_url text not null default '',
  facebook_url text not null default '',
  owner_id uuid references public.team_members(id) on delete set null,
  notes text,
  created_by uuid references public.team_members(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_companies_domain on public.companies (lower(domain));
create index if not exists idx_companies_owner on public.companies (owner_id);
create index if not exists idx_companies_date_found on public.companies (date_found desc);
create index if not exists idx_companies_priority on public.companies (priority);
create index if not exists idx_companies_wave on public.companies (outreach_wave);

-- 3. Contacts (Decision-Makers per Company)
create table if not exists public.contacts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  full_name text not null,
  role text,
  email text,
  linkedin_url text,
  whatsapp text,
  phone text,
  preferred_channel text not null default 'email'
    check (preferred_channel in ('email', 'linkedin', 'whatsapp', 'call', 'vendor_application')),
  is_primary boolean not null default false,
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists idx_contacts_company on public.contacts (company_id);
create index if not exists idx_contacts_email_lower on public.contacts (lower(email));

-- 4. Outreach Templates
create table if not exists public.outreach_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  service_line text not null
    check (service_line in ('data_collection', 'annotation_data', 'model_evaluation', 'domain_expert_pods', 'business_systems', 'ai_agents', 'general')),
  channel text not null
    check (channel in ('email', 'linkedin', 'whatsapp', 'call', 'vendor_application')),
  subject_template text,
  body_template text not null,
  created_by uuid references public.team_members(id) on delete set null,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- 5. Opportunity Pipeline (Multiple opportunities per company)
create table if not exists public.opportunities (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  title text not null,
  owner_id uuid references public.team_members(id) on delete set null,
  stage text not null default 'new'
    check (stage in ('new', 'qualified', 'contacted', 'in_discussion', 'proposal_pilot', 'won', 'lost')),
  service_line text not null
    check (service_line in ('data_collection', 'annotation_data', 'model_evaluation', 'domain_expert_pods', 'business_systems', 'ai_agents')),
  estimated_value numeric(12, 2) not null default 0,
  next_action text,
  next_action_date date,
  paused_until date,
  stage_entered_at timestamptz not null default now(),
  source text not null default 'Manual',
  template_id uuid references public.outreach_templates(id) on delete set null,
  lost_reason text,
  notes text,
  created_by uuid references public.team_members(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_opportunities_company on public.opportunities (company_id);
create index if not exists idx_opportunities_owner on public.opportunities (owner_id);
create index if not exists idx_opportunities_stage on public.opportunities (stage);
create index if not exists idx_opportunities_next_action_date on public.opportunities (next_action_date);

-- 6. Shared Outreach History
create table if not exists public.outreach_logs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  opportunity_id uuid references public.opportunities(id) on delete set null,
  contact_id uuid references public.contacts(id) on delete set null,
  logged_by uuid references public.team_members(id) on delete set null,
  channel text not null
    check (channel in ('email', 'linkedin', 'whatsapp', 'call', 'vendor_application', 'meeting')),
  subject text,
  body text,
  pitch_summary text not null,
  template_id uuid references public.outreach_templates(id) on delete set null,
  replied boolean not null default false,
  reply_status text not null default 'awaiting'
    check (reply_status in ('awaiting', 'positive', 'neutral', 'objection', 'meeting_booked', 'no_response')),
  outcome text,
  sent_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists idx_outreach_company on public.outreach_logs (company_id, sent_at desc);
create index if not exists idx_outreach_opportunity on public.outreach_logs (opportunity_id, sent_at desc);

-- 7. Prospect Discovery Alerts & Review Queue
create table if not exists public.discovery_alerts (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  query_keywords text not null,
  service_line text not null
    check (service_line in ('data_collection', 'annotation_data', 'model_evaluation', 'domain_expert_pods', 'business_systems', 'ai_agents')),
  active boolean not null default true,
  created_by uuid references public.team_members(id) on delete set null,
  last_run_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.discovery_matches (
  id uuid primary key default gen_random_uuid(),
  alert_id uuid references public.discovery_alerts(id) on delete set null,
  company_name text not null,
  website text,
  domain text,
  source_url text,
  snippet text,
  buying_signal text not null,
  service_line text not null
    check (service_line in ('data_collection', 'annotation_data', 'model_evaluation', 'domain_expert_pods', 'business_systems', 'ai_agents')),
  status text not null default 'pending' check (status in ('pending', 'qualified', 'dismissed')),
  reviewed_by uuid references public.team_members(id) on delete set null,
  created_at timestamptz not null default now()
);

-- 8. CSV Import Audit Log
create table if not exists public.csv_imports (
  id uuid primary key default gen_random_uuid(),
  filename text not null,
  imported_by uuid references public.team_members(id) on delete set null,
  total_rows integer not null default 0,
  created_count integer not null default 0,
  duplicate_count integer not null default 0,
  error_count integer not null default 0,
  summary jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- 9. Workspace Settings (Gemini API Key, Social Scraping APIs, Stale Threshold, Allowed Domain)
create table if not exists public.workspace_settings (
  id integer primary key default 1 check (id = 1),
  gemini_api_key text,
  gemini_model text not null default 'gemini-2.5-flash',
  apify_api_key text,
  meta_access_token text,
  meta_ig_business_id text,
  firecrawl_api_key text,
  stale_stage_days integer not null default 10,
  allowed_domain text not null default 'acesintelligence.xyz',
  updated_by uuid references public.team_members(id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.workspace_settings (id, gemini_model, stale_stage_days, allowed_domain)
values (1, 'gemini-2.5-flash', 10, 'acesintelligence.xyz')
on conflict (id) do nothing;

-- Updated-at trigger helper
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_companies_updated_at on public.companies;
create trigger trg_companies_updated_at before update on public.companies
  for each row execute function public.touch_updated_at();

drop trigger if exists trg_opportunities_updated_at on public.opportunities;
create trigger trg_opportunities_updated_at before update on public.opportunities
  for each row execute function public.touch_updated_at();

drop trigger if exists trg_templates_updated_at on public.outreach_templates;
create trigger trg_templates_updated_at before update on public.outreach_templates
  for each row execute function public.touch_updated_at();

-- Enable RLS across all tables (server API uses service role after verifying session)
alter table public.team_members enable row level security;
alter table public.companies enable row level security;
alter table public.contacts enable row level security;
alter table public.opportunities enable row level security;
alter table public.outreach_logs enable row level security;
alter table public.outreach_templates enable row level security;
alter table public.discovery_alerts enable row level security;
alter table public.discovery_matches enable row level security;
alter table public.csv_imports enable row level security;
alter table public.workspace_settings enable row level security;

-- Authenticated ACES team read/write policies for direct Supabase Auth users
create policy "ACES active members read team" on public.team_members
  for select using (
    exists (
      select 1 from public.team_members tm
      where lower(tm.email) = lower(auth.jwt() ->> 'email') and tm.active = true
    )
  );

create policy "ACES active members access companies" on public.companies
  for all using (
    exists (
      select 1 from public.team_members tm
      where lower(tm.email) = lower(auth.jwt() ->> 'email') and tm.active = true
    )
  );

create policy "ACES active members access contacts" on public.contacts
  for all using (
    exists (
      select 1 from public.team_members tm
      where lower(tm.email) = lower(auth.jwt() ->> 'email') and tm.active = true
    )
  );

create policy "ACES active members access opportunities" on public.opportunities
  for all using (
    exists (
      select 1 from public.team_members tm
      where lower(tm.email) = lower(auth.jwt() ->> 'email') and tm.active = true
    )
  );

create policy "ACES active members access outreach_logs" on public.outreach_logs
  for all using (
    exists (
      select 1 from public.team_members tm
      where lower(tm.email) = lower(auth.jwt() ->> 'email') and tm.active = true
    )
  );

create policy "ACES active members access templates" on public.outreach_templates
  for all using (
    exists (
      select 1 from public.team_members tm
      where lower(tm.email) = lower(auth.jwt() ->> 'email') and tm.active = true
    )
  );

create policy "ACES active members access discovery_alerts" on public.discovery_alerts
  for all using (
    exists (
      select 1 from public.team_members tm
      where lower(tm.email) = lower(auth.jwt() ->> 'email') and tm.active = true
    )
  );

create policy "ACES active members access discovery_matches" on public.discovery_matches
  for all using (
    exists (
      select 1 from public.team_members tm
      where lower(tm.email) = lower(auth.jwt() ->> 'email') and tm.active = true
    )
  );

create policy "ACES active members access csv_imports" on public.csv_imports
  for all using (
    exists (
      select 1 from public.team_members tm
      where lower(tm.email) = lower(auth.jwt() ->> 'email') and tm.active = true
    )
  );
