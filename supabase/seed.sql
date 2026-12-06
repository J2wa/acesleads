-- ============================================================================
-- ACES Leads — Starter Seed (Outcome-First AI Outreach Templates & 2026 ICP Alerts)
-- Run AFTER supabase/schema.sql (and 009_ai_native_service_lines.sql on existing DBs).
-- ============================================================================

insert into public.team_members (email, full_name, role, title, active)
values
  ('admin@acesintelligence.xyz', 'ACES Admin', 'admin', 'Founder & Managing Lead', true)
on conflict (email) do nothing;

insert into public.outreach_templates (name, service_line, channel, subject_template, body_template)
values
  (
    'Voice & Conversational AI — Initial Pitch (MOS/CMOS & Code-Switching)',
    'model_evaluation',
    'email',
    '50-sample voice eval proof for {{company_name}} (<24h Manila SLA)',
    E'Hi {{company_name}} team,\n\nI saw {{buying_signal}} and wanted to check if your team works with external evaluation partners ahead of speech releases.\n\nAt ACES Intelligence, we run AI-pre-labeled voice QA with structured human disagreement adjudication across MOS/CMOS perceptual ratings, regional accents, Taglish/multilingual code-switching, acoustic noise, and turn-taking latency. Our Manila eval pods deliver overnight (<24h turnaround) so US/EU speech teams wake up to scored regressions.\n\nWe can start with a 50-Sample Proof Before Scale delivered in 3 business days—complete with timestamped failure notes and a disagreement report—before any Managed Pre-Release Eval Retainer.\n\nOpen to testing us on 50 tricky audio clips this week?\n\nBest,\n{{sender_name}}\nACES Intelligence · https://acesintelligence.xyz'
  ),
  (
    'Voice & Conversational AI — Follow-Up (Turn-Taking & Accent QA)',
    'model_evaluation',
    'email',
    'Re: 50-sample voice eval proof for {{company_name}}',
    E'Hi {{company_name}} team,\n\nQuick follow-up in case voice QA is on your sprint ahead of the next release. Most speech teams we work with don''t need more raw annotator hours—they want clean MOS/CMOS deltas, interruption/turn-taking timestamps, and code-switching edge cases adjudicated overnight.\n\nHappy to share a redacted 10-clip sample scorecard or run a 50-Sample Proof Before Scale in 3 business days so your researchers can grade our rubric alignment directly.\n\nWorth sending over the sample sheet?\n\nBest,\n{{sender_name}}\nACES Intelligence · https://acesintelligence.xyz'
  ),
  (
    'Clinical & Healthcare AI — Initial Pitch (PRC-Licensed MD/RN/PT Safety Audits)',
    'domain_expert_pods',
    'email',
    'PRC-licensed MD/RN/PT safety eval proof for {{company_name}}',
    E'Hi {{company_name}} team,\n\nNoticed {{buying_signal}}. Are you using an external clinical review pod for pre-release safety audits or SOAP note hallucination QA?\n\nAt ACES Intelligence, we staff Dedicated Specialist Pods of PRC-licensed physicians (MD), nurses (RN), and physical therapists (PT) who evaluate clinical notes, SOAP hallucinations, and medical VLM reasoning using AI-pre-labeled triage plus senior clinician disagreement adjudication—with <24h Manila overnight turnaround.\n\nWe start with a 50-Sample Proof Before Scale in 3 business days so your clinical safety leads can audit our inter-clinician agreement and error taxonomy before committing to a pod.\n\nWould a 50-case safety benchmark be useful ahead of your next release?\n\nBest,\n{{sender_name}}\nACES Intelligence · https://acesintelligence.xyz'
  ),
  (
    'Clinical & Healthcare AI — Follow-Up (Hallucination Rubric & Pod Credentials)',
    'domain_expert_pods',
    'email',
    'Re: PRC-licensed MD/RN/PT safety eval proof for {{company_name}}',
    E'Hi {{company_name}} team,\n\nFollowing up briefly—if your internal clinicians are bottlenecked reviewing model outputs instead of designing product safety thresholds, our Dedicated Specialist Pod handles the repeatable SOAP/VLM hallucination audits overnight (<24h Manila SLA) and escalates only adjudicated edge cases.\n\nHappy to send anonymized MD/RN/PT reviewer credentials and a sample clinical hallucination rubric, or scope a 3-day 50-Sample Proof Before Scale.\n\nShould I send the sample rubric over?\n\nBest,\n{{sender_name}}\nACES Intelligence · https://acesintelligence.xyz'
  ),
  (
    'Legal & Compliance AI — Initial Pitch (Bar-Admitted Citation & Redlining Evals)',
    'domain_expert_pods',
    'email',
    'Bar-admitted citation & redlining evals for {{company_name}}',
    E'Hi {{company_name}} team,\n\nSaw {{buying_signal}} and wanted to ask whether {{company_name}} uses external legal evaluation pods for citation grounding or contract redlining QA.\n\nACES Intelligence runs Dedicated Specialist Pods of Bar-admitted attorneys who deliver finished, disagreement-adjudicated legal evals: verifying statutory/case citation grounding, scoring contract redlines, and running regulatory policy red-teaming on a <24h Manila overnight SLA.\n\nWe kick off with a 50-Sample Proof Before Scale in 3 business days so your product and eval engineers can inspect our citation error taxonomy before scaling into a Managed Pre-Release Eval Retainer.\n\nOpen to running 50 real clauses or filings through a 3-day proof?\n\nBest,\n{{sender_name}}\nACES Intelligence · https://acesintelligence.xyz'
  ),
  (
    'Legal & Compliance AI — Follow-Up (Pre-Release Citation Retainer)',
    'model_evaluation',
    'email',
    'Re: Bar-admitted citation & redlining evals for {{company_name}}',
    E'Hi {{company_name}} team,\n\nBumping this briefly—we combine AI-pre-labeled first passes with Bar-admitted attorney disagreement adjudication so your engineers get a structured citation-hallucination and redlining regression report back in <24h overnight, rather than managing hourly reviewers.\n\nHappy to share a redacted legal eval scorecard or scope a 50-Sample Proof Before Scale delivered in 3 business days.\n\nWorth a quick look?\n\nBest,\n{{sender_name}}\nACES Intelligence · https://acesintelligence.xyz'
  ),
  (
    'Multimodal VLM, Document AI & Robotics/VLA — Initial Pitch (Gold Data & Capture)',
    'data_collection',
    'email',
    '50-sample multimodal/VLA proof for {{company_name}} (3-day SLA)',
    E'Hi {{company_name}} team,\n\nNoticed {{buying_signal}}. Are you working with an external partner for high-precision multimodal data capture or adjudicated gold datasets?\n\nAt ACES Intelligence, we deliver finished Multimodal & VLA outputs—30fps egocentric video & manipulation demos, verified GUI agent trajectories, and chart/OCR series-swap grounding Gold Dataset Packs—built via AI-pre-labeled passes plus structured human disagreement adjudication (>98% IAA).\n\nInstead of locking into a long contract, we start with a 50-Sample Proof Before Scale delivered in 3 business days so your ML team can test capture/grounding fidelity directly.\n\nWant to send 50 hard documents, trajectories, or clip specs for a 3-day proof?\n\nBest,\n{{sender_name}}\nACES Intelligence · https://acesintelligence.xyz'
  ),
  (
    'Multimodal VLM & Robotics/VLA — Follow-Up / Vendor Proposal',
    'annotation_data',
    'vendor_application',
    'ACES Intelligence Proposal — Gold Datasets & 30fps VLA Capture ({{company_name}})',
    E'ACES Intelligence (Manila · Global Delivery · https://acesintelligence.xyz) submits our outcome-based capability profile for {{company_name}} regarding {{buying_signal}}.\n\nCore Deliverables: (1) 30fps egocentric video & hand-object manipulation demos with calibrated capture QA, (2) verified GUI agent trajectories & chart/OCR series-swap grounding Gold Dataset Packs, and (3) AI-pre-labeled + structured disagreement adjudication (>98% IAA) with <24h Manila overnight eval turnaround.\n\nImmediate Next Step: 50-Sample Proof Before Scale delivered in 3 business days to benchmark quality before scaling.'
  );

