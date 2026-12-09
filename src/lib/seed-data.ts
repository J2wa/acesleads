import { addDaysIsoDate, todayIsoDate } from './constants';
import type {
  AcesCompanyProfile,
  Company,
  CompanyIntelProfile,
  Contact,
  CsvImportRecord,
  DiscoveryAlert,
  DiscoveryMatch,
  EmployeeRecord,
  InboundEmail,
  Opportunity,
  OutreachLog,
  OutreachTemplate,
  PartnerRecord,
  TeamMember,
  WorkspaceSettings,
} from './types';

export interface LocalDbSchema {
  team_members: TeamMember[];
  companies: Company[];
  contacts: Contact[];
  opportunities: Opportunity[];
  outreach_logs: OutreachLog[];
  outreach_templates: OutreachTemplate[];
  partners?: PartnerRecord[];
  inbound_emails?: InboundEmail[];
  company_intel?: Record<string, CompanyIntelProfile>;
  employees?: EmployeeRecord[];
  aces_company_profile?: AcesCompanyProfile;
  discovery_alerts: DiscoveryAlert[];
  discovery_matches: DiscoveryMatch[];
  csv_imports: CsvImportRecord[];
  workspace_settings: WorkspaceSettings;
}

export function createDefaultAcesCompanyProfile(): AcesCompanyProfile {
  const now = new Date().toISOString();
  return {
    id: 1,
    company_name: 'ACES Intelligence',
    legal_entity_name: '',
    tagline: 'Outcome-Driven AI Data Collection, Gold Datasets & Managed Model Evaluation (<24h Manila Overnight SLA)',
    website: 'https://acesintelligence.xyz',
    contact_email: 'founders@acesintelligence.xyz',
    hq_location: 'Manila, Philippines (Global Delivery · US/EU Overnight Turnaround)',
    founded_year: '',
    founder_leadership: 'Joshua Dela Cruz (Founder)',
    company_overview:
      'ACES Intelligence is an AI-native data engineering, model evaluation, and domain-expert adjudication partner headquartered in Manila, Philippines. Instead of selling raw hourly annotators or generic crowdsourcing, ACES delivers finished, high-agreement AI outcomes built through a hybrid workflow: AI-pre-labeled first passes combined with structured human disagreement adjudication (>98% IAA) and <24h Manila overnight turnaround for US and European AI teams.',
    core_pillars: `1. Data Collection (Multimodal & VLA): 30fps egocentric video & manipulation demos, verified GUI/computer-use agent trajectories, Taglish/SEA & multilingual speech capture, and acoustic noise recordings.
2. Annotation & Gold Datasets: AI-pre-labeled + structured disagreement adjudication (>98% IAA) for chart/OCR series-swap grounding, ASR transcription/diarization, temporal video action tags, and SFT Gold Dataset Packs.
3. Managed Model Evaluation: MOS/CMOS perceptual voice evals, regional accents/code-switching & turn-taking latency QA, hallucination & citation grounding audits, VLM reasoning benchmarks, and pre-release regression suites.
4. Domain Expert Pods: Dedicated PRC-licensed MD/RN/PT clinicians (SOAP note & clinical safety audits, medical VLM reasoning), Bar-admitted attorneys (citation grounding, contract redlining evals, regulatory red-teaming), and senior STEM specialists.`,
    flagship_offers_sla: `• 50-Sample Proof Before Scale: Delivered in 3 business days so client ML/safety teams can grade rubric alignment and IAA directly before any multi-month commitment.
• Managed Pre-Release Eval Retainer (<24h Manila Overnight SLA): US/EU engineering teams ship model builds before EOD and wake up to adjudicated scorecards, timestamped failure taxonomies, and regression deltas.
• Gold Dataset Packs & Dedicated Specialist Pods: Turnkey SFT/eval packs or embedded PRC-licensed clinician / Bar-admitted attorney pods.`,
    pricing_and_commercials: '',
    security_and_compliance: '',
    case_studies_and_proof: '',
    legal_and_billing_details: '',
    knowledge_entries: [
      {
        id: 'aces-kb-workflow',
        title: 'Hybrid AI-Pre-Labeling + Disagreement Adjudication Workflow',
        category: 'capabilities',
        content:
          'Every ACES Intelligence deliverable runs through a two-stage pipeline: (1) calibrated model-assisted first-pass pre-labeling/triage, followed by (2) independent multi-reviewer evaluation with structured disagreement adjudication led by senior domain leads. Outputs are delivered as clean JSONL, rubric scorecards, and error taxonomy summaries achieving >98% inter-annotator agreement (IAA).',
        tags: ['workflow', 'iaa', 'adjudication', 'jsonl'],
        source: 'manual',
        updated_by: 'ACES Team',
        created_at: now,
        updated_at: now,
      },
      {
        id: 'aces-kb-overnight-sla',
        title: 'Manila Overnight SLA & 50-Sample Proof Operating Model',
        category: 'company_profile',
        content:
          'Because ACES Intelligence operates specialized pods out of Manila (UTC+8), our turnaround window aligns naturally with US Pacific/Eastern and EU EOD engineering cycles. Teams submit 50-sample benchmarks or pre-release model batches by evening US time and receive adjudicated evaluation reports within 24 hours. New clients start with a 3-business-day 50-Sample Proof Before Scale.',
        tags: ['sla', 'manila', '50-sample-proof', 'overnight'],
        source: 'manual',
        updated_by: 'ACES Team',
        created_at: now,
        updated_at: now,
      },
    ],
    saved_documents: [],
    updated_by: 'tm-admin-1',
    updated_by_name: 'ACES Team',
    updated_at: now,
  };
}

