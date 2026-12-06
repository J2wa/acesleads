-- ============================================================================
-- Migration 009: Align service_line CHECK constraints with ACES 4 Flagship AI Pillars
-- Preserves full backward compatibility with legacy values ('business_systems', 'ai_agents').
-- ============================================================================

alter table public.outreach_templates
  drop constraint if exists outreach_templates_service_line_check;
alter table public.outreach_templates
  add constraint outreach_templates_service_line_check
  check (
    service_line in (
      'data_collection',
      'annotation_data',
      'model_evaluation',
      'domain_expert_pods',
      'business_systems',
      'ai_agents',
      'general'
    )
  );

alter table public.opportunities
  drop constraint if exists opportunities_service_line_check;
alter table public.opportunities
  add constraint opportunities_service_line_check
  check (
    service_line in (
      'data_collection',
      'annotation_data',
      'model_evaluation',
      'domain_expert_pods',
      'business_systems',
      'ai_agents'
    )
  );

alter table public.discovery_alerts
  drop constraint if exists discovery_alerts_service_line_check;
alter table public.discovery_alerts
  add constraint discovery_alerts_service_line_check
  check (
    service_line in (
      'data_collection',
      'annotation_data',
      'model_evaluation',
      'domain_expert_pods',
      'business_systems',
      'ai_agents'
    )
  );

alter table public.discovery_matches
  drop constraint if exists discovery_matches_service_line_check;
alter table public.discovery_matches
  add constraint discovery_matches_service_line_check
  check (
    service_line in (
      'data_collection',
      'annotation_data',
      'model_evaluation',
      'domain_expert_pods',
      'business_systems',
      'ai_agents'
    )
  );
