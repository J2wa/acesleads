-- Migration 003: Add Instagram/Facebook URLs on companies and Social Scraping APIs on workspace_settings
-- Safe to run on existing Supabase databases.

alter table public.companies
  add column if not exists instagram_url text not null default '',
  add column if not exists facebook_url text not null default '';

alter table public.workspace_settings
  add column if not exists apify_api_key text,
  add column if not exists meta_access_token text,
  add column if not exists meta_ig_business_id text,
  add column if not exists firecrawl_api_key text;