export function createSeedData(): LocalDbSchema {
  const now = new Date();
  const daysAgoIso = (n: number) => {
    const d = new Date(now.getTime() - n * 86400000);
    return d.toISOString();
  };
  const today = todayIsoDate();

  const team_members: TeamMember[] = [
    {
      id: 'tm-admin-1',
      email: 'admin@acesintelligence.xyz',
      full_name: 'J2wa (ACES Admin)',
      role: 'admin',
      title: 'Founder & Managing Lead',
      active: true,
      last_login_at: daysAgoIso(0),
      created_at: daysAgoIso(45),
    },
    {
      id: 'tm-manager-1',
      email: 'maya@acesintelligence.xyz',
      full_name: 'Maya Santos',
      role: 'manager',
      title: 'Partnerships & Pipeline Lead',
      active: true,
      last_login_at: daysAgoIso(0),
      created_at: daysAgoIso(40),
    },
    {
      id: 'tm-member-1',
      email: 'carlo@acesintelligence.xyz',
      full_name: 'Carlo Mendoza',
      role: 'member',
      title: 'AI Data & Eval Specialist',
      active: true,
      last_login_at: daysAgoIso(1),
      created_at: daysAgoIso(32),
    },
    {
      id: 'tm-member-2',
      email: 'elena@acesintelligence.xyz',
      full_name: 'Elena Reyes',
      role: 'member',
      title: 'Outbound & Solutions Associate',
      active: true,
      last_login_at: daysAgoIso(1),
      created_at: daysAgoIso(25),
    },
  ];

  const templates: OutreachTemplate[] = [
    {
      id: 'tpl-voice-initial',
      name: 'Voice & Conversational AI — Initial Pitch (MOS/CMOS & Code-Switching)',
      service_line: 'model_evaluation',
      channel: 'email',
      subject_template: '50-sample voice eval proof for {{company_name}} (<24h Manila SLA)',
      body_template: `Hi {{company_name}} team,\n\nI saw {{buying_signal}} and wanted to check if your team works with external evaluation partners ahead of speech releases.\n\nAt ACES Intelligence, we run AI-pre-labeled voice QA with structured human disagreement adjudication across MOS/CMOS perceptual ratings, regional accents, Taglish/multilingual code-switching, acoustic noise, and turn-taking latency. Our Manila eval pods deliver overnight (<24h turnaround) so US/EU speech teams wake up to scored regressions.\n\nWe can start with a 50-Sample Proof Before Scale delivered in 3 business days—complete with timestamped failure notes and a disagreement report—before any Managed Pre-Release Eval Retainer.\n\nOpen to testing us on 50 tricky audio clips this week?\n\nBest,\n{{sender_name}}\nACES Intelligence · https://acesintelligence.xyz`,
      created_by: 'tm-manager-1',
      updated_at: daysAgoIso(4),
      created_at: daysAgoIso(28),
    },
    {
      id: 'tpl-voice-followup',
      name: 'Voice & Conversational AI — Follow-Up (Turn-Taking & Accent QA)',
      service_line: 'model_evaluation',
      channel: 'email',
      subject_template: 'Re: 50-sample voice eval proof for {{company_name}}',
      body_template: `Hi {{company_name}} team,\n\nQuick follow-up in case voice QA is on your sprint ahead of the next release. Most speech teams we work with don't need more raw annotator hours—they want clean MOS/CMOS deltas, interruption/turn-taking timestamps, and code-switching edge cases adjudicated overnight.\n\nHappy to share a redacted 10-clip sample scorecard or run a 50-Sample Proof Before Scale in 3 business days so your researchers can grade our rubric alignment directly.\n\nWorth sending over the sample sheet?\n\nBest,\n{{sender_name}}\nACES Intelligence · https://acesintelligence.xyz`,
      created_by: 'tm-manager-1',
      updated_at: daysAgoIso(3),
      created_at: daysAgoIso(25),
    },
    {
      id: 'tpl-clinical-initial',
      name: 'Clinical & Healthcare AI — Initial Pitch (PRC-Licensed MD/RN/PT Safety Audits)',
      service_line: 'domain_expert_pods',
      channel: 'email',
      subject_template: 'PRC-licensed MD/RN/PT safety eval proof for {{company_name}}',
      body_template: `Hi {{company_name}} team,\n\nNoticed {{buying_signal}}. Are you using an external clinical review pod for pre-release safety audits or SOAP note hallucination QA?\n\nAt ACES Intelligence, we staff Dedicated Specialist Pods of PRC-licensed physicians (MD), nurses (RN), and physical therapists (PT) who evaluate clinical notes, SOAP hallucinations, and medical VLM reasoning using AI-pre-labeled triage plus senior clinician disagreement adjudication—with <24h Manila overnight turnaround.\n\nWe start with a 50-Sample Proof Before Scale in 3 business days so your clinical safety leads can audit our inter-clinician agreement and error taxonomy before committing to a pod.\n\nWould a 50-case safety benchmark be useful ahead of your next release?\n\nBest,\n{{sender_name}}\nACES Intelligence · https://acesintelligence.xyz`,
      created_by: 'tm-admin-1',
      updated_at: daysAgoIso(3),
      created_at: daysAgoIso(24),
    },
    {
      id: 'tpl-clinical-followup',
      name: 'Clinical & Healthcare AI — Follow-Up (Hallucination Rubric & Pod Credentials)',
      service_line: 'domain_expert_pods',
      channel: 'email',
      subject_template: 'Re: PRC-licensed MD/RN/PT safety eval proof for {{company_name}}',
      body_template: `Hi {{company_name}} team,\n\nFollowing up briefly—if your internal clinicians are bottlenecked reviewing model outputs instead of designing product safety thresholds, our Dedicated Specialist Pod handles the repeatable SOAP/VLM hallucination audits overnight (<24h Manila SLA) and escalates only adjudicated edge cases.\n\nHappy to send anonymized MD/RN/PT reviewer credentials and a sample clinical hallucination rubric, or scope a 3-day 50-Sample Proof Before Scale.\n\nShould I send the sample rubric over?\n\nBest,\n{{sender_name}}\nACES Intelligence · https://acesintelligence.xyz`,
      created_by: 'tm-admin-1',
      updated_at: daysAgoIso(2),
      created_at: daysAgoIso(21),
    },
    {
      id: 'tpl-legal-initial',
      name: 'Legal & Compliance AI — Initial Pitch (Bar-Admitted Citation & Redlining Evals)',
      service_line: 'domain_expert_pods',
      channel: 'email',
      subject_template: 'Bar-admitted citation & redlining evals for {{company_name}}',
      body_template: `Hi {{company_name}} team,\n\nSaw {{buying_signal}} and wanted to ask whether {{company_name}} uses external legal evaluation pods for citation grounding or contract redlining QA.\n\nACES Intelligence runs Dedicated Specialist Pods of Bar-admitted attorneys who deliver finished, disagreement-adjudicated legal evals: verifying statutory/case citation grounding, scoring contract redlines, and running regulatory policy red-teaming on a <24h Manila overnight SLA.\n\nWe kick off with a 50-Sample Proof Before Scale in 3 business days so your product and eval engineers can inspect our citation error taxonomy before scaling into a Managed Pre-Release Eval Retainer.\n\nOpen to running 50 real clauses or filings through a 3-day proof?\n\nBest,\n{{sender_name}}\nACES Intelligence · https://acesintelligence.xyz`,
      created_by: 'tm-member-2',
      updated_at: daysAgoIso(2),
      created_at: daysAgoIso(18),
    },
    {
      id: 'tpl-legal-followup',
      name: 'Legal & Compliance AI — Follow-Up (Pre-Release Citation Retainer)',
      service_line: 'model_evaluation',
      channel: 'email',
      subject_template: 'Re: Bar-admitted citation & redlining evals for {{company_name}}',
      body_template: `Hi {{company_name}} team,\n\nBumping this briefly—we combine AI-pre-labeled first passes with Bar-admitted attorney disagreement adjudication so your engineers get a structured citation-hallucination and redlining regression report back in <24h overnight, rather than managing hourly reviewers.\n\nHappy to share a redacted legal eval scorecard or scope a 50-Sample Proof Before Scale delivered in 3 business days.\n\nWorth a quick look?\n\nBest,\n{{sender_name}}\nACES Intelligence · https://acesintelligence.xyz`,
      created_by: 'tm-member-2',
      updated_at: daysAgoIso(1),
      created_at: daysAgoIso(16),
    },
    {
      id: 'tpl-multimodal-vla-initial',
      name: 'Multimodal VLM, Document AI & Robotics/VLA — Initial Pitch (Gold Data & Capture)',
      service_line: 'data_collection',
      channel: 'email',
      subject_template: '50-sample multimodal/VLA proof for {{company_name}} (3-day SLA)',
      body_template: `Hi {{company_name}} team,\n\nNoticed {{buying_signal}}. Are you working with an external partner for high-precision multimodal data capture or adjudicated gold datasets?\n\nAt ACES Intelligence, we deliver finished Multimodal & VLA outputs—30fps egocentric video & manipulation demos, verified GUI agent trajectories, and chart/OCR series-swap grounding Gold Dataset Packs—built via AI-pre-labeled passes plus structured human disagreement adjudication (>98% IAA).\n\nInstead of locking into a long contract, we start with a 50-Sample Proof Before Scale delivered in 3 business days so your ML team can test capture/grounding fidelity directly.\n\nWant to send 50 hard documents, trajectories, or clip specs for a 3-day proof?\n\nBest,\n{{sender_name}}\nACES Intelligence · https://acesintelligence.xyz`,
      created_by: 'tm-manager-1',
      updated_at: daysAgoIso(2),
      created_at: daysAgoIso(14),
    },
    {
      id: 'tpl-multimodal-vla-vendor',
      name: 'Multimodal VLM & Robotics/VLA — Follow-Up / Vendor Proposal',
      service_line: 'annotation_data',
      channel: 'vendor_application',
      subject_template: 'ACES Intelligence Proposal — Gold Datasets & 30fps VLA Capture ({{company_name}})',
      body_template: `ACES Intelligence (Manila · Global Delivery · https://acesintelligence.xyz) submits our outcome-based capability profile for {{company_name}} regarding {{buying_signal}}.\n\nCore Deliverables: (1) 30fps egocentric video & hand-object manipulation demos with calibrated capture QA, (2) verified GUI agent trajectories & chart/OCR series-swap grounding Gold Dataset Packs, and (3) AI-pre-labeled + structured disagreement adjudication (>98% IAA) with <24h Manila overnight eval turnaround.\n\nImmediate Next Step: 50-Sample Proof Before Scale delivered in 3 business days to benchmark quality before scaling.`,
      created_by: 'tm-manager-1',
      updated_at: daysAgoIso(1),
      created_at: daysAgoIso(12),
    },
  ];

  const companies: Company[] = [
    {
      id: 'co-voxsea',
      name: 'VoxSEA Labs',
      website: 'https://voxsea.ai',
      domain: 'voxsea.ai',
      industry: 'Speech & Voice AI',
      region: 'Singapore / APAC',
      company_size: '51–200',
      source: 'Vendor Call / RFP',
      source_url: 'https://voxsea.ai/vendors/tagalog-speech-2026',
      source_post_title: 'Open RFP: Tagalog & Taglish Conversational Speech Vendor',
      source_post_excerpt:
        'VoxSEA Labs is accepting vendor proposals for 600 hours of natural Tagalog/Taglish telephone speech transcription, speaker diarization, and bilingual QA.',
      source_posted_at: addDaysIsoDate(-14),
      date_found: addDaysIsoDate(-12),
      buying_signal:
        'Open vendor call for 600 hours of conversational Tagalog & Taglish speech transcription and acoustic QA.',
      proposed_pitch:
        'Offer a 50-clip Tagalog/Taglish pilot with bilingual QA leads in Manila and dual-pass adjudication.',
      service_fit: ['annotation_data', 'model_evaluation'],
      fit_tier: 'high',
      owner_id: 'tm-manager-1',
      notes: 'Strong budget confirmed on RFP page. Prefers vendors with native Filipino QA leads.',
      created_by: 'tm-manager-1',
      created_at: daysAgoIso(12),
      updated_at: daysAgoIso(1),
    },
    {
      id: 'co-medsight',
      name: 'MedSight Diagnostics AI',
      website: 'https://medsight.health',
      domain: 'medsight.health',
      industry: 'Healthcare & Clinical AI',
      region: 'San Francisco, US',
      company_size: '11–50',
      source: 'Hiring Post',
      source_url: 'https://medsight.health/careers/clinical-evaluator',
      source_post_title: 'Hiring: Clinical VLM Evaluator & Physical Therapy Reviewer (Contract)',
      source_post_excerpt:
        'We are hiring 4 licensed physical therapists and clinical specialists to grade multimodal triage model outputs against structured clinical safety rubrics.',
      source_posted_at: addDaysIsoDate(-10),
      date_found: addDaysIsoDate(-9),
      buying_signal:
        'Hiring 4 contract physical therapists & clinical reviewers to evaluate multimodal triage VLM outputs.',
      proposed_pitch:
        'Provide managed clinical specialists & physical therapists from ACES Healthcare vertical with calibrated safety rubrics.',
      service_fit: ['model_evaluation', 'annotation_data'],
      fit_tier: 'high',
      owner_id: 'tm-member-1',
      notes: 'Series A closed last quarter. High urgency ahead of FDA validation.',
      created_by: 'tm-member-1',
      created_at: daysAgoIso(9),
      updated_at: daysAgoIso(2),
    },
    {
      id: 'co-kinetix',
      name: 'Kinetix Robotics',
      website: 'https://kinetixrobotics.io',
      domain: 'kinetixrobotics.io',
      industry: 'Embodied AI & Robotics',
      region: 'Boston, US',
      company_size: '51–200',
      source: 'Discovery Alert',
      source_url: 'https://kinetixrobotics.io/blog/egocentric-manipulation-data',
      source_post_title: 'Blog: Scaling Egocentric Hand-Object Manipulation Datasets',
      source_post_excerpt:
        'To train our next-gen manipulation policy, Kinetix is partnering with managed capture teams for multi-angle egocentric kitchen & warehouse video labeling.',
      source_posted_at: addDaysIsoDate(-18),
      date_found: addDaysIsoDate(-16),
      buying_signal:
        'Seeking external partners for egocentric kitchen/warehouse hand-object manipulation video capture & frame-level action tags.',
      proposed_pitch:
        'Managed capture ops + frame-accurate temporal action annotation pilot (100 clips) with strict lighting/angle QA.',
      service_fit: ['annotation_data'],
      fit_tier: 'high',
      owner_id: 'tm-member-1',
      notes: 'Sitting in Contacted stage for >12 days — needs executive nudge or LinkedIn touchpoint.',
      created_by: 'tm-admin-1',
      created_at: daysAgoIso(16),
      updated_at: daysAgoIso(13),
    },
    {
      id: 'co-lexbridge',
      name: 'LexBridge Legal Ops',
      website: 'https://lexbridge.co',
      domain: 'lexbridge.co',
      industry: 'LegalTech & Contract AI',
      region: 'London, UK',
      company_size: '51–200',
      source: 'Referral',
      source_url: '',
      date_found: addDaysIsoDate(-5),
      buying_signal:
        'VP Product asked for external legal researchers to score grounded citations and build an internal contract triage agent.',
      proposed_pitch:
        'Dual track: (1) Legal citation RLHF evaluation rubric, (2) Custom AI intake triage agent for partner ops.',
      service_fit: ['model_evaluation', 'ai_agents'],
      fit_tier: 'high',
      owner_id: 'tm-member-2',
      notes: 'Warm intro via advisory network. Two distinct budgets (R&D eval + Ops automation).',
      created_by: 'tm-manager-1',
      created_at: daysAgoIso(5),
      updated_at: daysAgoIso(0),
    },
    {
      id: 'co-meridian',
      name: 'Meridian Logistics Group',
      website: 'https://meridianfreight.com',
      domain: 'meridianfreight.com',
      industry: 'Supply Chain & Logistics',
      region: 'Manila / Singapore',
      company_size: '201–500',
      source: 'Outbound Research',
      source_url: 'https://meridianfreight.com/operations',
      date_found: addDaysIsoDate(-18),
      buying_signal:
        'Expanding cross-border freight desk; ops director posted on LinkedIn about manual shipment inbox bottlenecks.',
      proposed_pitch:
        'Deploy ACES AI Agent for freight quote inbox triage + connected shipment status dashboard (Business Systems).',
      service_fit: ['ai_agents', 'business_systems'],
      fit_tier: 'medium',
      owner_id: 'tm-member-2',
      notes: 'Paused until budget review finishes next week.',
      created_by: 'tm-member-2',
      created_at: daysAgoIso(18),
      updated_at: daysAgoIso(3),
    },
    {
      id: 'co-soniq',
      name: 'Soniq Audio AI',
      website: 'https://soniqaudio.ai',
      domain: 'soniqaudio.ai',
      industry: 'Generative Music & Audio',
      region: 'Berlin, Germany',
      company_size: '11–50',
      source: 'CSV Import',
      source_url: 'https://soniqaudio.ai',
      date_found: addDaysIsoDate(-2),
      buying_signal:
        'Launching next-gen stem separation model; needs musicians and audio engineers for preference ranking & beat annotation.',
      proposed_pitch:
        'ACES music & audio evaluation specialists (stem quality, tempo/mood labels, pairwise audio RLHF).',
      service_fit: ['annotation_data', 'model_evaluation'],
      fit_tier: 'high',
      owner_id: 'tm-admin-1',
      notes: 'Freshly imported from Q1 Generative Audio Labs CSV. Needs initial qualification & contact.',
      created_by: 'tm-admin-1',
      created_at: daysAgoIso(2),
      updated_at: daysAgoIso(2),
    },
  ];

  const contacts: Contact[] = [
    {
      id: 'ct-1',
      company_id: 'co-voxsea',
      full_name: 'Darren Lim',
      role: 'Head of Speech Data Operations',
      email: 'darren.lim@voxsea.ai',
      linkedin_url: 'https://linkedin.com/in/darrenlim-speech',
      whatsapp: '+65 9124 8810',
      phone: '',
      preferred_channel: 'email',
      is_primary: true,
      notes: 'Very responsive on email and WhatsApp once pilot scope is clear.',
      created_at: daysAgoIso(12),
    },
    {
      id: 'ct-2',
      company_id: 'co-voxsea',
      full_name: 'Priya Nair',
      role: 'Lead ASR Researcher',
      email: 'priya@voxsea.ai',
      linkedin_url: 'https://linkedin.com/in/priyanair-asr',
      whatsapp: '',
      phone: '',
      preferred_channel: 'email',
      is_primary: false,
      notes: 'Owns WER benchmarks and annotation rubric sign-off.',
      created_at: daysAgoIso(10),
    },
    {
      id: 'ct-3',
      company_id: 'co-medsight',
      full_name: 'Dr. Hannah Cho',
      role: 'VP of Clinical AI',
      email: 'hannah.cho@medsight.health',
      linkedin_url: 'https://linkedin.com/in/drhannahcho',
      whatsapp: '',
      phone: '+1 415-555-0192',
      preferred_channel: 'email',
      is_primary: true,
      notes: 'Interested in credentialed physical therapists & clinical reviewers.',
      created_at: daysAgoIso(9),
    },
    {
      id: 'ct-4',
      company_id: 'co-kinetix',
      full_name: 'Marcus Vance',
      role: 'Director of Embodied Data',
      email: 'mvance@kinetixrobotics.io',
      linkedin_url: 'https://linkedin.com/in/marcusvance-robotics',
      whatsapp: '',
      phone: '',
      preferred_channel: 'linkedin',
      is_primary: true,
      notes: 'Submitted vendor form; follow up on LinkedIn.',
      created_at: daysAgoIso(16),
    },
    {
      id: 'ct-5',
      company_id: 'co-lexbridge',
      full_name: 'Claire Bennett',
      role: 'VP of Product',
      email: 'c.bennett@lexbridge.co',
      linkedin_url: 'https://linkedin.com/in/clairebennett-legaltech',
      whatsapp: '',
      phone: '',
      preferred_channel: 'email',
      is_primary: true,
      notes: 'Decision-maker for both legal evals and internal agent pilot.',
      created_at: daysAgoIso(5),
    },
    {
      id: 'ct-6',
      company_id: 'co-meridian',
      full_name: 'Rafael Tan',
      role: 'Director of Freight Operations',
      email: 'rtan@meridianfreight.com',
      linkedin_url: 'https://linkedin.com/in/rafaeltan-ops',
      whatsapp: '+63 917 555 0144',
      phone: '',
      preferred_channel: 'whatsapp',
      is_primary: true,
      notes: 'Asked us to reconnect after Q1 ops budget lock.',
      created_at: daysAgoIso(18),
    },
    {
      id: 'ct-7',
      company_id: 'co-soniq',
      full_name: 'Lukas Weber',
      role: 'Co-Founder & CTO',
      email: 'lukas@soniqaudio.ai',
      linkedin_url: 'https://linkedin.com/in/lukasweber-audio',
      whatsapp: '',
      phone: '',
      preferred_channel: 'email',
      is_primary: true,
      notes: 'Found via Generative Audio Labs CSV.',
      created_at: daysAgoIso(2),
    },
  ];

  const opportunities: Opportunity[] = [
    {
      id: 'opp-1',
      company_id: 'co-voxsea',
      title: 'Tagalog & Taglish Speech 50-Sample Pilot → 600hr Contract',
      owner_id: 'tm-manager-1',
      stage: 'proposal_pilot',
      service_line: 'annotation_data',
      estimated_value: 48000,
      next_action: 'Send revised 50-clip SOW and QA SLA sheet to Darren',
      next_action_date: today,
      paused_until: null,
      stage_entered_at: daysAgoIso(3),
      source: 'Vendor Call / RFP',
      template_id: 'tpl-speech-rfp',
      lost_reason: '',
      notes: 'Darren confirmed pricing range; awaiting Priya rubric feedback.',
      created_by: 'tm-manager-1',
      created_at: daysAgoIso(12),
      updated_at: daysAgoIso(1),
    },
    {
      id: 'opp-2',
      company_id: 'co-medsight',
      title: 'Clinical VLM Safety & Rehab Triage RLHF Batch',
      owner_id: 'tm-member-1',
      stage: 'in_discussion',
      service_line: 'model_evaluation',
      estimated_value: 32000,
      next_action: 'Share anonymized sample PT reviewer profiles & NDA redline',
      next_action_date: addDaysIsoDate(-1), // Overdue!
      paused_until: null,
      stage_entered_at: daysAgoIso(4),
      source: 'Hiring Post',
      template_id: 'tpl-vlm-eval',
      lost_reason: '',
      notes: 'Strong technical alignment during discovery call.',
      created_by: 'tm-member-1',
      created_at: daysAgoIso(9),
      updated_at: daysAgoIso(2),
    },
    {
      id: 'opp-3',
      company_id: 'co-kinetix',
      title: 'Egocentric Hand-Object Manipulation Video Collection',
      owner_id: 'tm-member-1',
      stage: 'contacted',
      service_line: 'annotation_data',
      estimated_value: 65000,
      next_action: 'Follow up with Marcus on LinkedIn with 10-clip sample link',
      next_action_date: addDaysIsoDate(-2), // Overdue + Stale stage!
      paused_until: null,
      stage_entered_at: daysAgoIso(14),
      source: 'Discovery Alert',
      template_id: 'tpl-egocentric-vendor',
      lost_reason: '',
      notes: 'Vendor portal confirmed receipt; no reply yet.',
      created_by: 'tm-admin-1',
      created_at: daysAgoIso(16),
      updated_at: daysAgoIso(14),
    },
    {
      id: 'opp-4',
      company_id: 'co-lexbridge',
      title: 'Legal Grounded Citation Evaluation Rubric (Phase 1)',
      owner_id: 'tm-member-2',
      stage: 'qualified',
      service_line: 'model_evaluation',
      estimated_value: 28000,
      next_action: 'Book 20-min rubric walkthrough with Claire',
      next_action_date: today,
      paused_until: null,
      stage_entered_at: daysAgoIso(2),
      source: 'Referral',
      template_id: 'tpl-vlm-eval',
      lost_reason: '',
      notes: 'Warm intro complete. Claire asked for pricing bands.',
      created_by: 'tm-manager-1',
      created_at: daysAgoIso(5),
      updated_at: daysAgoIso(1),
    },
    {
      id: 'opp-5',
      company_id: 'co-lexbridge',
      title: 'Partner Ops Contract Triage AI Agent',
      owner_id: 'tm-admin-1',
      stage: 'new',
      service_line: 'ai_agents',
      estimated_value: 18500,
      next_action: 'Draft 1-page AI agent workflow spec for LexBridge ops',
      next_action_date: addDaysIsoDate(1),
      paused_until: null,
      stage_entered_at: daysAgoIso(2),
      source: 'Referral',
      template_id: 'tpl-ai-agents-li',
      lost_reason: '',
      notes: 'Second opportunity at same account — coordinate with Elena before sending.',
      created_by: 'tm-manager-1',
      created_at: daysAgoIso(2),
      updated_at: daysAgoIso(2),
    },
    {
      id: 'opp-6',
      company_id: 'co-meridian',
      title: 'Freight Inbox Triage Agent & Dispatch Tracker',
      owner_id: 'tm-member-2',
      stage: 'in_discussion',
      service_line: 'business_systems',
      estimated_value: 22000,
      next_action: 'Re-engage Rafael after Q1 budget approval',
      next_action_date: addDaysIsoDate(7),
      paused_until: addDaysIsoDate(6),
      stage_entered_at: daysAgoIso(12),
      source: 'Outbound Research',
      template_id: 'tpl-ai-agents-li',
      lost_reason: '',
      notes: 'Paused per buyer request until next week.',
      created_by: 'tm-member-2',
      created_at: daysAgoIso(18),
      updated_at: daysAgoIso(3),
    },
    {
      id: 'opp-7',
      company_id: 'co-soniq',
      title: 'Audio Preference Ranking & Stem QA Pilot',
      owner_id: 'tm-admin-1',
      stage: 'new',
      service_line: 'annotation_data',
      estimated_value: 24000,
      next_action: '', // Intentionally missing next action to demonstrate Hygiene Alert!
      next_action_date: null,
      paused_until: null,
      stage_entered_at: daysAgoIso(2),
      source: 'CSV Import',
      template_id: null,
      lost_reason: '',
      notes: 'Imported from CSV — assign next action and send personalized Gemini email.',
      created_by: 'tm-admin-1',
      created_at: daysAgoIso(2),
      updated_at: daysAgoIso(2),
    },
    {
      id: 'opp-8',
      company_id: 'co-voxsea',
      title: 'SEA Accent Benchmark Audit (Initial Calibration)',
      owner_id: 'tm-manager-1',
      stage: 'won',
      service_line: 'model_evaluation',
      estimated_value: 9500,
      next_action: 'Deliver final calibration report',
      next_action_date: addDaysIsoDate(4),
      paused_until: null,
      stage_entered_at: daysAgoIso(5),
      source: 'Vendor Call / RFP',
      template_id: 'tpl-speech-rfp',
      lost_reason: '',
      notes: 'Paid pilot won — unlocked the larger 600hr opportunity.',
      created_by: 'tm-manager-1',
      created_at: daysAgoIso(11),
      updated_at: daysAgoIso(5),
    },
  ];

  const outreach_logs: OutreachLog[] = [
    {
      id: 'out-1',
      company_id: 'co-voxsea',
      opportunity_id: 'opp-1',
      contact_id: 'ct-1',
      logged_by: 'tm-manager-1',
      channel: 'email',
      subject: 'Tagalog & SEA speech annotation pilot for VoxSEA Labs',
      body: 'Shared ACES Manila bilingual QA workflow and proposed 50-clip calibration pilot.',
      pitch_summary: 'Pitched 50-Sample Proof Before Scale (3 days) for Tagalog/Taglish MOS/CMOS evals.',
      template_id: 'tpl-voice-initial',
      replied: true,
      reply_status: 'positive',
      outcome: 'Darren replied within 4 hours — requested SOW and per-audio-hour tiers.',
      sent_at: daysAgoIso(2),
      created_at: daysAgoIso(2),
    },
    {
      id: 'out-2',
      company_id: 'co-voxsea',
      opportunity_id: 'opp-1',
      contact_id: 'ct-1',
      logged_by: 'tm-manager-1',
      channel: 'meeting',
      subject: 'Scoping Call — VoxSEA Speech Data QA',
      body: 'Walked through diarization guidelines and turnaround expectations with Darren & Priya.',
      pitch_summary: 'Aligned on 50-clip calibration acceptance criteria (>98% label agreement).',
      template_id: null,
      replied: true,
      reply_status: 'meeting_booked',
      outcome: 'Agreed to deliver final SOW today and kick off pilot Monday.',
      sent_at: daysAgoIso(1),
      created_at: daysAgoIso(1),
    },
    {
      id: 'out-3',
      company_id: 'co-medsight',
      opportunity_id: 'opp-2',
      contact_id: 'ct-3',
      logged_by: 'tm-member-1',
      channel: 'email',
      subject: 'Credentialed physical therapists & clinical reviewers for MedSight',
      body: 'Reached out referencing their clinical evaluator hiring post and shared ACES medical vertical overview.',
      pitch_summary: 'Pitched PRC-licensed MD/RN/PT Dedicated Specialist Pod for VLM safety evals.',
      template_id: 'tpl-clinical-initial',
      replied: true,
      reply_status: 'meeting_booked',
      outcome: 'Dr. Cho asked for anonymized PT credentials and mutual NDA.',
      sent_at: daysAgoIso(4),
      created_at: daysAgoIso(4),
    },
    {
      id: 'out-4',
      company_id: 'co-kinetix',
      opportunity_id: 'opp-3',
      contact_id: 'ct-4',
      logged_by: 'tm-member-1',
      channel: 'vendor_application',
      subject: 'ACES Intelligence Vendor Proposal — Egocentric Video Collection',
      body: 'Submitted vendor application via Kinetix partner portal with sample capture specs.',
      pitch_summary: 'Applied to egocentric manipulation data vendor call with 50-Sample Proof Before Scale offer.',
      template_id: 'tpl-multimodal-vla-vendor',
      replied: false,
      reply_status: 'awaiting',
      outcome: 'Automated confirmation received; awaiting direct response from Marcus.',
      sent_at: daysAgoIso(14),
      created_at: daysAgoIso(14),
    },
    {
      id: 'out-5',
      company_id: 'co-meridian',
      opportunity_id: 'opp-6',
      contact_id: 'ct-6',
      logged_by: 'tm-member-2',
      channel: 'whatsapp',
      subject: 'Follow-up on freight inbox triage agent',
      body: 'Checked in with Rafael on Q1 budget sign-off for dispatch automation.',
      pitch_summary: 'Shared 2-week AI agent prototype timeline for freight emails.',
      template_id: null,
      replied: true,
      reply_status: 'objection',
      outcome: 'Timing: asked to pause until next Tuesday after board budget lock.',
      sent_at: daysAgoIso(3),
      created_at: daysAgoIso(3),
    },
  ];

  const discovery_alerts: DiscoveryAlert[] = [
    {
      id: 'da-1',
      name: 'Voice & Conversational AI — MOS/CMOS & Code-Switching',
      query_keywords:
        'voice AI conversational agent Seed Series A B C hiring "AI Evaluation Engineer" OR "Speech Data Ops" MOS CMOS accents Taglish multilingual code-switching turn-taking latency acoustic noise',
      service_line: 'model_evaluation',
      active: true,
      created_by: 'tm-manager-1',
      last_run_at: daysAgoIso(1),
      created_at: daysAgoIso(20),
    },
    {
      id: 'da-2',
      name: 'Clinical & Healthcare AI — Safety Audit & SOAP QA',
      query_keywords:
        'clinical AI healthcare ambient scribe medical VLM Seed Series A B C hiring "Clinical Safety Lead" OR "RLHF" OR "AI Evaluation" SOAP note hallucination QA medical triage',
      service_line: 'domain_expert_pods',
      active: true,
      created_by: 'tm-admin-1',
      last_run_at: daysAgoIso(2),
      created_at: daysAgoIso(15),
    },
    {
      id: 'da-3',
      name: 'Legal & Compliance AI — Citation Grounding & Redlining',
      query_keywords:
        'legal AI contract redlining regulatory compliance Seed Series A B C hiring "AI Evaluation Engineer" OR "Legal RLHF" OR "Attorney Reviewer" citation grounding hallucination red-teaming',
      service_line: 'domain_expert_pods',
      active: true,
      created_by: 'tm-member-1',
      last_run_at: daysAgoIso(3),
      created_at: daysAgoIso(12),
    },
    {
      id: 'da-4',
      name: 'Multimodal VLM, Document AI & Robotics/VLA Signals',
      query_keywords:
        'robotics VLA egocentric video manipulation GUI agent trajectories document AI VLM chart OCR Seed Series A B C hiring "Data Ops" OR "AI Evaluation Engineer" OR "RLHF" series-swap grounding',
      service_line: 'data_collection',
      active: true,
      created_by: 'tm-member-2',
      last_run_at: null,
      created_at: daysAgoIso(7),
    },
  ];

  const discovery_matches: DiscoveryMatch[] = [
    {
      id: 'dm-1',
      alert_id: 'da-1',
      company_name: 'LingoWave Voice AI',
      website: 'https://lingowave.ai',
      domain: 'lingowave.ai',
      source_url: 'https://lingowave.ai/partners/sea-speech',
      snippet: 'Seeking managed vendor partners for conversational Filipino, Cebuano, and Bahasa Indonesia voice QA.',
      buying_signal: 'Open partner intake for Filipino & Cebuano conversational speech datasets.',
      service_line: 'annotation_data',
      status: 'pending',
      reviewed_by: null,
      created_at: daysAgoIso(1),
    },
    {
      id: 'dm-2',
      alert_id: 'da-2',
      company_name: 'Dextera Embodied',
      website: 'https://dextera.ai',
      domain: 'dextera.ai',
      source_url: 'https://dextera.ai/careers/data-ops',
      snippet: 'Scaling first-person household manipulation datasets; evaluating external annotation & capture teams.',
      buying_signal: 'Hiring Data Ops Lead + RFP mention for egocentric video capture.',
      service_line: 'annotation_data',
      status: 'pending',
      reviewed_by: null,
      created_at: daysAgoIso(1),
    },
    {
      id: 'dm-3',
      alert_id: 'da-3',
      company_name: 'Veritas FinAI',
      website: 'https://veritasfin.ai',
      domain: 'veritasfin.ai',
      source_url: 'https://veritasfin.ai/blog/financial-reasoning-bench',
      snippet: 'Building proprietary CFA-grade reasoning benchmark; seeking finance analysts for rubric review.',
      buying_signal: 'Published call for finance & accounting reviewers to evaluate LLM earnings analysis.',
      service_line: 'model_evaluation',
      status: 'pending',
      reviewed_by: null,
      created_at: daysAgoIso(0),
    },
  ];

  const csv_imports: CsvImportRecord[] = [
    {
      id: 'csv-1',
      filename: 'q1-generative-audio-labs.csv',
      imported_by: 'tm-admin-1',
      total_rows: 14,
      created_count: 11,
      duplicate_count: 3,
      error_count: 0,
      summary: { note: 'Initial Q1 AI Audio target list' },
      created_at: daysAgoIso(2),
    },
  ];

  const employees: EmployeeRecord[] = [
    {
      id: 'emp-1',
      full_name: 'Dr. Clarisse Mendoza, MD',
      email: 'clarisse.mendoza@acesintelligence.xyz',
      domain: 'Clinical & Healthcare AI',
      role_title: 'Senior Clinical AI Safety Reviewer',
      skills: [
        'SOAP Note QA',
        'Clinical Hallucination Audits',
        'Medical VLM Reasoning',
        'ICD-10 / CPT Coding',
        'RLHF Clinical Rubrics',
        'Disagreement Adjudication',
      ],
      credentials: 'PRC-Licensed Physician (MD), Internal Medicine Residency',
      experience_years: 7,
      location: 'Manila, PH (US/EU Overnight SLA)',
      availability: 'available',
      hourly_rate: '$42/hr (Pod Allocation)',
      phone: '+63 917 555 0142',
      linkedin_url: 'https://linkedin.com/in/dr-clarisse-mendoza-md',
      portfolio_url: '',
      resume_filename: 'clarisse-mendoza-md-master.md',
      resume_url: '',
      resume_text: `# Dr. Clarisse Mendoza, MD
Clinical AI Safety Reviewer & Internal Medicine Physician · Manila, Philippines

## Summary
PRC-licensed physician with 5+ years of hospital internal medicine practice and 2+ years evaluating clinical LLMs, ambient medical scribes, and diagnostic vision-language models. Experienced in structured disagreement adjudication (>98% IAA) and FDA-aligned clinical risk taxonomies.

## Experience
### Senior Clinical AI Safety Reviewer — ACES Intelligence (2024 – Present)
- Lead medical safety audits for ambient AI scribe startups across 4,500+ SOAP notes, catching medication dosing omissions and fabricated allergy alerts before model release.
- Designed step-level clinical reasoning rubrics and adjudicated inter-clinician disagreements on chest X-ray and dermatology VLM evaluations under <24h Manila overnight turnaround.
- Built gold-standard clinical triage SFT datasets across primary care, urgent care, and cardiology scenarios.

### Resident Physician, Internal Medicine — St. Luke's Medical Center (2019 – 2024)
- Managed 35+ daily inpatient and outpatient cases, authored structured EHR SOAP documentation, and mentored 12 junior medical clerks on diagnostic differential workflows.
- Co-authored hospital quality improvement audit reducing discharge prescription discrepancies by 31%.

### Part-Time Barista & Café Shift Lead — Bean & Leaf Coffee Co. (2015 – 2017)
- Operated espresso machines, managed morning inventory restocking, balanced cash registers, and trained 4 part-time counter staff during pre-med college summers.

### Freelance Event Usher & Registration Staff — Metro Expo Events (2014 – 2015)
- Checked in attendees at weekend trade fairs, handed out event lanyards, and directed foot traffic at convention booths.

## Education & Credentials
- Doctor of Medicine (MD), University of the Philippines Manila
- PRC Physician License #0148821 (Active, Good Standing)
- Good Clinical Practice (GCP) & HIPAA Privacy Training Certified`,
      tailored_resumes: [],
      notes: 'Lead clinician for MedSight & ambient clinical scribe 50-sample proof pods.',
      created_by: 'tm-admin-1',
      created_at: daysAgoIso(18),
      updated_at: daysAgoIso(2),
    },
    {
      id: 'emp-2',
      full_name: 'Atty. Rafael Navarro, JD',
      email: 'rafael.navarro@acesintelligence.xyz',
      domain: 'Legal & Compliance AI',
      role_title: 'Lead Legal AI & Citation Grounding Specialist',
      skills: [
        'Contract Redlining Evals',
        'Citation Grounding Audits',
        'Regulatory Red-Teaming',
        'MSA / NDA Clause Taxonomy',
        'GDPR / HIPAA Compliance QA',
        'Legal RAG Benchmarking',
      ],
      credentials: 'Integrated Bar of the Philippines (IBP) Attorney, CIPP/US',
      experience_years: 6,
      location: 'Makati, Manila, PH',
      availability: 'available',
      hourly_rate: '$45/hr (Pod Allocation)',
      phone: '+63 917 555 0198',
      linkedin_url: 'https://linkedin.com/in/atty-rafael-navarro',
      portfolio_url: '',
      resume_filename: 'rafael-navarro-jd-master.md',
      resume_url: '',
      resume_text: `# Atty. Rafael Navarro, JD
Bar-Admitted Corporate Attorney & Legal AI Evaluation Specialist · Makati, PH

## Summary
Bar-admitted corporate & technology attorney specializing in commercial contract redlining, statutory citation verification, and LLM/RAG hallucination audits for LegalTech copilots.

## Experience
### Legal AI Evaluation Lead — ACES Intelligence (2024 – Present)
- Audited 3,200+ AI-generated M&A due diligence memos and commercial MSA redlines for hallucinated case citations, misquoted statutory clauses, and omitted indemnity carve-outs.
- Authored adversarial legal red-teaming prompts and structured error taxonomies for SEC, GDPR, and cross-border vendor compliance copilots.
- Managed 4-attorney adjudication pods delivering <24h Manila overnight regression suites.

### Senior Corporate & Tech Counsel — Cruz & Partners Law Offices (2020 – 2024)
- Negotiated 180+ SaaS MSAs, DPAs, IP licensing agreements, and Series A/B investment term sheets for US, UK, and APAC software clients.
- Led regulatory gap assessments across data privacy and fintech licensing frameworks.

### Retail Sales Associate — Urban Footwear Outlet (2016 – 2017)
- Assisted mall customers with shoe sizing, organized stockroom shelves, and processed POS returns during law school evening breaks.

## Education & Credentials
- Juris Doctor (JD), Ateneo de Manila School of Law (Second Honors)
- Admitted to the Philippine Bar (2020) · CIPP/US Privacy Credential`,
      tailored_resumes: [],
      notes: 'Ready for LexBridge legal citation grounding and contract redlining pods.',
      created_by: 'tm-manager-1',
      created_at: daysAgoIso(14),
      updated_at: daysAgoIso(1),
    },
    {
      id: 'emp-3',
      full_name: 'Camille Bautista',
      email: 'camille.bautista@acesintelligence.xyz',
      domain: 'Voice & Speech AI',
      role_title: 'Speech QA & Multilingual Audio Eval Lead',
      skills: [
        'MOS / CMOS Perceptual Evals',
        'Taglish & SEA Code-Switching',
        'Turn-Taking Latency QA',
        'ASR Diarization & Timestamps',
        'Acoustic Noise Testing',
        'Praat & Audacity',
      ],
      credentials: 'BA Linguistics (Cum Laude), Bilingual EN/TL/Cebuano',
      experience_years: 5,
      location: 'Quezon City, PH',
      availability: 'on_project',
      hourly_rate: '$28/hr (Pod Allocation)',
      phone: '+63 918 555 0211',
      linkedin_url: 'https://linkedin.com/in/camille-bautista-speech',
      portfolio_url: '',
      resume_filename: 'camille-bautista-speech-master.md',
      resume_url: '',
      resume_text: `# Camille Bautista
Speech QA & Multilingual Voice AI Evaluation Lead · Quezon City, PH

## Summary
Linguist and speech data evaluation lead with 5 years of experience scoring real-time voice agents, TTS prosody (MOS/CMOS), turn-taking barge-in latency, and Taglish/Southeast Asian code-switching ASR models.

## Experience
### Speech QA & Audio Eval Lead — ACES Intelligence (2023 – Present)
- Directed 50-sample overnight MOS/CMOS benchmarking and barge-in/endpointing latency audits for Series A/B voice agent labs.
- Curated 120+ hours of multi-speaker acoustic noise and Taglish/English code-switching speech corpora with phoneme-level and speaker-diarization timestamps (>98.4% IAA).
- Built QA calibration guides for accented English, Tagalog, Cebuano, and Bahasa Indonesia customer support voice bots.

### Computational Linguist — Pacific Voice Tech (2021 – 2023)
- Annotated prosody breaks, disfluencies, and entity normalization rules for neural TTS voices across call-center IVR deployments.

### Customer Service Representative (Travel Account) — Horizon BPO (2019 – 2020)
- Handled inbound hotel booking cancellations, luggage inquiries, and airline seat rebookings over phone queues.

### Campus Library Desk Assistant — UP Diliman (2018 – 2019)
- Shelved returned periodicals, issued library cards, and maintained quiet-zone sign-in logs.

## Education
- BA Linguistics (Cum Laude), University of the Philippines Diliman`,
      tailored_resumes: [],
      notes: 'Currently supporting VoxSEA Labs voice regression sprint; available for secondary audit review.',
      created_by: 'tm-manager-1',
      created_at: daysAgoIso(12),
      updated_at: daysAgoIso(3),
    },
    {
      id: 'emp-4',
      full_name: 'Marco Villanueva',
      email: 'marco.villanueva@acesintelligence.xyz',
      domain: 'Multimodal VLM & Robotics',
      role_title: 'Multimodal Data Ops & GUI Trajectory Engineer',
      skills: [
        '30fps Egocentric Video QA',
        'GUI Agent Trajectories',
        'Chart & OCR Series-Swap Grounding',
        'Python / JSONL Pipelines',
        'Temporal Action Tagging',
        'VLM Regression Evals',
      ],
      credentials: 'BS Computer Engineering, Python & CVAT Automation',
      experience_years: 4,
      location: 'Cebu City, PH',
      availability: 'available',
      hourly_rate: '$32/hr (Pod Allocation)',
      phone: '+63 917 555 0377',
      linkedin_url: 'https://linkedin.com/in/marco-villanueva-vlm',
      portfolio_url: 'https://github.com/marcov-dataops',
      resume_filename: 'marco-villanueva-vlm-master.md',
      resume_url: '',
      resume_text: `# Marco Villanueva
Multimodal VLM Data Operations & GUI Trajectory Engineer · Cebu City, PH

## Summary
Computer Engineering graduate with 4 years designing AI-pre-labeled multimodal annotation pipelines, 30fps robotics/egocentric manipulation QA, computer-use GUI trajectory verification, and chart/OCR series-swap grounding datasets.

## Experience
### Multimodal Data Ops & Trajectory Engineer — ACES Intelligence (2024 – Present)
- Built Python validation checks and disagreement-adjudication workflows for 30fps egocentric video manipulation clips and multi-step browser/OS GUI agent trajectories.
- Caught and resolved chart legend/series-swap hallucinations and dense table OCR alignment failures across 18,000+ document VLM gold samples (>98.6% IAA).
- Automated JSONL schema verification, bounding-box sanity checks, and overnight client delivery packaging.

### Computer Vision QA Specialist — Visaya AI Labs (2022 – 2024)
- Audited temporal action segmentation, 3D cuboid tracking, and warehouse robotics teleoperation datasets.

### Freelance Wedding & Lifestyle Photographer — Studio Cebu (2019 – 2021)
- Shot weekend wedding receptions, edited Lightroom color presets for portrait albums, and managed client print deliveries.

### Dormitory IT Helpdesk Student Aide — USC Cebu (2018 – 2019)
- Reset Wi-Fi passwords, replaced Ethernet cables, and refilled dorm laser printers.

## Education
- BS Computer Engineering, University of San Carlos`,
      tailored_resumes: [],
      notes: 'Strong fit for robotics/VLA manipulation demos and document/chart VLM gold packs.',
      created_by: 'tm-admin-1',
      created_at: daysAgoIso(10),
      updated_at: daysAgoIso(1),
    },
  ];

  const workspace_settings: WorkspaceSettings = {
    id: 1,
    gemini_api_key: '',
    gemini_model: process.env.GEMINI_MODEL || 'gemini-4-hydrogen',
    stale_stage_days: 10,
    allowed_domain: (process.env.ALLOWED_EMAIL_DOMAIN || 'acesintelligence.xyz').toLowerCase(),
    updated_by: 'tm-admin-1',
    updated_at: daysAgoIso(1),
  };

  return {
    team_members,
    companies,
    contacts,
    opportunities,
    outreach_logs,
    outreach_templates: templates,
    employees,
    aces_company_profile: createDefaultAcesCompanyProfile(),
    discovery_alerts,
    discovery_matches,
    csv_imports,
    workspace_settings,
  };
}
