import { GoogleGenAI } from '@google/genai';
import {
  DEFAULT_GEMINI_MODEL,
  extractJsonBlock,
  normalizeGeminiModel,
} from './gemini';
import type {
  AcesProjectCategory,
  EmployeeRecord,
  EmployeeWorkExperience,
  LanguageProficiencyLevel,
  ProjectResumeDraftPreview,
  ProjectResumeMissingDetail,
  ProjectResumeRecord,
  ProjectResumeVisibleContact,
  ResumeDesignTemplate,
  ResumeExperienceVariant,
  ResumeFreshnessStatus,
  ResumeProject,
} from './types';

export interface AcesProjectPreset {
  id: AcesProjectCategory;
  label: string;
  default_target_role: string;
  description: string;
  default_responsibilities: string[];
  default_required_skills: string[];
  default_required_tools: string[];
  default_qualifications: string[];
  keywords: string[];
}

export const ACES_PROJECT_CATEGORY_PRESETS: AcesProjectPreset[] = [
  {
    id: 'cmos_speech_eval',
    label: 'CMOS Speech Evaluation',
    default_target_role: 'Paired Speech Comparison Evaluator (CMOS)',
    description:
      'Side-by-side Comparative Mean Opinion Score (CMOS) A/B listening evaluations assessing naturalness, prosody, pronunciation, and written comparative justifications.',
    default_responsibilities: [
      'Conduct blind A/B paired audio comparisons across TTS/voice model checkpoints using CMOS -3 to +3 scales',
      'Author structured written comparative justifications explaining prosody, pacing, artifact, or pronunciation deltas',
      'Flag regression failure modes and adjudicate reviewer disagreements to >98% IAA',
    ],
    default_required_skills: [
      'CMOS Paired Speech Comparisons',
      'Written Comparative Justifications',
      'Prosody & Audio Artifact Evaluation',
      'MOS / Perceptual Listening QA',
    ],
    default_required_tools: ['Praat', 'Audacity', 'Web Audio Eval Player'],
    default_qualifications: [
      'Critical listening headset setup',
      'Proven written justification precision in speech QA',
    ],
    keywords: [
      'cmos',
      'comparative',
      'paired',
      'a/b',
      'side-by-side',
      'written justification',
      'justifications',
      'prosody',
      'speech',
      'audio',
      'tts',
      'naturalness',
      'artifact',
      'listening',
      'mos',
    ],
  },
  {
    id: 'mos_speech_eval',
    label: 'MOS Speech Evaluation',
    default_target_role: 'Mean Opinion Score (MOS) Speech Quality Evaluator',
    description:
      'Absolute perceptual quality ratings (MOS 1–5) covering intelligibility, speaker similarity, background noise, and conversational turn-taking.',
    default_responsibilities: [
      'Score generated and human speech clips on ITU-P.800/808 MOS rubrics',
      'Audit turn-taking barge-in latency, acoustic noise, and pronunciation accuracy',
      'Document reproducible timestamps for audio clipping and Robotic/metallic distortion',
    ],
    default_required_skills: [
      'MOS Perceptual Listening Evaluation',
      'Speech Naturalness & Distortion QA',
      'Acoustic Noise Assessment',
    ],
    default_required_tools: ['Praat', 'Audacity'],
    default_qualifications: ['Verified listening calibration & consistent scoring reliability'],
    keywords: [
      'mos',
      'mean opinion score',
      'perceptual',
      'speech',
      'voice',
      'turn-taking',
      'barge-in',
      'latency',
      'acoustic',
      'pronunciation',
      'speaker similarity',
    ],
  },
  {
    id: 'multilingual_captioning',
    label: 'Multilingual Captioning & Subtitling',
    default_target_role: 'Multilingual Captioning & Subtitle Timing Specialist',
    description:
      'Timecoded multilingual speech transcription, subtitle segmentation, CPS/line-break compliance, and code-switching localization QA.',
    default_responsibilities: [
      'Produce verbatim speech transcriptions and frame-accurate SRT/VTT subtitles with strict CPS and shot-change rules',
      'Handle bilingual code-switching (e.g., Taglish/EN) and regional idiom localization accurately',
      'Audit caption readability, speaker tags, and non-speech audio descriptions',
    ],
    default_required_skills: [
      'Multilingual Transcription',
      'Subtitle Timing & Segmentation',
      'Code-Switching Localization QA',
    ],
    default_required_tools: ['Aegisub', 'SRT / VTT Timing', 'Subtitle Edit'],
    default_qualifications: ['Verified language fluency for target language pairs'],
    keywords: [
      'caption',
      'captioning',
      'subtitle',
      'subtitling',
      'timing',
      'timecode',
      'srt',
      'vtt',
      'aegisub',
      'transcription',
      'verbatim',
      'multilingual',
      'code-switching',
      'bilingual',
      'cps',
      'diarization',
      'localization',
    ],
  },
  {
    id: 'transcription',
    label: 'Transcription & Speaker Diarization',
    default_target_role: 'Verbatim Audio Transcription & Diarization Specialist',
    description:
      'Verbatim and clean-read ASR ground-truth transcription, multi-speaker diarization, overlapped speech tagging, and timestamp alignment.',
    default_responsibilities: [
      'Transcribe noisy multi-speaker audio with accurate speaker turn labels and timestamps',
      'Annotate disfluencies, code-switched tokens, and domain terminology using style guides',
    ],
    default_required_skills: [
      'Verbatim Audio Transcription',
      'Speaker Diarization & Timestamps',
      'Acoustic Ambiguity Resolution',
    ],
    default_required_tools: ['Praat', 'ELAN', 'Audacity'],
    default_qualifications: ['High typing precision & verified target language proficiency'],
    keywords: [
      'transcription',
      'transcribe',
      'verbatim',
      'asr',
      'diarization',
      'timestamp',
      'speaker',
      'disfluency',
      'phoneme',
      'audio',
      'elan',
    ],
  },
  {
    id: 'text_to_audio_eval',
    label: 'Text-to-Audio & Sound Generation Evaluation',
    default_target_role: 'Text-to-Audio Adherence & Fidelity Evaluator',
    description:
      'Prompt-to-audio semantic alignment, acoustic realism, multi-event temporal coherence, and TTS expressiveness evaluations.',
    default_responsibilities: [
      'Grade audio outputs against complex text prompts for event ordering, timbre, and fidelity',
      'Write concise failure notes diagnosing omitted sound cues or synthetic artifacts',
    ],
    default_required_skills: [
      'Text-to-Audio Prompt Adherence Evaluation',
      'Acoustic Realism & Artifact Diagnostics',
      'Structured Error Taxonomy Authoring',
    ],
    default_required_tools: ['Audacity', 'Praat'],
    default_qualifications: ['Critical audio analysis experience'],
    keywords: [
      'text-to-audio',
      'text to audio',
      'tts',
      'sound',
      'audio',
      'fidelity',
      'timbre',
      'acoustic',
      'adherence',
      'prosody',
      'waveform',
    ],
  },
  {
    id: 'sft',
    label: 'Supervised Fine-Tuning (SFT)',
    default_target_role: 'Supervised Fine-Tuning (SFT) Response & Rubric Specialist',
    description:
      'Authoring multi-turn gold assistant responses, rubric grading, instruction-following verification, and preference ranking for frontier LLMs.',
    default_responsibilities: [
      'Craft verified gold responses to complex multi-constraint prompts with explicit reasoning steps',
      'Score candidate outputs on helpfulness, factuality, tone, and policy adherence',
    ],
    default_required_skills: [
      'SFT Gold Response Authoring',
      'RLHF Preference Ranking & Rubrics',
      'Instruction-Following Auditing',
    ],
    default_required_tools: ['JSONL / Annotation Workspaces'],
    default_qualifications: ['Strong analytical writing and rubric calibration precision'],
    keywords: [
      'sft',
      'supervised fine-tuning',
      'rlhf',
      'rubric',
      'prompt',
      'gold dataset',
      'preference',
      'ranking',
      'adjudication',
      'instruction',
      'evaluation',
      'iaa',
    ],
  },
  {
    id: 'python_coding_annotation',
    label: 'Python Coding Annotation & Evals',
    default_target_role: 'Python Code Evaluation & SWE Trajectory Specialist',
    description:
      'Reviewing Python patches, unit test harnesses, algorithmic correctness, debugging trajectories, and repository-level coding prompts.',
    default_responsibilities: [
      'Author and verify reproducible Python unit tests and failure reproduction scripts',
      'Evaluate model-generated Python patches for edge cases, complexity, and security flaws',
    ],
    default_required_skills: [
      'Python Debugging & Patch Review',
      'Pytest / Unit Test Verification',
      'Code SFT & Trajectory Annotation',
    ],
    default_required_tools: ['Python', 'Git', 'Pytest'],
    default_qualifications: ['Hands-on Python engineering or data pipeline background'],
    keywords: [
      'python',
      'code',
      'coding',
      'pytest',
      'git',
      'script',
      'jsonl',
      'validation',
      'software',
      'debugging',
      'algorithm',
      'trajectory',
      'automation',
    ],
  },
  {
    id: 'legal_annotation',
    label: 'Legal Annotation & Citation Grounding',
    default_target_role: 'Legal AI Annotation & Citation Grounding Reviewer',
    description:
      'Contract clause redlining, statutory/case citation verification, regulatory compliance audits, and legal RAG hallucination grading.',
    default_responsibilities: [
      'Verify generated legal memos against primary statutes, clauses, and case citations',
      'Annotate MSA/DPA risk allocations, indemnity carve-outs, and regulatory compliance issues',
    ],
    default_required_skills: [
      'Contract Redlining Evaluation',
      'Legal Citation Grounding Audits',
      'Regulatory Compliance Annotation',
    ],
    default_required_tools: ['Clause Taxonomy Sheets', 'JSONL QA Tools'],
    default_qualifications: ['JD / Bar Admission or verified corporate legal experience'],
    keywords: [
      'legal',
      'attorney',
      'jd',
      'bar',
      'contract',
      'redlining',
      'citation',
      'msa',
      'nda',
      'dpa',
      'statute',
      'gdpr',
      'compliance',
      'rag',
    ],
  },
  {
    id: 'medical_annotation',
    label: 'Medical & Clinical Annotation',
    default_target_role: 'Clinical AI Annotation & Medical Safety Reviewer',
    description:
      'SOAP note quality auditing, medication/allergy safety checks, diagnostic clinical VLM evaluation, and clinical triage SFT datasets.',
    default_responsibilities: [
      'Audit AI ambient scribe SOAP notes and differential diagnoses for clinical omissions or hallucinations',
      'Author structured clinical safety rubrics and adjudicate multi-clinician disagreements',
    ],
    default_required_skills: [
      'Clinical Safety Auditing',
      'SOAP Note & EHR QA',
      'Medical SFT & VLM Evaluation',
    ],
    default_required_tools: ['Clinical Rubric Workspaces', 'ICD-10 / CPT Reference'],
    default_qualifications: ['Licensed Physician (MD), RN, or verified clinical practitioner'],
    keywords: [
      'medical',
      'clinical',
      'soap',
      'physician',
      'md',
      'rn',
      'hospital',
      'patient',
      'diagnosis',
      'icd-10',
      'medication',
      'allergy',
      'hipaa',
      'scribe',
      'healthcare',
    ],
  },
  {
    id: 'image_video_annotation',
    label: 'Image & Video Multimodal Annotation',
    default_target_role: 'Multimodal Image & Video Annotation Specialist',
    description:
      '30fps egocentric manipulation QA, temporal action segmentation, bounding-box/3D cuboid tracking, GUI trajectories, and OCR/chart grounding.',
    default_responsibilities: [
      'Annotate and QA frame-accurate temporal actions, object masks, or GUI trajectory steps',
      'Audit VLM responses for spatial hallucinations, series swaps, and OCR misalignments',
    ],
    default_required_skills: [
      'Temporal Video Action Tagging',
      'Image / Bounding-Box & OCR Grounding',
      'Multimodal VLM Disagreement QA',
    ],
    default_required_tools: ['CVAT', 'Label Studio', 'JSONL'],
    default_qualifications: ['Prior CV/VLM or spatial annotation QA experience'],
    keywords: [
      'image',
      'video',
      'multimodal',
      'vlm',
      '30fps',
      'egocentric',
      'cvat',
      'bounding',
      'cuboid',
      'ocr',
      'chart',
      'gui',
      'trajectory',
      'temporal',
      'vision',
      'robotics',
    ],
  },
  {
    id: 'custom',
    label: 'Custom ACES Project',
    default_target_role: 'AI Data & Evaluation Specialist',
    description: 'Custom evaluation, annotation, or domain pod project with tailored requirements.',
    default_responsibilities: [
      'Execute project deliverables according to documented rubric and QA agreement standards',
    ],
    default_required_skills: ['Rubric Adherence & Quality Assurance'],
    default_required_tools: [],
    default_qualifications: [],
    keywords: ['evaluation', 'annotation', 'qa', 'iaa', 'adjudication', 'data'],
  },
];

