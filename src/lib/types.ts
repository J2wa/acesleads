export type Role = 'admin' | 'manager' | 'member';

export type CoreServiceLine =
  | 'data_collection'
  | 'annotation_data'
  | 'model_evaluation'
  | 'domain_expert_pods';

export type LegacyServiceLine =
  | 'business_systems'
  | 'ai_agents';

export type ServiceLine = CoreServiceLine | LegacyServiceLine;

export type TemplateServiceLine = ServiceLine | 'general';

export type AiIcpModality =
  | 'voice_conversational_ai'
  | 'clinical_healthcare_ai'
  | 'legal_compliance_ai'
  | 'multimodal_vlm_robotics';

export type FitTier = 'high' | 'medium' | 'exploratory';

export type LeadPriority = '' | 'P0' | 'P1' | 'P2';

export type OpportunityStage =
  | 'new'
  | 'qualified'
  | 'contacted'
  | 'in_discussion'
  | 'proposal_pilot'
  | 'won'
  | 'lost';

export type OutreachChannel =
  | 'email'
  | 'linkedin'
  | 'whatsapp'
  | 'call'
  | 'vendor_application'
  | 'meeting';

export type OutreachTone =
  | 'founder_pitch'
  | 'direct_inquiry'
  | 'concise'
  | 'executive'
  | 'warm'
  | 'technical';

export type ReplyStatus =
  | 'awaiting'
  | 'positive'
  | 'neutral'
  | 'objection'
  | 'meeting_booked'
  | 'no_response';

export interface TeamMember {
  id: string;
  auth_user_id?: string | null;
  email: string;
  full_name: string;
  role: Role;
  title: string;
  active: boolean;
  invited_by?: string | null;
  last_login_at?: string | null;
  created_at: string;
}

