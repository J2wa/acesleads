-- 014 is already assigned to Workzone actor binding.
begin;
create table public.inbound_inquiries (
  id uuid primary key default gen_random_uuid(),
  source_site text not null,
  submission_id text not null,
  source_page text not null,
  service_code text not null,
  service_focus text not null,
  consent_recorded_at timestamptz not null default now(),
  contact_email text not null,
  payload jsonb not null,
  opportunity_id uuid,
  company_id uuid,
  contact_id uuid,
  email_status text not null check (email_status in ('skipped','pending','sending','failed','sent')),
  crm_status text not null default 'pending' check (crm_status in ('pending','failed','synced')),
  email_provider_id text,
  last_error text,
  attempts integer not null default 0,
  next_retry_at timestamptz default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source_site, submission_id),
  check (crm_status <> 'synced' or (opportunity_id is not null and company_id is not null and contact_id is not null)),
  check (email_status <> 'sent' or email_provider_id is not null)
);
alter table public.inbound_inquiries enable row level security;
revoke all on public.inbound_inquiries from public, anon, authenticated;
grant select, insert, update on public.inbound_inquiries to service_role;
create index inbound_due on public.inbound_inquiries(next_retry_at) where next_retry_at is not null;
create index inbound_unresolved on public.inbound_inquiries(created_at) where next_retry_at is not null;

-- The unique insert waits for competing owners. CRM work runs under the same
-- row lock but in a savepoint, so a failure commits only the replayable input.
create function public.capture_inquiry(p jsonb) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare
  r inbound_inquiries;
  fresh boolean;
  owner uuid;
  co companies;
  person uuid;
  opp uuid;
  domain_key text;
  lines text[];
  notes_text text;
  label text;
  new_company boolean := false;
  new_contact boolean := false;
begin
  if p->'consent' is distinct from 'true'::jsonb then raise exception 'Consent required'; end if;
  insert into inbound_inquiries(source_site, submission_id, source_page, service_code,
    service_focus, contact_email, payload, email_status)
  values (p->>'sourceSite', p->>'submissionId', p->>'sourcePage', p->>'serviceCode',
    p->>'serviceFocus', p->>'email', p, case when p->'notifyEmail' = 'true'::jsonb then 'pending' else 'skipped' end)
  on conflict (source_site, submission_id) do nothing returning * into r;
  fresh := found;
  if not fresh then
    select * into strict r from inbound_inquiries
      where source_site=p->>'sourceSite' and submission_id=p->>'submissionId' for update;
    p := r.payload;
  end if;

  if r.crm_status <> 'synced' then
    begin
      domain_key := nullif(p->>'domain','');
      lines := array(select jsonb_array_elements_text(p->'serviceLines'));
      notes_text := p->>'notes';
      label := 'Inbound · ' || r.source_site;
      select id into owner from team_members where active order by
        (lower(email)='admin@acesintelligence.xyz') desc, (role='admin') desc,
        (role='manager') desc, created_at, id limit 1;

      -- Serialize simultaneous distinct submissions for the same prospect.
      perform pg_advisory_xact_lock(hashtextextended(r.contact_email, 0));
      if domain_key is not null then
        perform pg_advisory_xact_lock(hashtextextended(domain_key, 1));
        select * into co from companies where lower(domain)=domain_key limit 1 for update;
      end if;
      if co.id is null then
        select c.* into co from companies c join contacts t on t.company_id=c.id
          where lower(t.email)=r.contact_email order by t.created_at limit 1 for update of c;
      end if;
      if co.id is null then
        insert into companies(name,website,domain,industry,region,source,source_url,
          source_post_title,source_post_excerpt,source_posted_at,buying_signal,proposed_pitch,
          service_fit,fit_tier,priority,outreach_wave,instagram_url,facebook_url,owner_id,notes,created_by)
        values (p->>'companyName',p->>'website',domain_key,p->>'industry',p->>'region',label,p->>'sourceUrl',
          coalesce(nullif(r.service_focus,''),label),left(p->>'message',320),current_date::text,
          p->>'buyingSignal',p->>'pitch',lines,'high','P0','Inbound',p->>'instagramUrl',
          p->>'facebookUrl',owner,notes_text,owner) returning * into co;
        new_company := true;
      else
        update companies set service_fit=array(select distinct unnest(service_fit || lines)),
          fit_tier='high', priority='P0', buying_signal=p->>'buyingSignal',
          notes=concat_ws(E'\n\n',nullif(notes,''),notes_text), owner_id=coalesce(owner_id,owner),
          updated_at=now() where id=co.id returning * into co;
      end if;

      select id into person from contacts where lower(email)=r.contact_email and company_id=co.id limit 1;
      if person is null then
        insert into contacts(company_id,full_name,role,email,preferred_channel,is_primary,notes)
        values(co.id,p->>'name','Inbound Inquiry',r.contact_email,'email',true,
          'Submitted via '||r.source_site||r.source_page) returning id into person;
        new_contact := true;
      end if;
      insert into opportunities(company_id,title,owner_id,service_line,next_action,next_action_date,source,notes,created_by)
      values(co.id,left(co.name||' — '||coalesce(nullif(r.service_focus,''),label),180),co.owner_id,lines[1],
        'Respond to inbound inquiry from '||(p->>'name')||' ('||r.source_site||')',current_date,label,notes_text,owner)
      returning id into opp;
      update inbound_inquiries set crm_status='synced', company_id=co.id, contact_id=person,
        opportunity_id=opp, attempts=attempts+1, updated_at=now(), last_error=null,
        next_retry_at=case when email_status='pending' then now() end
        where id=r.id returning * into r;
    exception when others then
      update inbound_inquiries set crm_status='failed', attempts=attempts+1,
        last_error='CRM write failed ('||sqlstate||')', updated_at=now(),
        next_retry_at=now()+interval '1 minute' * least(60, power(2,least(attempts,6)))
        where id=r.id returning * into r;
    end;
  end if;
  return jsonb_build_object('ok',r.crm_status='synced','duplicate',not fresh,
    'id',r.id,'submissionId',r.submission_id,'companyId',r.company_id,'contactId',r.contact_id,
    'opportunityId',r.opportunity_id,'serviceLine',p->'serviceLines'->>0,
    'companyCreated',new_company,'contactCreated',new_contact,
    'emailQueued',r.email_status in ('pending','failed','sending'));
end $$;

-- A crashed worker loses its lease. attempts fences off stale completions.
create function public.claim_inquiry_email(inquiry_id uuid, force_retry boolean default false)
returns setof public.inbound_inquiries language sql set search_path = public, pg_temp as $$
  update inbound_inquiries set email_status='sending', attempts=attempts+1,
    next_retry_at=now()+interval '2 minutes', updated_at=now()
  where id=inquiry_id and crm_status='synced' and email_status in ('pending','failed','sending')
    and (next_retry_at<=now() or (force_retry and email_status<>'sending'))
  returning *;
$$;
revoke all on function public.capture_inquiry(jsonb), public.claim_inquiry_email(uuid,boolean)
  from public, anon, authenticated;
grant execute on function public.capture_inquiry(jsonb), public.claim_inquiry_email(uuid,boolean) to service_role;
commit;