export const ACES_PROJECT_PRESET_MAP: Record<AcesProjectCategory, AcesProjectPreset> =
  Object.fromEntries(ACES_PROJECT_CATEGORY_PRESETS.map((p) => [p.id, p])) as Record<
    AcesProjectCategory,
    AcesProjectPreset
  >;

export const TEAM_CV_DESIGN_TEMPLATES: Array<{
  id: ResumeDesignTemplate;
  label: string;
  description: string;
}> = [
  {
    id: 'cobalt_executive',
    label: 'Cobalt Executive',
    description: 'Deep navy header with ACES royal cobalt accent stripe',
  },
  {
    id: 'slate_minimal',
    label: 'Slate Minimal',
    description: 'Clean white minimalist header with crisp slate hierarchy',
  },
  {
    id: 'editorial_serif',
    label: 'Editorial Serif',
    description: 'Classic centered Times serif layout for formal legal/clinical review',
  },
  {
    id: 'emerald_modern',
    label: 'Emerald Modern',
    description: 'Left emerald sidebar rail with modern shaded header band',
  },
  {
    id: 'charcoal_compact',
    label: 'Charcoal Compact',
    description: 'Compact ATS-friendly header with monospace metadata rail',
  },
];

export const RESUME_DESIGN_TEMPLATES: typeof TEAM_CV_DESIGN_TEMPLATES = [
  ...TEAM_CV_DESIGN_TEMPLATES,
  { id: 'aubergine_banded', label: 'Aubergine Banded', description: 'Plum banner, gold section accents, and serif typography' },
  { id: 'terracotta_sidebar', label: 'Terracotta Sidebar', description: 'Terracotta side rail and a warm tinted header' },
  { id: 'blue_centered', label: 'Blue Centered', description: 'Centered sans-serif masthead with a blue double rule' },
  { id: 'olive_compact', label: 'Olive Compact', description: 'Compact spacing with a light olive header and monospace contact details' },
  { id: 'graphite_classic', label: 'Graphite Classic', description: 'Left-aligned serif layout with a crisp monochrome hierarchy' },
];

