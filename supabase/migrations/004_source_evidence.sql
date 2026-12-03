-- Migration 004: Add scraped source post evidence fields to public.companies
-- Safe to run on existing Supabase databases (app also gracefully preserves these fields even before running).

alter table public.companies
  add column if not exists source_post_title text not null default '',
  add column if not exists source_post_excerpt text not null default '',
  add column if not exists source_posted_at text not null default '';
