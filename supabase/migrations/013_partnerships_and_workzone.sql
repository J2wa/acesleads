-- Production persistence for Partnerships Mail bridge and Workzone handoff.
-- All tables are RLS-enabled and restricted exclusively to the server service role.

CREATE TABLE IF NOT EXISTS public.partnerships_staff_bindings (
  member_id uuid PRIMARY KEY REFERENCES public.team_members(id) ON DELETE CASCADE,
  auth_user_id text NOT NULL,
  mail_actor_id uuid NOT NULL UNIQUE,
  can_read boolean NOT NULL DEFAULT false,
  can_send boolean NOT NULL DEFAULT false,
  can_handoff_projects boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.partnerships_deal_state (
  opportunity_id uuid PRIMARY KEY REFERENCES public.opportunities(id) ON DELETE CASCADE,
  version bigint NOT NULL DEFAULT 1,
  active_mailbox_id uuid,
  active_thread_id uuid,
  active_link_id uuid,
  state jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_partnerships_deal_state_active_thread
  ON public.partnerships_deal_state (active_mailbox_id, active_thread_id)
  WHERE active_mailbox_id IS NOT NULL AND active_thread_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.partnerships_deal_scopes (
  opportunity_id uuid PRIMARY KEY REFERENCES public.opportunities(id) ON DELETE CASCADE,
  client_reference text NOT NULL,
  name text,
  deliverables text NOT NULL,
  acceptance_rules text NOT NULL,
  unit text NOT NULL,
  volume integer NOT NULL CHECK (volume > 0),
  deadline timestamptz NOT NULL,
  time_zone text NOT NULL,
  manager_id uuid NOT NULL,
  staffing_needs text NOT NULL,
  staffing jsonb,
  approved boolean NOT NULL DEFAULT false,
  approved_by uuid REFERENCES public.team_members(id),
  approved_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.partnerships_workforce_state (
  id text PRIMARY KEY,
  version bigint NOT NULL DEFAULT 1,
  state jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.partnerships_staff_bindings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.partnerships_deal_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.partnerships_deal_scopes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.partnerships_workforce_state ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.partnerships_staff_bindings FROM anon, authenticated;
REVOKE ALL ON TABLE public.partnerships_deal_state FROM anon, authenticated;
REVOKE ALL ON TABLE public.partnerships_deal_scopes FROM anon, authenticated;
REVOKE ALL ON TABLE public.partnerships_workforce_state FROM anon, authenticated;

INSERT INTO public.partnerships_workforce_state (id, version, state)
VALUES ('global', 1, '{"exited":[],"loggedOut":{},"workforce":{},"events":{},"replayNonces":{}}'::jsonb)
ON CONFLICT (id) DO NOTHING;