export const RESUME_EXPERIENCE_VARIANTS: Array<{
  id: ResumeExperienceVariant;
  label: string;
  description: string;
}> = [
  {
    id: 'relevance_classic',
    label: 'Relevance Ordered',
    description: 'Summary -> Matched Experience -> Skills, Tools & Languages -> Education',
  },
  {
    id: 'skills_credentials_lead',
    label: 'Skills & Credentials Lead',
    description: 'Highlights core skills, tools, verified languages & certifications right after summary',
  },
  {
    id: 'impact_highlights_first',
    label: 'Project Highlights First',
    description: 'Opens with key project-matched highlights before full role timeline',
  },
  {
    id: 'transferable_specialist',
    label: 'Transferable Framing',
    description: 'Explicitly bridges confirmed adjacent work experience to target project scope',
  },
];

export const LANGUAGE_PROFICIENCY_OPTIONS: LanguageProficiencyLevel[] = [
  'Native',
  'Fluent (C2)',
  'Professional (C1)',
  'Upper Intermediate (B2)',
  'Intermediate (B1)',
  'Basic (A2)',
];

const PROFICIENCY_RANK: Record<string, number> = {
  basic: 1,
  a2: 1,
  intermediate: 2,
  b1: 2,
  'upper intermediate': 3,
  b2: 3,
  professional: 4,
  c1: 4,
  fluent: 5,
  c2: 5,
  native: 6,
};

export interface CompanyRelatedExperienceTemplate {
  id: string;
  label: string;
  company_name: string;
  role_title: string;
  project_categories: AcesProjectCategory[];
  summary_hint: string;
  highlight_suggestions: string[];
  tools_used: string[];
  languages_used: string[];
}

export const COMPANY_EXPERIENCE_TEMPLATES: CompanyRelatedExperienceTemplate[] = [
  {
    id: 'tpl-exp-cmos',
    label: 'ACES Speech Quality & CMOS Pod',
    company_name: 'ACES Intelligence',
    role_title: 'Speech Evaluation Specialist',
    project_categories: ['cmos_speech_eval', 'mos_speech_eval', 'text_to_audio_eval'],
    summary_hint:
      'Describe the employee’s actual verified duties on paired audio comparisons, listening rubrics, and written justifications.',
    highlight_suggestions: [
      'Conducted blind A/B paired CMOS speech evaluations comparing model checkpoints on naturalness and prosody.',
      'Authored structured written comparative justifications citing pronunciation, pacing, and acoustic artifacts.',
    ],
    tools_used: ['Praat', 'Audacity'],
    languages_used: ['English'],
  },
  {
    id: 'tpl-exp-captioning',
    label: 'ACES Multilingual Captioning & Transcription Pod',
    company_name: 'ACES Intelligence',
    role_title: 'Multilingual Transcription & Captioning Specialist',
    project_categories: ['multilingual_captioning', 'transcription'],
    summary_hint:
      'Summarize confirmed individual contributions to caption timing, SRT/VTT files, and verbatim multilingual transcription.',
    highlight_suggestions: [
      'Produced timecoded SRT/VTT captions and verbatim bilingual transcriptions with speaker diarization labels.',
      'Audited subtitle segmentation, CPS reading-speed constraints, and regional code-switching accuracy.',
    ],
    tools_used: ['Aegisub', 'SRT / VTT Timing'],
    languages_used: ['English', 'Tagalog'],
  },
  {
    id: 'tpl-exp-sft-code',
    label: 'ACES SFT & Python Coding Evaluation Pod',
    company_name: 'ACES Intelligence',
    role_title: 'SFT & Python Code Annotation Specialist',
    project_categories: ['sft', 'python_coding_annotation'],
    summary_hint:
      'Record confirmed individual code review, pytest reproduction, or gold SFT response authoring work.',
    highlight_suggestions: [
      'Reviewed Python scripts, validated unit test outcomes, and authored rubric-aligned SFT gold responses.',
      'Identified edge-case logical regressions and documented reproducible fix rationales.',
    ],
    tools_used: ['Python', 'Git', 'Pytest'],
    languages_used: ['English'],
  },
  {
    id: 'tpl-exp-clinical',
    label: 'ACES Clinical & Medical AI Safety Pod',
    company_name: 'ACES Intelligence',
    role_title: 'Clinical AI Safety Reviewer',
    project_categories: ['medical_annotation', 'sft'],
    summary_hint:
      'Describe confirmed clinical SOAP note review, medication/allergy safety auditing, or medical rubric annotation.',
    highlight_suggestions: [
      'Evaluated AI-generated clinical SOAP notes for medication, allergy, and diagnostic consistency.',
      'Reviewed medical reasoning responses against clinical safety rubrics.',
    ],
    tools_used: ['ICD-10 / CPT Reference'],
    languages_used: ['English'],
  },
  {
    id: 'tpl-exp-legal',
    label: 'ACES Legal AI & Citation Grounding Pod',
    company_name: 'ACES Intelligence',
    role_title: 'Legal AI Annotation Specialist',
    project_categories: ['legal_annotation', 'sft'],
    summary_hint:
      'Describe confirmed contract clause annotation, citation grounding verification, or regulatory compliance QA.',
    highlight_suggestions: [
      'Verified legal citations and statutory references across commercial agreement analyses.',
      'Annotated MSA, NDA, and DPA clause risks using structured legal rubrics.',
    ],
    tools_used: ['JSONL QA Tools'],
    languages_used: ['English'],
  },
  {
    id: 'tpl-exp-vlm',
    label: 'ACES Multimodal Image & Video Annotation Pod',
    company_name: 'ACES Intelligence',
    role_title: 'Multimodal Image & Video Annotation Specialist',
    project_categories: ['image_video_annotation'],
    summary_hint:
      'Describe confirmed image/video frame tagging, GUI trajectory auditing, or chart/OCR verification.',
    highlight_suggestions: [
      'Audited temporal action labels, bounding boxes, and GUI step trajectories for multimodal models.',
      'Flagged chart series-swap errors and dense OCR grounding discrepancies.',
    ],
    tools_used: ['CVAT', 'Label Studio'],
    languages_used: ['English'],
  },
];

