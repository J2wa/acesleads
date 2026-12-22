-- Add optional Workzone users.id mapping to support cross-app exit revocation
-- when Leads team_members.id and Workzone users.id differ.
ALTER TABLE public.partnerships_staff_bindings
  ADD COLUMN IF NOT EXISTS workzone_actor_id uuid UNIQUE;