export interface Company {
  id: string;
  name: string;
  website: string;
  domain: string;
  industry: string;
  region: string;
  company_size: string;
  source: string;
  source_url: string;
  source_post_title?: string;
  source_post_excerpt?: string;
  source_posted_at?: string;
  date_found: string; // YYYY-MM-DD
  buying_signal: string;
  proposed_pitch: string;
  service_fit: ServiceLine[];
  fit_tier: FitTier;
  priority?: LeadPriority;
  recent_funding?: string;
  funding_date?: string;
  outreach_wave?: string;
  instagram_url?: string;
  facebook_url?: string;
  x_url?: string;
  owner_id: string | null;
  notes: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface Contact {
  id: string;
  company_id: string;
  full_name: string;
  role: string;
  email: string;
  linkedin_url: string;
  whatsapp: string;
  phone: string;
  preferred_channel: Exclude<OutreachChannel, 'meeting'>;
  is_primary: boolean;
  notes: string;
  created_at: string;
}

export interface Opportunity {
  id: string;
  company_id: string;
  title: string;
  owner_id: string | null;
  stage: OpportunityStage;
  service_line: ServiceLine;
  estimated_value: number;
  next_action: string;
  next_action_date: string | null; // YYYY-MM-DD
  paused_until: string | null; // YYYY-MM-DD
  stage_entered_at: string;
  source: string;
  template_id: string | null;
  lost_reason: string;
  notes: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export type OutreachContactMethodType =
  | 'email'
  | 'contact_form'
  | 'linkedin'
  | 'whatsapp'
  | 'phone'
  | 'vendor_portal'
  | 'other';

export interface OutreachContactMethod {
  type: OutreachContactMethodType;
  value: string;
  label?: string;
}

export interface OutreachLog {
  id: string;
  company_id: string;
  opportunity_id: string | null;
  contact_id: string | null;
  logged_by: string | null;
  channel: OutreachChannel;
  subject: string;
  body: string;
  pitch_summary: string;
  template_id: string | null;
  replied: boolean;
  reply_status: ReplyStatus;
  outcome: string;
  sent_at: string;
  created_at: string;
  sent_from_email?: string;
  recipient_email?: string;
  recipient_emails?: string[];
  contact_methods?: OutreachContactMethod[];
  is_external?: boolean;
  external_source?: string;
  is_archived?: boolean;
  archive_reason?: string;
}

export interface OutreachTemplate {
  id: string;
  name: string;
  service_line: TemplateServiceLine;
  channel: Exclude<OutreachChannel, 'meeting'>;
  subject_template: string;
  body_template: string;
  created_by: string | null;
  updated_at: string;
  created_at: string;
}

export interface DiscoveryAlert {
  id: string;
  name: string;
  query_keywords: string;
  service_line: ServiceLine;
  active: boolean;
  created_by: string | null;
  last_run_at: string | null;
  created_at: string;
}

export interface DiscoveryMatch {
  id: string;
  alert_id: string | null;
  company_name: string;
  website: string;
  domain: string;
  source_url: string;
  snippet: string;
  buying_signal: string;
  service_line: ServiceLine;
  status: 'pending' | 'qualified' | 'dismissed';
  reviewed_by: string | null;
  created_at: string;
}

export interface CsvImportRecord {
  id: string;
  filename: string;
  imported_by: string | null;
  total_rows: number;
  created_count: number;
  duplicate_count: number;
  error_count: number;
  summary: Record<string, unknown>;
  created_at: string;
}

export interface WorkspaceSettings {
  id: number;
  gemini_api_key: string;
  gemini_model: string;
  apify_api_key?: string;
  meta_access_token?: string;
  meta_ig_business_id?: string;
  firecrawl_api_key?: string;
  inbound_mail_secret?: string;
  stale_stage_days: number;
  allowed_domain: string;
  updated_by: string | null;
  updated_at: string;
}

export interface SafeWorkspaceSettings
  extends Omit<
    WorkspaceSettings,
    | 'gemini_api_key'
    | 'apify_api_key'
    | 'meta_access_token'
    | 'firecrawl_api_key'
    | 'inbound_mail_secret'
  > {
  has_gemini_key: boolean;
  gemini_key_source: 'workspace' | 'env' | 'none';
  gemini_key_preview: string;
  has_meta_token: boolean;
  meta_token_source: 'workspace' | 'env' | 'none';
  meta_token_preview: string;
  meta_ig_business_id: string;
  has_apify_key: boolean;
  apify_key_source: 'workspace' | 'env' | 'none';
  apify_key_preview: string;
  has_firecrawl_key: boolean;
  firecrawl_key_source: 'workspace' | 'env' | 'none';
  firecrawl_key_preview: string;
  has_inbound_mail_secret: boolean;
  inbound_mail_secret_source: 'workspace' | 'env' | 'none';
  inbound_mail_secret_preview: string;
  shared_keys_persisted: boolean;
}

export interface WorkspacePayload {
  currentUser: TeamMember;
  storageMode: 'supabase' | 'local';
  googleAuthEnabled: boolean;
  team: TeamMember[];
  companies: Company[];
  contacts: Contact[];
  opportunities: Opportunity[];
  outreachLogs: OutreachLog[];
  partners: PartnerRecord[];
  inboundEmails: InboundEmail[];
  companyIntel: Record<string, CompanyIntelProfile>;
  employees: EmployeeRecord[];
  acesProfile: AcesCompanyProfile;
  resumeProjects: ResumeProject[];
  projectResumes: ProjectResumeRecord[];
  resumeBatchRuns: ResumeBatchRun[];
  teamCvs?: TeamCvRecord[];
  templates: OutreachTemplate[];
  discoveryAlerts: DiscoveryAlert[];
  discoveryMatches: DiscoveryMatch[];
  csvImports: CsvImportRecord[];
  settings: SafeWorkspaceSettings;
}

export type ScrapePlatform = 'website' | 'instagram' | 'facebook' | 'x';

export type SocialScrapeProviderPreference =
  | 'auto_free_first'
  | 'meta_graph'
  | 'gemini_search'
  | 'apify'
  | 'firecrawl'
  | 'paste_only';

export interface ScrapedRequirementsDraft {
  target_roles: string[];
  data_needs_summary: string;
  follow_up_research: string[];
  missing_fields: string[];
}

export interface ScrapedOutreachDraft {
  channel: OutreachChannel;
  subject: string;
  body: string;
  pitch_summary: string;
}

export interface ScrapedPostItem {
  text: string;
  url?: string;
  posted_at?: string;
}

export interface ScrapedWebsiteResult {
  url: string;
  source_url: string;
  source_post_title: string;
  source_post_excerpt: string;
  source_posted_at: string;
  domain: string;
  platform: ScrapePlatform;
  instagram_url?: string;
  facebook_url?: string;
  x_url?: string;
  external_website?: string;
  company_name: string;
  industry: string;
  region: string;
  company_size: string;
  priority: '' | 'P0' | 'P1' | 'P2';
  recent_funding: string;
  funding_date: string;
  buying_signal: string;
  proposed_pitch: string;
  service_fit: ServiceLine[];
  fit_tier: FitTier;
  recommended_opp_title: string;
  recommended_opp_value: number;
  recommended_next_action: string;
  scraping_requirements: ScrapedRequirementsDraft;
  draft_outreach: ScrapedOutreachDraft;
  emails: string[];
  linkedin_urls: string[];
  phones: string[];
  contacts: Array<{
    full_name: string;
    role: string;
    email: string;
    linkedin_url?: string;
    whatsapp?: string;
  }>;
  social_profile?: {
    platform: 'instagram' | 'facebook' | 'x';
    handle: string;
    bio: string;
    category: string;
    followers_count?: number;
    recent_posts?: string[];
    recent_post_items?: ScrapedPostItem[];
  } | null;
  providers_used: string[];
  provider_notes: string[];
  raw_excerpt: string;
  pages_fetched: string[];
  used_gemini: boolean;
  duplicate_company?: {
    id: string;
    name: string;
    domain: string;
  } | null;
  duplicate_contact_emails: string[];
}

export type AutoHuntChannel = 'google' | 'facebook' | 'instagram' | 'x';

export interface AutoHuntPlan {
  summary: string;
  ideal_customer_profile: string;
  google_queries: string[];
  facebook_queries: string[];
  instagram_queries: string[];
  x_queries: string[];
}

export interface AutoHuntedLead {
  id: string;
  company_name: string;
  website: string;
  domain: string;
  instagram_url: string;
  facebook_url: string;
  x_url: string;
  source_url: string;
  source_post_title: string;
  source_post_excerpt: string;
  source_posted_at: string;
  discovered_via: AutoHuntChannel[];
  industry: string;
  region: string;
  company_size: string;
  priority: '' | 'P0' | 'P1' | 'P2';
  recent_funding: string;
  funding_date: string;
  buying_signal: string;
  proposed_pitch: string;
  service_fit: ServiceLine[];
  fit_tier: FitTier;
  recommended_opp_title: string;
  recommended_opp_value: number;
  recommended_next_action: string;
  emails: string[];
  phones: string[];
  linkedin_urls: string[];
  contacts: Array<{
    full_name: string;
    role: string;
    email: string;
    linkedin_url?: string;
    whatsapp?: string;
  }>;
  draft_outreach: ScrapedOutreachDraft;
  live_crawled: boolean;
  is_duplicate: boolean;
  duplicate_company?: {
    id: string;
    name: string;
    domain: string;
  } | null;
}

export type AutoHuntChannelStatus = 'completed' | 'timed_out' | 'failed';

export interface AutoHuntChannelOutcome {
  channel: AutoHuntChannel;
  status: AutoHuntChannelStatus;
  count: number;
  elapsed_ms: number;
  grounded: boolean;
  error?: string;
}

export interface AutoHuntTimings {
  planning_ms: number;
  channels_ms: number;
  website_crawl_ms: number;
  saving_ms: number;
  total_ms: number;
  channels: Partial<Record<AutoHuntChannel, AutoHuntChannelOutcome>>;
}

export interface AutoHuntResponse {
  run_id: string;
  partial: boolean;
  warnings: string[];
  plan: AutoHuntPlan;
  channel_outcomes: AutoHuntChannelOutcome[];
  channel_stats: {
    google: number;
    facebook: number;
    instagram: number;
    x: number;
    websites_crawled: number;
    live_emails_found: number;
  };
  timings: AutoHuntTimings;
  leads: AutoHuntedLead[];
  model: string;
  grounded: boolean;
  auto_saved?: {
    companiesCreated: number;
    contactsCreated: number;
    opportunitiesCreated: number;
    skippedDuplicates: number;
  };
}

export type LeadDecisionTriageVerdict =
  | 'auto_qualify'
  | 'review_recommended'
  | 'hold_or_enrich';

export interface LeadDecisionAttachmentInput {
  name: string;
  mime_type: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
  data_base64: string;
}

export interface LeadDecisionServiceFitItem {
  service_line: ServiceLine;
  probability: number; // Calibrated P(yes) from 0.01 to 0.99
  confidence: number; // max(p, 1 - p)
  recommended: boolean;
}

export interface LeadDecisionScore {
  model: string;
  scored_at: string;
  triage_verdict: LeadDecisionTriageVerdict;
  triage_summary: string;
  recommended_priority: 'P0' | 'P1' | 'P2';
  priority: {
    choice: 'P0' | 'P1' | 'P2';
    confidence: number;
    probabilities: Record<'P0' | 'P1' | 'P2', number>;
  };
  recommended_fit_tier: FitTier;
  fit_tier: {
    choice: FitTier;
    confidence: number;
    probabilities: Record<FitTier, number>;
  };
  outreach_readiness: {
    normalized_score: number; // 0 to 100
    expected_level: number; // 0 to 4
    max_level: number; // 4
    top_level: number;
    top_level_label: string;
    confidence: number;
    probabilities: Record<string, number>;
    legend: Record<string, string>;
  };
  worth_immediate_outreach: {
    probability: number;
    confidence: number;
    recommended: boolean;
  };
  service_fit_scores: LeadDecisionServiceFitItem[];
  recommended_service_fit: ServiceLine[];
  attachment_included: string | null;
  usage: {
    total_input_tokens: number;
    total_output_tokens: number;
  };
}

export type CompanyDrawerToolTab =
  | 'scorer'
  | 'coach'
  | 'research'
  | 'reply'
  | 'sequence';

export interface BatchLeadScoreItem {
  company_id: string;
  company_name: string;
  score: LeadDecisionScore | null;
  error?: string;
}

export interface ReplyClassificationResult {
  decision_model: string;
  draft_model: string;
  classified_at: string;
  reply_status: ReplyStatus;
  reply_status_confidence: number;
  reply_status_probabilities: Record<string, number>;
  recommended_stage: OpportunityStage;
  stage_confidence: number;
  stage_probabilities: Record<string, number>;
  needs_urgent_reply: {
    probability: number;
    confidence: number;
    recommended: boolean;
  };
  summary: string;
  suggested_next_action: string;
  suggested_next_action_days: number;
  draft_reply: {
    subject: string;
    body: string;
    pitch_summary: string;
  };
  usage: {
    decision_input_tokens: number;
    decision_output_tokens: number;
  };
}

export interface FollowUpTouch {
  step: number; // 1..4
  day_offset: number; // 1, 3, 7, 14
  label: string;
  angle: string;
  subject: string;
  body: string;
  pitch_summary: string;
  sent_at?: string | null;
}

export interface FollowUpSequence {
  id: string;
  company_id: string;
  company_name: string;
  opportunity_id: string | null;
  contact_email: string;
  service_line: ServiceLine;
  model: string;
  created_at: string;
  touches: FollowUpTouch[];
}

export interface StaleDealRescueDraft {
  model: string;
  subject: string;
  body: string;
  pitch_summary: string;
  suggested_next_action: string;
  suggested_next_action_days: number;
}

export interface DeepResearchPollResult {
  interaction_id: string;
  agent: string;
  status: string;
  report: string;
  buying_signal_summary: string;
  error?: string;
}

export type FitCheckVerdict = 'approach' | 'review' | 'skip';

export interface CompanyOfferFitCheck {
  model: string;
  decision_model: string;
  checked_at: string;
  verdict: FitCheckVerdict;
  can_aces_help_probability: number; // 0.01..0.99 from gemini-decision-1
  verdict_confidence: number;
  recommended_service_line: ServiceLine | 'none';
  service_line_confidence: number;
  verdict_headline: string;
  honest_assessment: string;
  company_summary: string;
  what_they_need: string[];
  what_we_can_offer: string[];
  recommended_pilot_offer: string;
  why_not_to_approach: string;
  citations: Array<{ title: string; url: string }>;
  grounded: boolean;
  usage: {
    decision_input_tokens: number;
    decision_output_tokens: number;
  };
}

export interface FoundContactEmail {
  email: string;
  label: string;
  person_name?: string;
  role?: string;
  confidence: 'verified' | 'general_inbox' | 'likely_pattern';
  source_url?: string;
}

export interface FoundContactForm {
  url: string;
  label: string;
  notes?: string;
}

export interface FoundOutreachOption {
  channel: 'linkedin' | 'whatsapp' | 'phone' | 'vendor_application' | 'social' | 'website';
  label: string;
  value: string;
  person_name?: string;
  role?: string;
  notes?: string;
}

export interface CompanyContactSearchResult {
  company_name: string;
  emails: FoundContactEmail[];
  contact_forms: FoundContactForm[];
  outreach_options: FoundOutreachOption[];
  recommended_route: string;
  citations: Array<{ title: string; url: string }>;
  grounded: boolean;
  model: string;
}

export type PartnerStatus =
  | 'active'
  | 'onboarding'
  | 'negotiating'
  | 'paused'
  | 'completed'
  | 'archived';
export type ContractStatus = 'draft' | 'pending_signature' | 'active' | 'completed' | 'expired';
export type PartnerJobStatus = 'scoping' | 'in_progress' | 'ongoing' | 'delivered' | 'paused';

export interface PartnerContract {
  id: string;
  title: string;
  status: ContractStatus;
  start_date: string;
  end_date: string;
  contract_url: string;
  notes: string;
}

export interface PartnerJob {
  id: string;
  title: string;
  service_line: ServiceLine;
  status: PartnerJobStatus;
  agreed_rate: string;
  scope_notes: string;
}

export interface PartnerRecord {
  id: string;
  company_id: string | null;
  partner_name: string;
  contact_name: string;
  contact_email: string;
  website: string;
  status: PartnerStatus;
  agreed_rate: string;
  billing_cycle: string;
  contracts: PartnerContract[];
  jobs: PartnerJob[];
  next_action: string;
  next_action_date: string | null;
  owner_id: string | null;
  notes: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export type InboundEmailStatus = 'unread' | 'read' | 'archived';

export interface InboundEmailAttachment {
  filename: string;
  content_type: string;
  size: number;
}

export interface InboundEmail {
  id: string;
  from_email: string;
  from_name: string;
  to_email: string;
  cc: string[];
  reply_to: string;
  subject: string;
  text_body: string;
  html_body: string;
  snippet: string;
  message_id: string;
  in_reply_to: string;
  references_header: string;
  attachments: InboundEmailAttachment[];
  status: InboundEmailStatus;
  starred: boolean;
  company_id: string | null;
  contact_id: string | null;
  outreach_log_id: string | null;
  assigned_to: string | null;
  source: 'cloudflare_worker' | 'test_simulator' | 'manual';
  received_at: string;
  created_at: string;
}

export interface SavedToolMeta {
  saved_at: string;
  saved_by?: string;
  saved_by_id?: string | null;
}

export interface SavedFitCheckHistoryEntry {
  saved_at: string;
  saved_by?: string;
  verdict: CompanyOfferFitCheck['verdict'];
  probability: number;
  recommended_service_line: CompanyOfferFitCheck['recommended_service_line'];
  honest_assessment: string;
}

export interface SavedFitCheckIntel extends SavedToolMeta {
  data: CompanyOfferFitCheck;
}

export interface SavedLeadScoreIntel extends SavedToolMeta {
  data: LeadDecisionScore;
}

export interface SavedDeepResearchIntel extends SavedToolMeta {
  report: string;
  buying_signal_summary?: string;
  agent?: string;
  focus_prompt?: string;
}

export interface SavedDealCoachEntry extends SavedToolMeta {
  id: string;
  prompt: string;
  response: string;
  model?: string;
  citations?: Array<{ title: string; url: string }>;
}

export interface SavedContactSearchIntel extends SavedToolMeta {
  data: CompanyContactSearchResult;
}

export interface SavedSequenceIntel extends SavedToolMeta {
  data: FollowUpSequence;
}

export interface SavedReplyAnalysisEntry extends SavedToolMeta {
  id: string;
  reply_excerpt: string;
  result: ReplyClassificationResult;
}

export interface SavedOutreachDraftIntel extends SavedToolMeta {
  opportunity_id?: string | null;
  contact_id?: string | null;
  channel: OutreachChannel;
  service_line: TemplateServiceLine;
  tone: OutreachTone;
  template_id?: string;
  extra_instructions?: string;
  subject: string;
  body: string;
  pitch_summary: string;
  sent_from_email?: string;
  contact_methods?: OutreachContactMethod[];
  model?: string;
}

export interface CompanyIntelProfile {
  company_id: string;
  fit_check?: SavedFitCheckIntel | null;
  fit_check_history?: SavedFitCheckHistoryEntry[];
  lead_score?: SavedLeadScoreIntel | null;
  deep_research?: SavedDeepResearchIntel | null;
  deal_coach_notes?: SavedDealCoachEntry[];
  contact_search?: SavedContactSearchIntel | null;
  sequence?: SavedSequenceIntel | null;
  reply_analyses?: SavedReplyAnalysisEntry[];
  outreach_draft?: SavedOutreachDraftIntel | null;
  research_status?: 'draft' | 'in_progress' | 'ready';
  updated_at: string;
}

export type EmployeeAvailability = 'available' | 'assigned' | 'on_project' | 'inactive';

export type ResumeTailoringMode = 'focused' | 'strict_ats' | 'executive_bio';

export type EmployeeDrawerTab = 'profile' | 'tailor' | 'versions';

export interface OmittedExperienceItem {
  item: string;
  reason: string;
}

export interface TailoredResumeResult {
  tailored_headline: string;
  tailored_summary: string;
  tailored_resume_markdown: string;
  match_score: number;
  why_best_hire: string[];
  key_changes: string[];
  omitted_experiences: OmittedExperienceItem[];
  highlighted_skills: string[];
  missing_or_watchout_gaps: string[];
  model: string;
}

export interface TailoredResumeVersion {
  id: string;
  project_title: string;
  company_id?: string | null;
  company_name?: string;
  job_description: string;
  custom_prompt: string;
  tailoring_mode: ResumeTailoringMode;
  result: TailoredResumeResult;
  created_by?: string | null;
  created_by_name?: string;
  created_at: string;
}

export type AcesProjectCategory =
  | 'mos_speech_eval'
  | 'cmos_speech_eval'
  | 'transcription'
  | 'multilingual_captioning'
  | 'text_to_audio_eval'
  | 'sft'
  | 'python_coding_annotation'
  | 'legal_annotation'
  | 'medical_annotation'
  | 'image_video_annotation'
  | 'custom';

export type TeamCvDesignTemplate =
  | 'cobalt_executive'
  | 'slate_minimal'
  | 'editorial_serif'
  | 'emerald_modern'
  | 'charcoal_compact';

export type ResumeDesignTemplate =
  | TeamCvDesignTemplate
  | 'aubergine_banded'
  | 'terracotta_sidebar'
  | 'blue_centered'
  | 'olive_compact'
  | 'graphite_classic';

export type ResumeExperienceVariant =
  | 'relevance_classic'
  | 'skills_credentials_lead'
  | 'impact_highlights_first'
  | 'transferable_specialist';

export interface ResumeContactVisibility {
  show_email: boolean;
  show_phone: boolean;
  show_location: boolean;
  show_linkedin: boolean;
  show_portfolio: boolean;
}

export interface EmployeeWorkExperience {
  id: string;
  company_name: string;
  role_title: string;
  employment_type: 'company_related' | 'aces_project' | 'prior_role' | 'freelance';
  related_company_id?: string | null;
  start_date: string;
  end_date: string;
  location?: string;
  project_categories: AcesProjectCategory[];
  summary: string;
  highlights: string[];
  tools_used: string[];
  languages_used: string[];
  confirmed: boolean;
  is_transferable_only?: boolean;
}

export interface EmployeeEducation {
  id: string;
  institution: string;
  degree: string;
  field_of_study: string;
  start_year: string;
  end_year: string;
  honors?: string;
}

export type LanguageProficiencyLevel =
  | 'Native'
  | 'Fluent (C2)'
  | 'Professional (C1)'
  | 'Upper Intermediate (B2)'
  | 'Intermediate (B1)'
  | 'Basic (A2)';

export interface EmployeeLanguage {
  language: string;
  proficiency: LanguageProficiencyLevel;
  verified?: boolean;
}

export interface EmployeeCertification {
  id: string;
  name: string;
  issuer: string;
  year: string;
  credential_id?: string;
}

export interface EmployeeRecord {
  id: string;
  full_name: string;
  preferred_resume_name: string;
  team_member_id?: string | null;
  email: string;
  domain: string;
  role_title: string;
  skills: string[];
  credentials: string;
  experience_years: number | null;
  location: string;
  availability: EmployeeAvailability;
  hourly_rate: string;
  phone: string;
  linkedin_url: string;
  portfolio_url: string;
  contact_visibility: ResumeContactVisibility;
  work_experiences: EmployeeWorkExperience[];
  education: EmployeeEducation[];
  languages: EmployeeLanguage[];
  tools: string[];
  certifications: EmployeeCertification[];
  resume_text: string;
  resume_filename: string;
  resume_url: string;
  tailored_resumes: TailoredResumeVersion[];
  notes: string;
  profile_updated_at: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectLanguageRequirement {
  language: string;
  min_proficiency: string;
}

export interface ResumeProject {
  id: string;
  name: string;
  project_category: AcesProjectCategory;
  target_role: string;
  client_company_id?: string | null;
  partner_id?: string | null;
  client_name?: string;
  status: 'active' | 'scoping' | 'staffing' | 'completed' | 'archived';
  description: string;
  responsibilities: string[];
  required_skills: string[];
  preferred_skills: string[];
  required_languages: ProjectLanguageRequirement[];
  required_tools: string[];
  relevant_qualifications: string[];
  allow_transferable: boolean;
  assigned_employee_ids: string[];
  requirements_updated_at: string;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectResumeMissingDetail {
  category: 'skill' | 'language' | 'tool' | 'qualification' | 'profile';
  item: string;
  severity: 'required' | 'recommended';
  note: string;
}

export interface ProjectResumeVisibleContact {
  email?: string;
  phone?: string;
  location?: string;
  linkedin_url?: string;
  portfolio_url?: string;
}

export type BatchResumeMode = 'project' | 'prompt';

export interface ProjectResumeDraftPreview {
  employee_id: string;
  employee_name: string;
  preferred_resume_name: string;
  employee_email: string;
  project_id: string;
  project_name: string;
  filename: string;
  target_role_label: string;
  match_type: 'direct' | 'transferable';
  match_score: number;
  design_template: ResumeDesignTemplate;
  experience_variant: ResumeExperienceVariant;
  headline: string;
  tailored_summary: string;
  resume_markdown: string;
  visible_contact: ProjectResumeVisibleContact;
  selected_experiences: Array<{
    id: string;
    company_name: string;
    role_title: string;
    date_range: string;
    relevance_score: number;
    matched_highlights: string[];
  }>;
  omitted_experiences: Array<{
    id: string;
    company_name: string;
    role_title: string;
    reason: string;
  }>;
  highlighted_skills: string[];
  highlighted_tools: string[];
  highlighted_languages: string[];
  missing_details: ProjectResumeMissingDetail[];
  warnings: string[];
  ready_to_generate: boolean;
  error?: string;
  resource_id?: string;
  is_adhoc?: boolean;
  prompt_mode?: boolean;
  submission_header?: string;
  needs_review?: boolean;
  needs_review_reason?: string;
  company_pool_matches?: string[];
  traceability_notes?: string[];
  generation_engine?: 'gemini_prompt' | 'deterministic_prompt' | 'project_engine';
  one_page_strict?: boolean;
}

export interface ProjectResumeRecord {
  id: string;
  batch_id?: string | null;
  project_id: string;
  project_name: string;
  project_category: AcesProjectCategory;
  target_role: string;
  target_role_label: string;
  employee_id: string;
  employee_name: string;
  preferred_resume_name: string;
  employee_email: string;
  version: number;
  status: 'finalized';
  filename: string;
  design_template: ResumeDesignTemplate;
  experience_variant: ResumeExperienceVariant;
  match_type: 'direct' | 'transferable';
  match_score: number;
  headline: string;
  tailored_summary: string;
  resume_markdown: string;
  visible_contact: ProjectResumeVisibleContact;
  selected_experience_ids: string[];
  highlighted_skills: string[];
  highlighted_tools: string[];
  highlighted_languages: string[];
  missing_details: ProjectResumeMissingDetail[];
  source_profile_updated_at: string;
  source_project_updated_at: string;
  generated_by?: string | null;
  generated_by_name?: string;
  generated_at: string;
  resource_id?: string;
  submission_header?: string;
  prompt_mode?: boolean;
  prompt_excerpt?: string;
  one_page_strict?: boolean;
}

export interface ResumeBatchRunItem {
  employee_id: string;
  employee_name: string;
  status: 'succeeded' | 'failed';
  resume_id?: string;
  version?: number;
  filename?: string;
  design_template?: ResumeDesignTemplate;
  experience_variant?: ResumeExperienceVariant;
  error?: string;
}

export interface ResumeBatchRun {
  id: string;
  project_id: string;
  project_name: string;
  randomize_design: boolean;
  randomize_experience: boolean;
  total_count: number;
  succeeded_count: number;
  failed_count: number;
  items: ResumeBatchRunItem[];
  created_by?: string | null;
  created_by_name?: string;
  created_at: string;
  updated_at: string;
  mode?: BatchResumeMode;
  prompt_excerpt?: string;
  needs_review_items?: Array<{
    employee_id: string;
    resource_id: string;
    employee_name: string;
    gap: string;
  }>;
}

export interface ResumeFreshnessStatus {
  needs_regeneration: boolean;
  profile_changed: boolean;
  project_changed: boolean;
  reasons: string[];
}

export type AcesKnowledgeCategory =
  | 'company_profile'
  | 'capabilities'
  | 'pricing_commercial'
  | 'security_compliance'
  | 'case_studies'
  | 'legal_corporate'
  | 'faq_answers'
  | 'general';

export interface AcesKnowledgeEntry {
  id: string;
  title: string;
  category: AcesKnowledgeCategory;
  content: string;
  tags: string[];
  source: 'manual' | 'uploaded_file' | 'ai_form_answer';
  filename?: string;
  updated_by?: string;
  created_at: string;
  updated_at: string;
}

export type AcesDocType =
  | 'capability_statement'
  | 'pilot_proposal'
  | 'rfp_questionnaire'
  | 'company_one_pager'
  | 'security_compliance_brief'
  | 'sow_scope'
  | 'custom';

export type AcesMissingFormFieldType =
  | 'text'
  | 'textarea'
  | 'select'
  | 'number'
  | 'date'
  | 'boolean';

export interface AcesMissingFormField {
  id: string;
  label: string;
  field_type: AcesMissingFormFieldType;
  placeholder: string;
  help_text: string;
  options: string[];
  required: boolean;
  suggested_category: AcesKnowledgeCategory | 'project_specific';
  save_to_profile_default: boolean;
}

export interface AcesMissingInfoForm {
  title: string;
  intro: string;
  fields: AcesMissingFormField[];
}

export interface AcesDocumentGenerationResult {
  status: 'complete' | 'needs_info' | 'partial_with_questions';
  document_title: string;
  document_type: AcesDocType;
  executive_summary: string;
  document_markdown: string;
  sources_used: string[];
  assumptions_or_notes: string[];
  missing_info_form: AcesMissingInfoForm | null;
  model: string;
}

export interface SavedAcesDocument {
  id: string;
  title: string;
  document_type: AcesDocType;
  prompt: string;
  company_id?: string | null;
  company_name?: string;
  executive_summary: string;
  document_markdown: string;
  sources_used: string[];
  model: string;
  created_by?: string | null;
  created_by_name?: string;
  created_at: string;
  updated_at: string;
}

export interface AcesCompanyProfile {
  id: number;
  company_name: string;
  legal_entity_name: string;
  tagline: string;
  website: string;
  contact_email: string;
  hq_location: string;
  founded_year: string;
  founder_leadership: string;
  company_overview: string;
  core_pillars: string;
  flagship_offers_sla: string;
  pricing_and_commercials: string;
  security_and_compliance: string;
  case_studies_and_proof: string;
  legal_and_billing_details: string;
  knowledge_entries: AcesKnowledgeEntry[];
  saved_documents: SavedAcesDocument[];
  updated_by?: string | null;
  updated_by_name?: string;
  updated_at: string;
}

export type TeamCvFormat = 'executive_pod' | 'full_dossier' | 'blind_roster';

export type TeamCvPodRole =
  | 'Project Lead'
  | 'QA Adjudicator'
  | 'Senior Specialist'
  | 'Core Specialist'
  | 'Backup / Surge';

export interface TeamCvRolePlan {
  title: string;
  responsibilities: string[];
  required_qualifications: string[];
}

export interface TeamCvMemberEntry {
  member_key: string;
  source: 'employee' | 'team_member';
  employee_id?: string;
  team_member_id?: string;
  resource_code: string;
  display_name: string;
  pod_role: TeamCvPodRole;
  proposed_title: string;
  proposed_title_override?: string;
  role_plan?: TeamCvRolePlan;
  include_role_qualifications?: boolean;
  role_qualifications_confirmed?: boolean;
  shared_qualifications?: string[];
  allocation?: string;
  bio_summary: string;
  languages: EmployeeLanguage[];
  skills: string[];
  tools: string[];
  credentials: string;
  education_summary: string;
  selected_highlights: Array<{
    role_title: string;
    company_name: string;
    date_range: string;
    bullets: string[];
  }>;
  visible_contact: ProjectResumeVisibleContact;
}

export interface TeamCvCoverageSummary {
  total_members: number;
  lead_count: number;
  specialist_count: number;
  language_coverage: Array<{
    language: string;
    member_count: number;
    highest_proficiency: string;
  }>;
  top_skills: string[];
  top_tools: string[];
  coverage_gaps: string[];
}

export interface TeamCvRecord {
  id: string;
  title: string;
  project_id?: string | null;
  project_name: string;
  client_company_id?: string | null;
  client_name?: string;
  submission_header: string;
  format: TeamCvFormat;
  design_template: ResumeDesignTemplate;
  anonymized: boolean;
  include_aces_overview: boolean;
  include_qa_methodology: boolean;
  include_contact_details: boolean;
  custom_prompt: string;
  job_brief?: string;
  job_brief_analyzed?: boolean;
  shared_qualifications_text?: string;
  executive_summary: string;
  delivery_approach: string;
  team_cv_markdown: string;
  members: TeamCvMemberEntry[];
  coverage_summary: TeamCvCoverageSummary;
  filename: string;
  version: number;
  generated_by?: string | null;
  generated_by_name?: string;
  created_at: string;
  updated_at: string;
}