function stripHonorificsForFilename(name: string): string {
  const cleaned = (name || 'Employee')
    .replace(/,\s*(MD|JD|RN|PT|PhD|CPA|Esq\.?)\b/gi, '')
    .replace(/^(Dr\.?|Atty\.?|Mr\.?|Mrs\.?|Ms\.?|Prof\.?)\s+/i, '')
    .trim();
  return cleaned || name || 'Employee';
}

function toFilenameToken(text: string, fallback: string): string {
  const tokens = (text || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return fallback;
  return tokens.join('_');
}

export function buildProjectResumeFilename(preferredName: string, projectName: string): string {
  const cleanName = stripHonorificsForFilename(preferredName);
  const nameTokens = cleanName
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  const first = nameTokens[0] || 'Employee';
  const last = nameTokens.length > 1 ? nameTokens.slice(1).join('_') : 'Profile';
  const projToken = toFilenameToken(projectName, 'Project').slice(0, 48).replace(/_+$/g, '');
  return `${first}_${last}_${projToken}_Resume.pdf`;
}

export function resolveVisibleContact(employee: EmployeeRecord): ProjectResumeVisibleContact {
  const vis = employee.contact_visibility || {
    show_email: true,
    show_phone: false,
    show_location: true,
    show_linkedin: true,
    show_portfolio: true,
  };
  const out: ProjectResumeVisibleContact = {};
  if (vis.show_email !== false && employee.email?.trim()) out.email = employee.email.trim();
  if (vis.show_phone === true && employee.phone?.trim()) out.phone = employee.phone.trim();
  if (vis.show_location !== false && employee.location?.trim()) out.location = employee.location.trim();
  if (vis.show_linkedin !== false && employee.linkedin_url?.trim()) {
    out.linkedin_url = employee.linkedin_url.trim();
  }
  if (vis.show_portfolio !== false && employee.portfolio_url?.trim()) {
    out.portfolio_url = employee.portfolio_url.trim();
  }
  return out;
}

function rankProficiency(raw: string): number {
  const low = (raw || '').toLowerCase();
  if (low.includes('native')) return 6;
  if (low.includes('fluent') || low.includes('c2')) return 5;
  if (low.includes('professional') || low.includes('c1')) return 4;
  if (low.includes('upper') || low.includes('b2')) return 3;
  if (low.includes('intermediate') || low.includes('b1')) return 2;
  if (low.includes('basic') || low.includes('a2')) return 1;
  for (const [k, v] of Object.entries(PROFICIENCY_RANK)) {
    if (low.includes(k)) return v;
  }
  return 0;
}

function canonicalLanguageName(name: string): string {
  const low = (name || '').trim().toLowerCase();
  if (low === 'filipino' || low === 'tagalog') return 'tagalog';
  if (low.includes('mandarin') || low === 'chinese') return 'mandarin';
  if (low === 'bahasa indonesia' || low === 'indonesian') return 'indonesian';
  return low;
}

function parseLegacyResumeExperiences(employee: EmployeeRecord): EmployeeWorkExperience[] {
  const text = (employee.resume_text || '').replace(/\r\n/g, '\n');
  if (!text.trim()) return [];
  const blocks: EmployeeWorkExperience[] = [];
  const lines = text.split('\n');
  let current: EmployeeWorkExperience | null = null;
  let inExperienceSection = false;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('## ')) {
      const sec = line.slice(3).trim().toLowerCase();
      inExperienceSection = sec.includes('experience') || sec.includes('employment') || sec.includes('work');
      if (!inExperienceSection && current) {
        blocks.push(current);
        current = null;
      }
      continue;
    }
    if (line.startsWith('### ')) {
      if (current) blocks.push(current);
      const heading = line.slice(4).trim();
      const dateMatch = heading.match(/\(([^)]+)\)\s*$/);
      const dateStr = dateMatch ? dateMatch[1] : '';
      const beforeDate = dateMatch ? heading.slice(0, dateMatch.index).trim() : heading;
      const parts = beforeDate.split(/\s+[—–-]\s+/);
      const roleTitle = (parts[0] || beforeDate).trim();
      const companyName = (parts[1] || 'Verified Organization').trim();
      const dateParts = dateStr.split(/\s*[–-]\s*/);
      current = {
        id: `parsed-exp-${blocks.length + 1}`,
        company_name: companyName,
        role_title: roleTitle,
        employment_type: companyName.toLowerCase().includes('aces') ? 'aces_project' : 'prior_role',
        start_date: (dateParts[0] || '').trim(),
        end_date: (dateParts[1] || '').trim(),
        location: employee.location || '',
        project_categories: [],
        summary: '',
        highlights: [],
        tools_used: [],
        languages_used: [],
        confirmed: true,
      };
      inExperienceSection = true;
      continue;
    }
    if (current && inExperienceSection) {
      if (/^[-*•]\s+/.test(line)) {
        current.highlights.push(line.replace(/^[-*•]\s+/, '').trim());
      } else if (!line.startsWith('#')) {
        current.summary = current.summary ? `${current.summary} ${line}` : line;
      }
    }
  }
  if (current) blocks.push(current);
  return blocks;
}

const GENERIC_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'into', 'from', 'that', 'this', 'using',
  'role', 'work', 'team', 'high', 'clear', 'service', 'support', 'project', 'projects',
  'experience', 'experiences', 'skills', 'skill', 'tools', 'tool', 'verified', 'required',
  'relevant', 'across', 'against', 'maintain', 'conduct', 'author', 'create', 'produce',
  'deliver', 'detailing', 'objective', 'strong', 'based', 'part', 'time', 'full', 'shift',
  'general', 'daily', 'staff', 'store', 'client', 'clients', 'company', 'business',
  'level', 'years', 'year', 'languages', 'language',
  'english', 'spanish', 'tagalog', 'filipino', 'french', 'german', 'japanese',
  'korean', 'mandarin', 'chinese', 'arabic', 'portuguese', 'hindi',
]);

