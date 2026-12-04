-- ============================================================================
-- ACES Leads — Optional Starter Seed (Outreach Templates & Discovery Alerts)
-- Run AFTER supabase/schema.sql in Supabase SQL Editor if you want pre-built
-- ACES Intelligence pitch templates and discovery signal alerts.
-- ============================================================================

insert into public.team_members (email, full_name, role, title, active)
values
  ('admin@acesintelligence.xyz', 'ACES Admin', 'admin', 'Founder & Managing Lead', true)
on conflict (email) do nothing;

insert into public.outreach_templates (name, service_line, channel, subject_template, body_template)
values
  (
    'Multilingual Speech & Tagalog Data Vendor Pitch',
    'annotation_data',
    'email',
    'Tagalog & SEA speech annotation pilot for {{company_name}}',
    E'Hi {{company_name}} team,\n\nNoticed {{buying_signal}}. ACES Intelligence runs vetted Philippines-based speech, transcription, and multilingual QA teams with senior linguistic adjudication.\n\nWe can start with a focused 50-sample calibration pilot within 5 business days so your team can benchmark WER, diarization accuracy, and rubric consistency before scaling.\n\nOpen to a 15-minute scoping call this week?\n\nBest,\n{{sender_name}}\nACES Intelligence · acesintelligence.xyz'
  ),
  (
    'Domain Expert RLHF & VLM Evaluation Intro',
    'model_evaluation',
    'email',
    'Credentialed domain reviewers for {{company_name}} model evals',
    E'Hi {{company_name}} team,\n\nSaw {{buying_signal}} and wanted to share how ACES Intelligence supports frontier and vertical AI teams.\n\nWe match clinical, legal, finance, and engineering professionals with rubric co-design and multi-stage senior QA—built specifically for high-stakes RLHF and VLM reasoning benchmarks.\n\nHappy to share sample rubrics or run a 50-sample pilot. Worth a quick look?\n\nBest,\n{{sender_name}}\nACES Intelligence'
  ),
  (
    'LinkedIn Note — Digital Employee / AI Agents',
    'ai_agents',
    'linkedin',
    'AI ops agent for {{company_name}}',
    E'Hi {{company_name}} team — noticed {{buying_signal}}. At ACES Intelligence we build custom AI agents that handle inbox triage, research, and daily reporting with human-in-the-loop approval rules. Would love to share a quick workflow demo tailored to {{company_name}}.'
  ),
  (
    'Vendor Application — Egocentric Video & Robotics Data',
    'annotation_data',
    'vendor_application',
    'ACES Intelligence Vendor Proposal — Egocentric & Multimodal Data Collection',
    E'ACES Intelligence (Philippines · Global Delivery) submits our capability profile for {{company_name}} regarding {{buying_signal}}.\n\nCapabilities: Managed egocentric video collection, scene/action temporal labeling, hardware-calibrated capture protocols, and 3-tier QA review with >97% inter-annotator agreement. Ready for a 50-clip pilot immediately.'
  );

insert into public.discovery_alerts (name, query_keywords, service_line, active)
values
  ('Tagalog & SEA Speech Vendors', 'annotation vendor needed Tagalog speech transcription dataset RFP', 'annotation_data', true),
  ('Egocentric & Robotics Video Collection', 'egocentric data collection partner hand-object manipulation video labeling', 'annotation_data', true),
  ('Medical & Legal RLHF Evaluators', 'hiring domain expert RLHF clinical legal model evaluation vendor', 'model_evaluation', true),
  ('AI Automation & Agent Partners', 'automation partner AI agent workflow inbox triage digital employee', 'ai_agents', true);