insert into public.discovery_alerts (name, query_keywords, service_line, active)
values
  (
    'Voice & Conversational AI — MOS/CMOS & Code-Switching',
    'voice AI conversational agent Seed Series A B C hiring "AI Evaluation Engineer" OR "Speech Data Ops" MOS CMOS accents Taglish multilingual code-switching turn-taking latency acoustic noise',
    'model_evaluation',
    true
  ),
  (
    'Clinical & Healthcare AI — Safety Audit & SOAP QA',
    'clinical AI healthcare ambient scribe medical VLM Seed Series A B C hiring "Clinical Safety Lead" OR "RLHF" OR "AI Evaluation" SOAP note hallucination QA medical triage',
    'domain_expert_pods',
    true
  ),
  (
    'Legal & Compliance AI — Citation Grounding & Redlining',
    'legal AI contract redlining regulatory compliance Seed Series A B C hiring "AI Evaluation Engineer" OR "Legal RLHF" OR "Attorney Reviewer" citation grounding hallucination red-teaming',
    'domain_expert_pods',
    true
  ),
  (
    'Multimodal VLM, Document AI & Robotics/VLA Signals',
    'robotics VLA egocentric video manipulation GUI agent trajectories document AI VLM chart OCR Seed Series A B C hiring "Data Ops" OR "AI Evaluation Engineer" OR "RLHF" series-swap grounding',
    'data_collection',
    true
  );
