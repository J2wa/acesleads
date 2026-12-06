-- Optional SQL migration adding x_url (X / Twitter profile or post URL) to companies.
-- Note: ACES Leads automatically persists x_url even before this migration is run.

alter table public.companies
  add column if not exists x_url text not null default '';