function buildRequirementTokens(project: ResumeProject): string[] {
  const preset = ACES_PROJECT_PRESET_MAP[project.project_category] || ACES_PROJECT_PRESET_MAP.custom;
  const rawBlob = [
    project.name,
    project.target_role,
    project.description,
    ...project.responsibilities,
    ...project.required_skills,
    ...project.preferred_skills,
    ...project.required_tools,
    ...project.relevant_qualifications,
    ...preset.keywords,
  ]
    .join(' ')
    .toLowerCase();

  const words = rawBlob
    .split(/[^a-z0-9/+.-]+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3 && !GENERIC_STOPWORDS.has(w));

  return Array.from(new Set([...preset.keywords.filter((k) => !GENERIC_STOPWORDS.has(k)), ...words]));
}

function buildTextWordSet(low: string): Set<string> {
  return new Set([
    ...low.split(/[^a-z0-9]+/).filter(Boolean),
    ...low.split(/[^a-z0-9/+.-]+/).filter(Boolean),
  ]);
}

function matchesTerm(low: string, wordSet: Set<string>, term: string): boolean {
  const clean = term.trim().toLowerCase();
  if (!clean) return false;
  if (/\s/.test(clean)) {
    return low.includes(clean);
  }
  return wordSet.has(clean);
}

function scoreTextRelevance(
  text: string,
  project: ResumeProject,
  reqTokens: string[],
  options?: { includeLanguages?: boolean }
): number {
  const low = (text || '').toLowerCase();
  if (!low.trim()) return 0;
  const wordSet = buildTextWordSet(low);
  let score = 0;

  const preset = ACES_PROJECT_PRESET_MAP[project.project_category] || ACES_PROJECT_PRESET_MAP.custom;
  for (const kw of preset.keywords) {
    if (matchesTerm(low, wordSet, kw)) score += 6;
  }

  for (const phrase of [
    ...project.required_skills,
    ...project.preferred_skills,
    ...project.required_tools,
    ...project.relevant_qualifications,
  ]) {
    if (matchesTerm(low, wordSet, phrase)) {
      score += 10;
    }
  }

  if (options?.includeLanguages) {
    for (const l of project.required_languages) {
      if (matchesTerm(low, wordSet, l.language)) score += 7;
    }
  }

  for (const tok of reqTokens) {
    if (tok.length >= 4 && !GENERIC_STOPWORDS.has(tok) && matchesTerm(low, wordSet, tok)) {
      score += 2;
    }
  }
  return score;
}

function scoreWorkExperience(
  exp: EmployeeWorkExperience,
  project: ResumeProject,
  reqTokens: string[]
): {
  totalScore: number;
  sortedHighlights: Array<{ text: string; score: number }>;
} {
  let domainScore = 0;
  if (exp.project_categories.includes(project.project_category)) {
    domainScore += 32;
  }

  const headText = `${exp.role_title} ${exp.company_name} ${exp.summary} ${exp.tools_used.join(' ')}`;
  domainScore += scoreTextRelevance(headText, project, reqTokens);

  const scoredHighlights = exp.highlights.map((h) => ({
    text: h,
    score: scoreTextRelevance(h, project, reqTokens),
  }));
  scoredHighlights.sort((a, b) => b.score - a.score);

  for (const item of scoredHighlights) {
    domainScore += item.score;
  }

  let totalScore = domainScore;
  if (domainScore > 0 && exp.languages_used.length > 0 && project.required_languages.length > 0) {
    const matchedLangs = exp.languages_used.filter((lang) =>
      project.required_languages.some(
        (req) => canonicalLanguageName(req.language) === canonicalLanguageName(lang)
      )
    );
    totalScore += matchedLangs.length * 5;
  }

  return { totalScore, sortedHighlights: scoredHighlights };
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h >>> 0);
}

function rotateArray<T>(items: T[], shift: number): T[] {
  if (items.length <= 1) return [...items];
  const s = ((shift % items.length) + items.length) % items.length;
  return [...items.slice(s), ...items.slice(0, s)];
}

function checkMissingDetails(
  employee: EmployeeRecord,
  project: ResumeProject,
  confirmedWork: EmployeeWorkExperience[],
  visibleContact: ProjectResumeVisibleContact
): ProjectResumeMissingDetail[] {
  const missing: ProjectResumeMissingDetail[] = [];

  const confirmedCorpus = [
    employee.role_title,
    employee.domain,
    employee.credentials,
    ...employee.skills,
    ...employee.tools,
    ...employee.certifications.map((c) => `${c.name} ${c.issuer}`),
    ...confirmedWork.map(
      (w) =>
        `${w.role_title} ${w.summary} ${w.highlights.join(' ')} ${w.tools_used.join(' ')} ${w.languages_used.join(' ')}`
    ),
  ]
    .join(' ')
    .toLowerCase();

  for (const skill of project.required_skills) {
    const clean = skill.trim();
    if (!clean) continue;
    const words = clean
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3);
    const hasExact = employee.skills.some(
      (s) =>
        s.toLowerCase() === clean.toLowerCase() ||
        s.toLowerCase().includes(clean.toLowerCase()) ||
        clean.toLowerCase().includes(s.toLowerCase())
    );
    const matchedWords = words.filter((w) => confirmedCorpus.includes(w));
    const hasRatio = words.length > 0 && matchedWords.length >= Math.max(1, Math.ceil(words.length * 0.6));
    if (!hasExact && !hasRatio) {
      missing.push({
        category: 'skill',
        item: clean,
        severity: 'required',
        note: `Not verified on ${employee.preferred_resume_name || employee.full_name}'s confirmed profile; left out of exported resume.`,
      });
    }
  }

  for (const tool of project.required_tools) {
    const clean = tool.trim();
    if (!clean) continue;
    const baseToken = clean.toLowerCase().split('/')[0].trim();
    const hasTool =
      employee.tools.some((t) => t.toLowerCase().includes(baseToken) || baseToken.includes(t.toLowerCase())) ||
      confirmedCorpus.includes(baseToken);
    if (!hasTool) {
      missing.push({
        category: 'tool',
        item: clean,
        severity: 'required',
        note: `Tool "${clean}" not present in employee tools or confirmed experience; omitted from export.`,
      });
    }
  }

  for (const reqLang of project.required_languages) {
    const reqCanon = canonicalLanguageName(reqLang.language);
    if (!reqCanon) continue;
    const found = (employee.languages || []).find(
      (l) => canonicalLanguageName(l.language) === reqCanon
    );
    const reqRank = rankProficiency(reqLang.min_proficiency);
    if (!found) {
      missing.push({
        category: 'language',
        item: `${reqLang.language} (${reqLang.min_proficiency || 'Required'})`,
        severity: 'required',
        note: `Language "${reqLang.language}" is missing from employee language records; omitted from resume.`,
      });
    } else if (reqRank > 0 && rankProficiency(found.proficiency) < reqRank) {
      missing.push({
        category: 'language',
        item: `${reqLang.language} (min ${reqLang.min_proficiency})`,
        severity: 'required',
        note: `Employee verified ${found.proficiency}, which is below required ${reqLang.min_proficiency}; only employee's true proficiency appears if retained.`,
      });
    }
  }

  for (const qual of project.relevant_qualifications) {
    const clean = qual.trim();
    if (!clean) continue;
    const words = clean
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4);
    const matched = words.filter((w) => confirmedCorpus.includes(w));
    if (words.length > 0 && matched.length === 0) {
      missing.push({
        category: 'qualification',
        item: clean,
        severity: 'recommended',
        note: `Qualification "${clean}" not confirmed on employee profile; left out of resume.`,
      });
    }
  }

  if (confirmedWork.length === 0) {
    missing.push({
      category: 'profile',
      item: 'Confirmed Work History',
      severity: 'required',
      note: 'No confirmed work experiences saved on profile.',
    });
  }
  if ((employee.education || []).length === 0 && !employee.resume_text.toLowerCase().includes('education')) {
    missing.push({
      category: 'profile',
      item: 'Education Record',
      severity: 'recommended',
      note: 'Add degree/institution on Master Profile so education appears on exports.',
    });
  }
  if (Object.keys(visibleContact).length === 0) {
    missing.push({
      category: 'profile',
      item: 'Visible Contact Details',
      severity: 'recommended',
      note: 'All contact fields are either empty or hidden in contact visibility settings.',
    });
  }

  return missing;
}

