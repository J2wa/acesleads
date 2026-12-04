-- Optional SQL migration for dedicated Shared Inbound Email storage (Cloudflare Email Routing -> /api/mail/inbound).
-- Note: ACES Leads automatically persists inbound emails and webhook config even before this migration is applied.

create table if not exists public.inbound_emails (
  id uuid primary key default gen_random_uuid(),
  from_email text not null,
  from_name text not null default '',
  to_email text not null,
  cc jsonb not null default '[]'::jsonb,
  reply_to text not null default '',
  subject text not null default '(No Subject)',
  text_body text not null default '',
  html_body text not null default '',
  snippet text not null default '',
  message_id text not null default '',
  in_reply_to text not null default '',
  references_header text not null default '',
  attachments jsonb not null default '[]'::jsonb,
  status text not null default 'unread'
    check (status in ('unread', 'read', 'archived')),
  starred boolean not null default false,
  company_id uuid references public.companies(id) on delete set null,
  contact_id uuid references public.contacts(id) on delete set null,
  outreach_log_id uuid references public.outreach_logs(id) on delete set null,
  assigned_to uuid references public.team_members(id) on delete set null,
  source text not null default 'cloudflare_worker'
    check (source in ('cloudflare_worker', 'test_simulator', 'manual')),
  received_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists idx_inbound_emails_received_at on public.inbound_emails (received_at desc);
create index if not exists idx_inbound_emails_status on public.inbound_emails (status);
create index if not exists idx_inbound_emails_to_email on public.inbound_emails (lower(to_email));
create index if not exists idx_inbound_emails_from_email on public.inbound_emails (lower(from_email));
create index if not exists idx_inbound_emails_company_id on public.inbound_emails (company_id);
create unique index if not exists idx_inbound_emails_message_id
  on public.inbound_emails (message_id)
  where message_id <> '';

alter table public.inbound_emails enable row level security;

alter table public.workspace_settings
  add column if not exists inbound_mail_secret text not null default '';
