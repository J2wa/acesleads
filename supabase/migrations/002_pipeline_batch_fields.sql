-- Migration 002: Add ACES Master Pipeline CSV fields to public.companies
-- Safe to run on an existing Supabase database where schema.sql was already executed.

alter table public.companies
  add column if not exists priority text not null default '' check (priority in ('', 'P0', 'P1', 'P2')),
  add column if not exists recent_funding text not null default '',
  add column if not exists funding_date text not null default '',
  add column if not exists outreach_wave text not null default '';

create index if not exists idx_companies_priority on public.companies (priority);
create index if not exists idx_companies_wave on public.companies (outreach_wave);