export interface BuildProjectResumePreviewOptions {
  employeeIndex?: number;
  seed?: number;
  randomizeDesign?: boolean;
  randomizeExperience?: boolean;
  defaultDesign?: ResumeDesignTemplate;
  defaultVariant?: ResumeExperienceVariant;
}

export function buildGroundedProjectResumePreview(
  employee: EmployeeRecord,
  project: ResumeProject,
  options: BuildProjectResumePreviewOptions = {}
): ProjectResumeDraftPreview {
  const idx = options.employeeIndex ?? 0;
  const seed = options.seed ?? 1;
  const hash = hashSeed(`${seed}:${employee.id}:${project.id}:${idx}`);

  const preferredName = (employee.preferred_resume_name || employee.full_name || 'Candidate').trim();
  const filename = buildProjectResumeFilename(preferredName, project.name);
  const visibleContact = resolveVisibleContact(employee);

  const confirmedWork =
    employee.work_experiences && employee.work_experiences.length > 0
      ? employee.work_experiences.filter((w) => w.confirmed !== false)
      : parseLegacyResumeExperiences(employee);

  const reqTokens = buildRequirementTokens(project);
  const scoredWork = confirmedWork.map((exp) => {
    const scored = scoreWorkExperience(exp, project, reqTokens);
    return {
      exp,
      totalScore: scored.totalScore,
      sortedHighlights: scored.sortedHighlights,
    };
  });

  scoredWork.sort((a, b) => b.totalScore - a.totalScore);

  const topScore = scoredWork[0]?.totalScore || 0;
  const hasDirectSkillMatch = project.required_skills.some((req) =>
    employee.skills.some((s) => s.toLowerCase().includes(req.toLowerCase().split(' ')[0]))
  );
  const matchType: 'direct' | 'transferable' =
    topScore >= 12 || (topScore >= 6 && hasDirectSkillMatch) ? 'direct' : 'transferable';

  const targetRoleLabel =
    matchType === 'direct'
      ? `Target Project Role: ${project.target_role} (Project: ${project.name})`
      : `Target Project Role (Transferable Experience): ${project.target_role}`;

  // Pick Design Template (optionally randomized across batch)
  const designIds = RESUME_DESIGN_TEMPLATES.map((t) => t.id);
  const designTemplate: ResumeDesignTemplate = options.randomizeDesign
    ? designIds[(hash + idx) % designIds.length]
    : options.defaultDesign || 'cobalt_executive';

  // Pick Experience Variant (optionally randomized across batch)
  const variantPool: ResumeExperienceVariant[] =
    matchType === 'transferable'
      ? ['transferable_specialist', 'skills_credentials_lead', 'impact_highlights_first']
      : ['relevance_classic', 'skills_credentials_lead', 'impact_highlights_first'];
  const experienceVariant: ResumeExperienceVariant = options.randomizeExperience
    ? variantPool[(hash >> 3) % variantPool.length]
    : options.defaultVariant ||
      (matchType === 'transferable' ? 'transferable_specialist' : 'relevance_classic');

  // Filter selected vs omitted work experiences strictly based on relevance
  const selectedEntries = scoredWork.filter((item, index) => {
    if (item.totalScore > 0) return true;
    // If transferable candidate has 0 direct score, retain top 2 most substantial confirmed roles and omit fluff
    if (matchType === 'transferable' && index < 2 && (item.exp.highlights.length > 0 || item.exp.summary)) {
      const lowRole = `${item.exp.role_title} ${item.exp.summary}`.toLowerCase();
      const obviousFluff = [
        'barista',
        'cashier',
        'retail',
        'coffee',
        'server',
        'waiter',
        'bartender',
        'receptionist',
        'usher',
        'wedding',
        'footwear',
        'dormitory',
        'library desk',
      ].some((f) => lowRole.includes(f));
      return !obviousFluff;
    }
    return false;
  });

  // Fallback if all roles were scored 0 and none passed heuristics
  const finalSelected =
    selectedEntries.length > 0 ? selectedEntries : scoredWork.slice(0, Math.min(1, scoredWork.length));

  const selectedIdSet = new Set(finalSelected.map((s) => s.exp.id));
  const omittedExperiences = scoredWork
    .filter((s) => !selectedIdSet.has(s.exp.id))
    .map((s) => ({
      id: s.exp.id,
      company_name: s.exp.company_name,
      role_title: s.exp.role_title,
      reason: `Omitted to keep focus on ${project.name} (${ACES_PROJECT_PRESET_MAP[project.project_category]?.label || 'Target Scope'}); off-domain experience.`,
    }));

  // Shuffle highlights slightly ONLY among equal/adjacent relevance tiers when randomizeExperience is true
  const selectedExperiencesFormatted = finalSelected.map((entry, entryIdx) => {
    const rawHighlights = entry.sortedHighlights.map((h) => h.text);
    const orderedHighlights =
      options.randomizeExperience && rawHighlights.length > 2
        ? [rawHighlights[0], ...rotateArray(rawHighlights.slice(1), (hash + entryIdx) % (rawHighlights.length - 1))]
        : rawHighlights;
    const dateRange = [entry.exp.start_date, entry.exp.end_date].filter(Boolean).join(' – ');
    return {
      id: entry.exp.id,
      company_name: entry.exp.company_name,
      role_title: entry.exp.role_title,
      date_range: dateRange,
      summary: entry.exp.summary,
      tools_used: entry.exp.tools_used,
      relevance_score: entry.totalScore,
      matched_highlights: orderedHighlights,
    };
  });

  // Order confirmed skills & tools prioritizing project matches
  const sortedSkills = [...(employee.skills || [])].sort(
    (a, b) => scoreTextRelevance(b, project, reqTokens) - scoreTextRelevance(a, project, reqTokens)
  );
  const highlightedSkills =
    options.randomizeExperience && sortedSkills.length > 3
      ? [...sortedSkills.slice(0, 2), ...rotateArray(sortedSkills.slice(2), hash % (sortedSkills.length - 2))]
      : sortedSkills;

  const sortedTools = [...(employee.tools || [])].sort(
    (a, b) => scoreTextRelevance(b, project, reqTokens) - scoreTextRelevance(a, project, reqTokens)
  );
  const highlightedTools =
    options.randomizeExperience && sortedTools.length > 2
      ? rotateArray(sortedTools, hash % sortedTools.length)
      : sortedTools;

  const highlightedLanguages = [...(employee.languages || [])]
    .sort((a, b) => {
      const aMatch = project.required_languages.some(
        (r) => canonicalLanguageName(r.language) === canonicalLanguageName(a.language)
      )
        ? 100
        : 0;
      const bMatch = project.required_languages.some(
        (r) => canonicalLanguageName(r.language) === canonicalLanguageName(b.language)
      )
        ? 100
        : 0;
      if (aMatch !== bMatch) return bMatch - aMatch;
      return rankProficiency(b.proficiency) - rankProficiency(a.proficiency);
    })
    .map((l) => `${l.language} (${l.proficiency}${l.verified ? ' · Verified' : ''})`);

  const missingDetails = checkMissingDetails(employee, project, confirmedWork, visibleContact);
  const requiredMissingCount = missingDetails.filter((m) => m.severity === 'required').length;

  // Match score bounded truthfully
  const matchScore = Math.max(
    25,
    Math.min(
      98,
      Math.round(
        40 +
          Math.min(35, topScore * 0.7) +
          (matchType === 'direct' ? 15 : 0) -
          requiredMissingCount * 9
      )
    )
  );

  // Build truthful, unexaggerated Summary tailored to variant without adding unconfirmed claims
  const yearsPhrase =
    typeof employee.experience_years === 'number' && employee.experience_years > 0
      ? ` with ${employee.experience_years} years of experience`
      : '';
  const baseRole = employee.role_title || employee.domain || 'Specialist';
  const topMatchedSkills = highlightedSkills.slice(0, 4).join(', ');
  const verifiedLangList = (employee.languages || []).map((l) => `${l.language} (${l.proficiency})`).join(', ');

  let tailoredSummary = '';
  if (matchType === 'transferable' || experienceVariant === 'transferable_specialist') {
    tailoredSummary = `${baseRole}${yearsPhrase} bringing transferable analytical, quality-assurance, and domain execution experience toward ${project.name} (${targetRoleLabel}). Confirmed background spans ${topMatchedSkills || 'structured evaluation workflows'}${verifiedLangList ? ` with verified language proficiency in ${verifiedLangList}` : ''}.`;
  } else if (experienceVariant === 'skills_credentials_lead') {
    tailoredSummary = `${employee.credentials ? `${employee.credentials}. ` : ''}${baseRole}${yearsPhrase} specializing in ${topMatchedSkills || employee.domain}. Confirmed background directly aligns with ${project.name} evaluation and quality standards${verifiedLangList ? ` across ${verifiedLangList}` : ''}.`;
  } else if (experienceVariant === 'impact_highlights_first') {
    tailoredSummary = `Targeted candidate profile for ${project.name} (${targetRoleLabel}). ${baseRole}${yearsPhrase} with confirmed hands-on execution in ${topMatchedSkills || employee.domain}${highlightedTools.length > 0 ? ` using ${highlightedTools.slice(0, 4).join(', ')}` : ''}.`;
  } else {
    tailoredSummary = `${baseRole}${yearsPhrase} aligned for ${project.name} (${targetRoleLabel}). Confirmed capabilities include ${topMatchedSkills || employee.domain}${verifiedLangList ? `, plus ${verifiedLangList}` : ''}.`;
  }

  // Build sections strictly from CONFIRMED data
  const mdSections: string[] = [];
  mdSections.push(`## Target Assignment & Professional Summary\n**${targetRoleLabel}**\n\n${tailoredSummary}`);

  const buildSkillsToolsLanguagesBlock = () => {
    const lines: string[] = [];
    if (highlightedSkills.length > 0) {
      lines.push(`- **Confirmed Skills:** ${highlightedSkills.join(' · ')}`);
    }
    if (highlightedTools.length > 0) {
      lines.push(`- **Verified Tools & Environment:** ${highlightedTools.join(' · ')}`);
    }
    if (highlightedLanguages.length > 0) {
      lines.push(`- **Languages & Proficiency:** ${highlightedLanguages.join(' · ')}`);
    }
    if (employee.credentials?.trim()) {
      lines.push(`- **Credentials:** ${employee.credentials.trim()}`);
    }
    if (lines.length === 0) return '';
    return `## Core Competencies, Tools & Languages\n${lines.join('\n')}`;
  };

  const buildExperienceBlock = () => {
    if (selectedExperiencesFormatted.length === 0) return '';
    const blocks = selectedExperiencesFormatted.map((exp) => {
      const heading = `### ${exp.role_title} — ${exp.company_name}${exp.date_range ? ` (${exp.date_range})` : ''}`;
      const bodyLines: string[] = [];
      if (exp.summary?.trim()) {
        bodyLines.push(exp.summary.trim());
      }
      for (const bullet of exp.matched_highlights.slice(0, 5)) {
        bodyLines.push(`- ${bullet}`);
      }
      if (exp.tools_used.length > 0) {
        bodyLines.push(`- Tools applied: ${exp.tools_used.join(', ')}`);
      }
      return `${heading}\n${bodyLines.join('\n')}`;
    });
    return `## Confirmed Relevant Work Experience\n${blocks.join('\n\n')}`;
  };

  const buildHighlightsLeadBlock = () => {
    const topBullets = selectedExperiencesFormatted
      .flatMap((exp) => exp.matched_highlights.slice(0, 2).map((h) => `- **${exp.role_title}:** ${h}`))
      .slice(0, 4);
    if (topBullets.length === 0) return '';
    return `## Selected Project-Relevant Highlights\n${topBullets.join('\n')}`;
  };

  const buildEducationCertsBlock = () => {
    const lines: string[] = [];
    for (const edu of employee.education || []) {
      const years = [edu.start_year, edu.end_year].filter(Boolean).join(' – ');
      lines.push(
        `- **${edu.degree}${edu.field_of_study ? `, ${edu.field_of_study}` : ''}** — ${edu.institution}${years ? ` (${years})` : ''}${edu.honors ? ` · ${edu.honors}` : ''}`
      );
    }
    for (const cert of employee.certifications || []) {
      lines.push(
        `- **${cert.name}**${cert.issuer ? ` — ${cert.issuer}` : ''}${cert.year ? ` (${cert.year})` : ''}${cert.credential_id ? ` [${cert.credential_id}]` : ''}`
      );
    }
    if (lines.length === 0) return '';
    return `## Education & Certifications\n${lines.join('\n')}`;
  };

  const skillsBlock = buildSkillsToolsLanguagesBlock();
  const expBlock = buildExperienceBlock();
  const highlightsBlock = buildHighlightsLeadBlock();
  const eduBlock = buildEducationCertsBlock();

  if (experienceVariant === 'skills_credentials_lead') {
    if (skillsBlock) mdSections.push(skillsBlock);
    if (expBlock) mdSections.push(expBlock);
    if (eduBlock) mdSections.push(eduBlock);
  } else if (experienceVariant === 'impact_highlights_first') {
    if (highlightsBlock) mdSections.push(highlightsBlock);
    if (expBlock) mdSections.push(expBlock);
    if (skillsBlock) mdSections.push(skillsBlock);
    if (eduBlock) mdSections.push(eduBlock);
  } else {
    if (expBlock) mdSections.push(expBlock);
    if (skillsBlock) mdSections.push(skillsBlock);
    if (eduBlock) mdSections.push(eduBlock);
  }

  const warnings: string[] = [];
  if (matchType === 'transferable') {
    warnings.push(
      `Transferable candidate: labeled explicitly as "${targetRoleLabel}" so prior roles cannot be mistaken for the target role.`
    );
  }
  if (requiredMissingCount > 0) {
    warnings.push(
      `${requiredMissingCount} required qualification/skill/tool/language item(s) missing on profile — flagged below and omitted from PDF export.`
    );
  }

  return {
    employee_id: employee.id,
    employee_name: employee.full_name,
    preferred_resume_name: preferredName,
    employee_email: employee.email,
    project_id: project.id,
    project_name: project.name,
    filename,
    target_role_label: targetRoleLabel,
    match_type: matchType,
    match_score: matchScore,
    design_template: designTemplate,
    experience_variant: experienceVariant,
    headline: `${preferredName} — ${project.target_role} Candidate`,
    tailored_summary: tailoredSummary,
    resume_markdown: mdSections.join('\n\n'),
    visible_contact: visibleContact,
    selected_experiences: selectedExperiencesFormatted.map((e) => ({
      id: e.id,
      company_name: e.company_name,
      role_title: e.role_title,
      date_range: e.date_range,
      relevance_score: e.relevance_score,
      matched_highlights: e.matched_highlights,
    })),
    omitted_experiences: omittedExperiences,
    highlighted_skills: highlightedSkills,
    highlighted_tools: highlightedTools,
    highlighted_languages: highlightedLanguages,
    missing_details: missingDetails,
    warnings,
    ready_to_generate: true,
  };
}

export function evaluateResumeFreshness(
  resume: Pick<
    ProjectResumeRecord,
    'source_profile_updated_at' | 'source_project_updated_at'
  >,
  employee?: Pick<EmployeeRecord, 'profile_updated_at'> | null,
  project?: Pick<ResumeProject, 'requirements_updated_at'> | null
): ResumeFreshnessStatus {
  const reasons: string[] = [];
  const profileChanged = Boolean(
    employee?.profile_updated_at &&
      resume.source_profile_updated_at &&
      employee.profile_updated_at > resume.source_profile_updated_at
  );
  const projectChanged = Boolean(
    project?.requirements_updated_at &&
      resume.source_project_updated_at &&
      project.requirements_updated_at > resume.source_project_updated_at
  );

  if (profileChanged) {
    reasons.push('Employee updated their master profile after this resume was generated.');
  }
  if (projectChanged) {
    reasons.push('Admin updated project requirements after this resume was generated.');
  }

  return {
    needs_regeneration: profileChanged || projectChanged,
    profile_changed: profileChanged,
    project_changed: projectChanged,
    reasons,
  };
}

export async function polishProjectResumeDraftWithGemini(
  apiKey: string,
  model: string,
  draft: ProjectResumeDraftPreview,
  employee: EmployeeRecord,
  project: ResumeProject
): Promise<ProjectResumeDraftPreview> {
  if (!apiKey.trim() || !draft.ready_to_generate) return draft;
  try {
    const ai = new GoogleGenAI({ apiKey: apiKey.trim() });
    const resolvedModel = normalizeGeminiModel(model || DEFAULT_GEMINI_MODEL);

    const prompt = `Tailor this CV for ${project.name} and the target role ${project.target_role}. Use the project brief, requirements, employee profile and base draft to describe relevant qualifications and responsibilities.
PROJECT BRIEF: ${project.description}
PROJECT REQUIREMENTS: ${JSON.stringify({ skills: project.required_skills, tools: project.required_tools, languages: project.required_languages, qualifications: project.relevant_qualifications, responsibilities: project.responsibilities })}
Return valid JSON with tailored_summary and resume_markdown.

SKILLS:CONFIRMED SKILLS: ${employee.skills.join(', ')}
CONFIRMED TOOLS: ${employee.tools.join(', ')}
CONFIRMED LANGUAGES: ${(employee.languages || []).map((l) => `${l.language} (${l.proficiency})`).join(', ')}

BASE DRAFT MARKDOWN:
"""
${draft.resume_markdown}
"""`;

    const interaction = await ai.interactions.create({
      model: resolvedModel,
      input: prompt,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            tailored_summary: { type: 'string' },
            resume_markdown: { type: 'string' },
          },
          required: ['tailored_summary', 'resume_markdown'],
        },
      },
      generation_config: { thinking_level: 'low' },
      store: false,
    });

    const parsed = extractJsonBlock<{
      tailored_summary?: string;
      resume_markdown?: string;
    }>(interaction.output_text || '{}');

    const md = (parsed.resume_markdown || '').trim();
    if (!md) return draft;
    return {
      ...draft,
      tailored_summary: (parsed.tailored_summary || '').trim() || draft.tailored_summary,
      resume_markdown: md,
    };
  } catch {
    return draft;
  }
}
