'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Database,
  KeyRound,
  RefreshCw,
  Shield,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import { formatShortDate, ROLE_LABELS } from '@/lib/constants';
import type {
  CsvImportRecord,
  Role,
  SafeWorkspaceSettings,
  TeamMember,
} from '@/lib/types';
import AcesLoader from './AcesLoader';

interface GeminiModelItem {
  id: string;
  displayName: string;
  description: string;
  inputTokenLimit?: number;
  outputTokenLimit?: number;
}

const FALLBACK_MODELS: GeminiModelItem[] = [
  { id: 'gemini-4-hydrogen', displayName: 'Gemini 4 Hydrogen', description: 'Fast, balanced Gemini 4 daily driver (Recommended)' },
  { id: 'gemini-4-argon', displayName: 'Gemini 4 Argon', description: 'Efficient frontier reasoning & fast production loops' },
  { id: 'gemini-4-neon', displayName: 'Gemini 4 Neon', description: 'Frontier intelligence with fast task completion' },
  { id: 'gemini-4-carbon', displayName: 'Gemini 4 Carbon', description: 'Maximum frontier reasoning depth' },
  { id: 'gemini-3.5-flash-lite', displayName: 'Gemini 3.5 Flash-Lite', description: 'Fastest, lowest-cost model for high throughput' },
];

interface SettingsViewProps {
  currentUser: TeamMember;
  storageMode: 'supabase' | 'local';
  googleAuthEnabled: boolean;
  team: TeamMember[];
  csvImports: CsvImportRecord[];
  settings: SafeWorkspaceSettings;
  onInviteMember: (payload: {
    email: string;
    full_name: string;
    role: Role;
    title: string;
  }) => Promise<void>;
  onUpdateMember: (payload: {
    id: string;
    role?: Role;
    active?: boolean;
  }) => Promise<void>;
  onUpdateSettings: (payload: Record<string, unknown>) => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

export default function SettingsView({
  currentUser,
  storageMode,
  googleAuthEnabled,
  team,
  csvImports,
  settings,
  onInviteMember,
  onUpdateMember,
  onUpdateSettings,
  onToast,
}: SettingsViewProps) {
  const isAdmin = currentUser.role === 'admin';

  // Invite form
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<Role>('member');
  const [inviteTitle, setInviteTitle] = useState('');
  const [inviting, setInviting] = useState(false);

  // Settings form
  const [geminiKey, setGeminiKey] = useState('');
  const [geminiModel, setGeminiModel] = useState(settings.gemini_model || 'gemini-4-hydrogen');
  const [availableModels, setAvailableModels] = useState<GeminiModelItem[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [modelsError, setModelsError] = useState('');
  const [modelsSyncedLive, setModelsSyncedLive] = useState(false);

  // Social & Web Scraping API keys (Free-First)
  const [metaToken, setMetaToken] = useState('');
  const [metaIgId, setMetaIgId] = useState(settings.meta_ig_business_id || '');
  const [apifyKey, setApifyKey] = useState('');
  const [firecrawlKey, setFirecrawlKey] = useState('');
  const [testingProvider, setTestingProvider] = useState<string | null>(null);
  const [socialTestResult, setSocialTestResult] = useState<{
    provider: string;
    ok: boolean;
    msg: string;
  } | null>(null);

  const [staleDays, setStaleDays] = useState(String(settings.stale_stage_days || 10));
  const [allowedDomain, setAllowedDomain] = useState(settings.allowed_domain || 'acesintelligence.xyz');
  const [savingSettings, setSavingSettings] = useState(false);
  const [testingGemini, setTestingGemini] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchModelsForKey = useCallback(
    async (explicitKey?: string, silent = false) => {
      const keyToUse = (explicitKey ?? '').trim();
      if (!keyToUse && !settings.has_gemini_key) {
        setAvailableModels([]);
        setModelsSyncedLive(false);
        setModelsError('');
        return;
      }

      setLoadingModels(true);
      setModelsError('');
      try {
        const res = await fetch('/api/ai/models', {
          method: keyToUse ? 'POST' : 'GET',
          headers: keyToUse ? { 'Content-Type': 'application/json' } : undefined,
          body: keyToUse ? JSON.stringify({ gemini_api_key: keyToUse }) : undefined,
        });
        const json = (await res.json()) as {
          models?: GeminiModelItem[];
          error?: string;
        };
        if (!res.ok) {
          setModelsSyncedLive(false);
          setModelsError(json.error || 'Could not fetch models for this API key.');
          return;
        }
        const list = json.models || [];
        setAvailableModels(list);
        setModelsSyncedLive(list.length > 0);
        if (list.length > 0) {
          setGeminiModel((prev) =>
            list.some((m) => m.id === prev) ? prev : list[0].id
          );
          if (!silent) {
            onToast(`Loaded ${list.length} available Gemini models for this API key.`);
          }
        }
      } catch {
        setModelsSyncedLive(false);
        setModelsError('Network error while fetching available Gemini models.');
      } finally {
        setLoadingModels(false);
      }
    },
    [settings.has_gemini_key, onToast]
  );

  // Auto-load available models when a saved/env key already exists
  useEffect(() => {
    if (!settings.has_gemini_key) return;
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/ai/models', { method: 'GET' });
        const json = (await res.json()) as { models?: GeminiModelItem[]; error?: string };
        if (!active) return;
        if (!res.ok) {
          setModelsSyncedLive(false);
          setModelsError(json.error || 'Could not fetch models for saved API key.');
          return;
        }
        const list = json.models || [];
        setAvailableModels(list);
        setModelsSyncedLive(list.length > 0);
        if (list.length > 0) {
          setGeminiModel((prev) => (list.some((m) => m.id === prev) ? prev : list[0].id));
        }
      } catch {
        if (!active) return;
        setModelsSyncedLive(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [settings.has_gemini_key]);

  // Auto-refresh models when user pastes or edits a new API key (debounced)
  function handleGeminiKeyChange(value: string) {
    setGeminiKey(value);
    setTestResult(null);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const trimmed = value.trim();
    if (trimmed.length >= 20) {
      debounceRef.current = setTimeout(() => {
        fetchModelsForKey(trimmed, true);
      }, 550);
    } else if (trimmed.length === 0 && settings.has_gemini_key) {
      debounceRef.current = setTimeout(() => {
        fetchModelsForKey('', true);
      }, 300);
    }
  }

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    setInviting(true);
    try {
      await onInviteMember({
        email: inviteEmail.trim(),
        full_name: inviteName.trim(),
        role: inviteRole,
        title: inviteTitle.trim(),
      });
      setInviteEmail('');
      setInviteName('');
      setInviteTitle('');
      onToast(`Invited ${inviteEmail.trim()} as ${ROLE_LABELS[inviteRole]}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Invite failed.', true);
    } finally {
      setInviting(false);
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const submittedKey = geminiKey.trim();
      await onUpdateSettings({
        ...(submittedKey ? { gemini_api_key: submittedKey } : {}),
        gemini_model: geminiModel,
        ...(metaToken.trim() ? { meta_access_token: metaToken.trim() } : {}),
        meta_ig_business_id: metaIgId.trim(),
        ...(apifyKey.trim() ? { apify_api_key: apifyKey.trim() } : {}),
        ...(firecrawlKey.trim() ? { firecrawl_api_key: firecrawlKey.trim() } : {}),
        stale_stage_days: Number(staleDays || 10),
        allowed_domain: allowedDomain.trim(),
      });
      setGeminiKey('');
      setMetaToken('');
      setApifyKey('');
      setFirecrawlKey('');
      onToast('Saved workspace, Gemini AI, and social scraping settings.');
      if (submittedKey) {
        fetchModelsForKey(submittedKey, true);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save settings.', true);
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleTestSocialProvider(provider: 'meta' | 'apify' | 'firecrawl') {
    setTestingProvider(provider);
    setSocialTestResult(null);
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          meta_access_token: metaToken.trim() || undefined,
          meta_ig_business_id: metaIgId.trim() || undefined,
          apify_api_key: apifyKey.trim() || undefined,
          firecrawl_api_key: firecrawlKey.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setSocialTestResult({
          provider,
          ok: false,
          msg: json.error || `${provider} connection test failed.`,
        });
      } else {
        setSocialTestResult({
          provider,
          ok: true,
          msg: json.reply || `${provider} connected successfully.`,
        });
      }
    } catch {
      setSocialTestResult({
        provider,
        ok: false,
        msg: `Network error testing ${provider}.`,
      });
    } finally {
      setTestingProvider(null);
    }
  }

  async function handleTestGemini() {
    setTestingGemini(true);
    setTestResult(null);
    try {
      // Also refresh available models for the tested key
      await fetchModelsForKey(geminiKey.trim(), true);

      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gemini_api_key: geminiKey.trim() || undefined,
          gemini_model: geminiModel,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setTestResult({ ok: false, msg: json.error || 'Gemini test failed.' });
      } else {
        setTestResult({
          ok: true,
          msg: `Connected to ${json.model} successfully (${json.reply}).`,
        });
      }
    } catch {
      setTestResult({ ok: false, msg: 'Network error testing Gemini API.' });
    } finally {
      setTestingGemini(false);
    }
  }

  const displayedModels = availableModels.length > 0 ? availableModels : FALLBACK_MODELS;
  const selectedModelMeta = displayedModels.find((m) => m.id === geminiModel);

  return (
    <div>
      <div style={{ marginBottom: 18 }}>
        <p className="kicker">
          <span className="kicker-muted">08 /</span> ACCESS, ROLES &amp; INTEGRATIONS
        </p>
        <h2 style={{ margin: '6px 0 4px', fontSize: 26, letterSpacing: '-0.03em', color: 'var(--ink)' }}>
          Workspace control &amp; <span className="serif">Gemini API.</span>
        </h2>
      </div>

      {/* Backend & Auth Health Strip */}
      <div className="split-2" style={{ marginBottom: 18 }}>
        <div className="card card-pad">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <strong style={{ display: 'flex', alignItems: 'center', gap: 7, color: 'var(--ink)' }}>
              <Database size={16} style={{ color: 'var(--blue)' }} /> Supabase Backend Status
            </strong>
            <span className={`pill ${storageMode === 'supabase' ? 'pill-ok' : 'pill-warn'}`}>
              {storageMode === 'supabase' ? 'Supabase Connected' : 'Local Preview Storage'}
            </span>
          </div>
          <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)' }}>
            {storageMode === 'supabase' ? (
              'All companies, CSV batch imports, contacts, opportunities, outreach logs, and settings are persisted directly in Supabase PostgreSQL.'
            ) : (
              <>
                Set <code className="mono">NEXT_PUBLIC_SUPABASE_URL</code>,{' '}
                <code className="mono">NEXT_PUBLIC_SUPABASE_ANON_KEY</code>, and{' '}
                <code className="mono">SUPABASE_SERVICE_ROLE_KEY</code> in{' '}
                <code className="mono">.env.local</code> / Vercel and run{' '}
                <code className="mono">supabase/schema.sql</code> to switch to live Supabase.
              </>
            )}
          </p>
          <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <span className={`pill ${googleAuthEnabled ? 'pill-ok' : ''}`}>
              Google Sign-In: {googleAuthEnabled ? 'Enabled' : 'Configure Supabase Auth'}
            </span>
            <span className="pill pill-blue mono">@{settings.allowed_domain}</span>
          </div>
        </div>

        <div className="card card-pad">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <strong style={{ display: 'flex', alignItems: 'center', gap: 7, color: 'var(--ink)' }}>
              <Sparkles size={16} style={{ color: 'var(--blue)' }} /> Gemini AI Engine
            </strong>
            <span className={`pill ${settings.has_gemini_key ? 'pill-ok' : 'pill-warn'}`}>
              {settings.has_gemini_key
                ? `Active (${settings.gemini_key_source})`
                : 'Key Not Set'}
            </span>
          </div>
          <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)' }}>
            Powers personalized email/LinkedIn/WhatsApp outreach drafting, website email &amp; data
            scraping enrichment, and automated discovery alert scans.
          </p>
          {settings.gemini_key_preview && (
            <div className="mono" style={{ marginTop: 10, fontSize: 12, color: 'var(--ink)' }}>
              Key: {settings.gemini_key_preview} · Active model: {settings.gemini_model}
            </div>
          )}
        </div>
      </div>

      {/* Gemini API & Workspace Settings Form */}
      <section className="card card-pad" style={{ marginBottom: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
          <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <KeyRound size={16} style={{ color: 'var(--blue)' }} /> Shared Workspace API Keys &amp; Pipeline Rules
          </h3>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className="pill pill-blue" style={{ fontSize: 11 }}>
              Shared with all ACES team members
            </span>
            {modelsSyncedLive && (
              <span className="pill pill-ok mono" style={{ fontSize: 11 }}>
                {availableModels.length} live models detected
              </span>
            )}
            {!isAdmin && <span className="pill">Admin edits · All roles use</span>}
          </div>
        </div>

        <div className={`banner ${storageMode === 'supabase' && !settings.shared_keys_persisted ? 'banner-warn' : 'banner-ok'}`} style={{ marginBottom: 14 }}>
          <span>
            {storageMode === 'supabase' && !settings.shared_keys_persisted ? (
              <>
                <strong>Action needed for team-wide key saving:</strong> Add{' '}
                <code className="mono">SUPABASE_SERVICE_ROLE_KEY</code> in Vercel /{' '}
                <code className="mono">.env.local</code> so keys saved here persist in Supabase for
                every team member.
              </>
            ) : (
              <>
                <strong>Shared for everyone:</strong> Once saved here (or set in Vercel environment
                variables), every signed-in <span className="mono">@{settings.allowed_domain}</span>{' '}
                and invited teammate automatically uses these keys server-side for Gemini outreach,
                discovery scans, and scraping — without exposing secrets in the browser.{' '}
                <strong>Every API below is optional:</strong> you can save any single key even if
                the other APIs are left blank.
              </>
            )}
          </span>
        </div>

        <form onSubmit={handleSaveSettings} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="form-grid">
            <div className="field">
              <label>Gemini API Key (AIza…)</label>
              <input
                type="password"
                className="input"
                disabled={!isAdmin}
                placeholder={
                  settings.has_gemini_key
                    ? `Current key ${settings.gemini_key_preview} (paste new key to auto-load its models)`
                    : 'Paste your Google AI Studio Gemini API key to auto-load models'
                }
                value={geminiKey}
                onChange={(e) => handleGeminiKeyChange(e.target.value)}
              />
              <span className="hint">
                Pasting an API key automatically fetches every available Gemini model for that key.
              </span>
            </div>

            <div className="field">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <label htmlFor="gemini-model-select">
                  Available Gemini Model ({displayedModels.length})
                </label>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ minHeight: 24, padding: '2px 8px', fontSize: 11.5 }}
                  disabled={loadingModels || (!geminiKey.trim() && !settings.has_gemini_key)}
                  onClick={() => fetchModelsForKey(geminiKey.trim(), false)}
                >
                  <RefreshCw size={12} className={loadingModels ? 'spin' : ''} />{' '}
                  {loadingModels ? 'Syncing…' : 'Sync Models'}
                </button>
              </div>
              <select
                id="gemini-model-select"
                className="select"
                disabled={!isAdmin || loadingModels}
                value={geminiModel}
                onChange={(e) => setGeminiModel(e.target.value)}
              >
                {!displayedModels.some((m) => m.id === geminiModel) && geminiModel && (
                  <option value={geminiModel}>{geminiModel} (saved)</option>
                )}
                {displayedModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.displayName} — {m.id}
                  </option>
                ))}
              </select>
              {loadingModels && (
                <div style={{ marginTop: 8 }}>
                  <AcesLoader
                    variant="compact"
                    title="Syncing Gemini models for this API key…"
                    estimatedMs={2500}
                    steps={[
                      'Connecting to Google Generative Language API…',
                      'Fetching all available generateContent models…',
                    ]}
                  />
                </div>
              )}
              <span className="hint">
                {modelsSyncedLive ? (
                  selectedModelMeta?.inputTokenLimit ? (
                    <>
                      Live from Google API · Context:{' '}
                      <span className="mono">
                        {selectedModelMeta.inputTokenLimit.toLocaleString()} in
                        {selectedModelMeta.outputTokenLimit
                          ? ` / ${selectedModelMeta.outputTokenLimit.toLocaleString()} out`
                          : ''}
                      </span>
                    </>
                  ) : (
                    'Live model list synced from your Gemini API key.'
                  )
                ) : (
                  'Showing defaults until a valid Gemini API key is connected.'
                )}
              </span>
            </div>

            <div className="field">
              <label>Allowed Email Domain</label>
              <input
                className="input mono"
                disabled={!isAdmin}
                value={allowedDomain}
                onChange={(e) => setAllowedDomain(e.target.value)}
              />
            </div>

            <div className="field">
              <label>Stale Stage Warning Threshold (days)</label>
              <input
                type="number"
                min={2}
                max={60}
                className="input"
                disabled={!isAdmin}
                value={staleDays}
                onChange={(e) => setStaleDays(e.target.value)}
              />
            </div>
          </div>

          {/* Instagram & Facebook Scraping APIs — Free-First Waterfall */}
          <div
            style={{
              marginTop: 6,
              paddingTop: 16,
              borderTop: '1px solid var(--line)',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <p className="kicker">INSTAGRAM &amp; FACEBOOK SCRAPING APIS (FREE-FIRST WATERFALL)</p>
                <div style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 3 }}>
                  Auto mode runs free sources first: <strong>1) Meta Graph API (Free)</strong> →{' '}
                  <strong>2) Gemini Search Grounding (Free w/ Gemini key)</strong> →{' '}
                  <strong>3) Apify ($5/mo Free Tier)</strong> →{' '}
                  <strong>4) Firecrawl (500 Free Credits)</strong> →{' '}
                  <strong>5) Linked Website Crawl &amp; Bio Paste (Always Free)</strong>.
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <span className={`pill ${settings.has_meta_token ? 'pill-ok' : ''}`} style={{ fontSize: 10.5 }}>
                  Meta: {settings.has_meta_token ? 'Connected' : 'Not set'}
                </span>
                <span className={`pill ${settings.has_apify_key ? 'pill-ok' : ''}`} style={{ fontSize: 10.5 }}>
                  Apify: {settings.has_apify_key ? 'Connected' : 'Not set'}
                </span>
                <span className={`pill ${settings.has_firecrawl_key ? 'pill-ok' : ''}`} style={{ fontSize: 10.5 }}>
                  Firecrawl: {settings.has_firecrawl_key ? 'Connected' : 'Not set'}
                </span>
              </div>
            </div>

            <div className="form-grid">
              <div className="field">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <label>Meta Graph Access Token (100% Free)</label>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ minHeight: 24, padding: '2px 8px', fontSize: 11.5 }}
                    disabled={testingProvider === 'meta'}
                    onClick={() => handleTestSocialProvider('meta')}
                  >
                    {testingProvider === 'meta' ? 'Testing…' : 'Test Meta'}
                  </button>
                </div>
                <input
                  type="password"
                  className="input"
                  disabled={!isAdmin}
                  placeholder={
                    settings.has_meta_token
                      ? `Current token ${settings.meta_token_preview} (paste to replace)`
                      : 'EAA… (Meta Developer App long-lived token)'
                  }
                  value={metaToken}
                  onChange={(e) => setMetaToken(e.target.value)}
                />
                <span className="hint">
                  Official Meta Graph API for public Instagram Business Discovery &amp; Facebook Pages.
                </span>
              </div>

              <div className="field">
                <label>Meta Instagram Business Account ID (Optional)</label>
                <input
                  className="input mono"
                  disabled={!isAdmin}
                  placeholder="e.g. 17841400000000000"
                  value={metaIgId}
                  onChange={(e) => setMetaIgId(e.target.value)}
                />
                <span className="hint">
                  Required by Meta Graph for looking up other public IG Business/Creator handles.
                </span>
              </div>

              <div className="field">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <label>Apify API Token ($5/mo Free Tier)</label>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ minHeight: 24, padding: '2px 8px', fontSize: 11.5 }}
                    disabled={testingProvider === 'apify'}
                    onClick={() => handleTestSocialProvider('apify')}
                  >
                    {testingProvider === 'apify' ? 'Testing…' : 'Test Apify'}
                  </button>
                </div>
                <input
                  type="password"
                  className="input"
                  disabled={!isAdmin}
                  placeholder={
                    settings.has_apify_key
                      ? `Current token ${settings.apify_key_preview} (paste to replace)`
                      : 'apify_api_… (from console.apify.com)'
                  }
                  value={apifyKey}
                  onChange={(e) => setApifyKey(e.target.value)}
                />
                <span className="hint">
                  Runs official Apify Instagram Profile &amp; Facebook Pages scrapers (emails, phones, bios, posts).
                </span>
              </div>

              <div className="field">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <label>Firecrawl API Key (500 Free Credits)</label>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ minHeight: 24, padding: '2px 8px', fontSize: 11.5 }}
                    disabled={testingProvider === 'firecrawl'}
                    onClick={() => handleTestSocialProvider('firecrawl')}
                  >
                    {testingProvider === 'firecrawl' ? 'Testing…' : 'Test Firecrawl'}
                  </button>
                </div>
                <input
                  type="password"
                  className="input"
                  disabled={!isAdmin}
                  placeholder={
                    settings.has_firecrawl_key
                      ? `Current key ${settings.firecrawl_key_preview} (paste to replace)`
                      : 'fc-… (from firecrawl.dev)'
                  }
                  value={firecrawlKey}
                  onChange={(e) => setFirecrawlKey(e.target.value)}
                />
                <span className="hint">
                  Fallback for JS-heavy company sites and public pages when direct HTML crawl is blocked.
                </span>
              </div>
            </div>

            {socialTestResult && (
              <div className={`banner ${socialTestResult.ok ? 'banner-ok' : 'banner-danger'}`}>
                <CheckCircle2 size={15} />
                <span>
                  <strong style={{ textTransform: 'capitalize' }}>{socialTestResult.provider}:</strong>{' '}
                  {socialTestResult.msg}
                </span>
              </div>
            )}
          </div>

          {modelsError && (
            <div className="banner banner-warn">
              <span>Model auto-sync notice: {modelsError}</span>
            </div>
          )}

          {testResult && (
            <div className={`banner ${testResult.ok ? 'banner-ok' : 'banner-danger'}`}>
              <CheckCircle2 size={15} />
              <span>{testResult.msg}</span>
            </div>
          )}

          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={testingGemini}
              onClick={handleTestGemini}
            >
              <Sparkles size={14} /> {testingGemini ? 'Testing…' : 'Test Gemini Connection'}
            </button>
            {isAdmin && (
              <button type="submit" className="btn btn-primary" disabled={savingSettings}>
                {savingSettings ? 'Saving…' : 'Save Settings'}
              </button>
            )}
          </div>
        </form>
      </section>

      {/* Team Access & Roles */}
      <div className="split-wide">
        <section className="card">
          <div className="card-head">
            <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Shield size={16} style={{ color: 'var(--blue)' }} /> Private Team Roster ({team.length})
            </h3>
            <span className="pill">Invite-only + @{settings.allowed_domain}</span>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Last Login</th>
                </tr>
              </thead>
              <tbody>
                {team.map((m) => (
                  <tr key={m.id}>
                    <td>
                      <strong style={{ color: 'var(--ink)' }}>{m.full_name}</strong>
                      <div className="mono" style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                        {m.email}
                      </div>
                    </td>
                    <td>
                      {isAdmin ? (
                        <select
                          className="select"
                          style={{ width: 135, padding: '5px 8px', fontSize: 12 }}
                          value={m.role}
                          onChange={(e) =>
                            onUpdateMember({ id: m.id, role: e.target.value as Role })
                          }
                        >
                          <option value="admin">Admin</option>
                          <option value="manager">Manager</option>
                          <option value="member">Team Member</option>
                        </select>
                      ) : (
                        <span className="pill pill-blue">{ROLE_LABELS[m.role]}</span>
                      )}
                    </td>
                    <td>
                      {isAdmin && m.id !== currentUser.id ? (
                        <button
                          type="button"
                          className={`btn btn-sm ${m.active ? 'btn-ok' : 'btn-danger'}`}
                          onClick={() => onUpdateMember({ id: m.id, active: !m.active })}
                        >
                          {m.active ? 'Active' : 'Disabled'}
                        </button>
                      ) : (
                        <span className={`pill ${m.active ? 'pill-ok' : 'pill-danger'}`}>
                          {m.active ? 'Active' : 'Disabled'}
                        </span>
                      )}
                    </td>
                    <td className="mono" style={{ fontSize: 12, color: 'var(--muted)' }}>
                      {formatShortDate(m.last_login_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section className="card card-pad">
            <h3 className="card-title" style={{ marginBottom: 12, display: 'flex', alignItems: 'center', gap: 7 }}>
              <UserPlus size={16} style={{ color: 'var(--blue)' }} /> Invite Team Member
            </h3>
            {!isAdmin ? (
              <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)' }}>
                Only Admins can invite new accounts or change user roles.
              </p>
            ) : (
              <form onSubmit={handleInvite} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="field">
                  <label>Email Address *</label>
                  <input
                    type="email"
                    required
                    className="input"
                    placeholder={`teammate@${settings.allowed_domain}`}
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Full Name</label>
                  <input
                    className="input"
                    placeholder="e.g. Bianca Cruz"
                    value={inviteName}
                    onChange={(e) => setInviteName(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Role</label>
                  <select
                    className="select"
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as Role)}
                  >
                    <option value="member">Team Member (updates assigned accounts)</option>
                    <option value="manager">Manager (assigns leads &amp; reviews pipeline)</option>
                    <option value="admin">Admin (full access &amp; API settings)</option>
                  </select>
                </div>
                <div className="field">
                  <label>Title (optional)</label>
                  <input
                    className="input"
                    placeholder="e.g. Partnerships Associate"
                    value={inviteTitle}
                    onChange={(e) => setInviteTitle(e.target.value)}
                  />
                </div>
                <button type="submit" className="btn btn-primary" disabled={inviting}>
                  {inviting ? 'Inviting…' : 'Grant Access'}
                </button>
              </form>
            )}
          </section>

          <section className="card">
            <div className="card-head">
              <h3 className="card-title">Recent CSV Imports ({csvImports.length})</h3>
            </div>
            <div>
              {csvImports.length === 0 ? (
                <div style={{ padding: 16, fontSize: 13, color: 'var(--muted)' }}>
                  No CSV imports yet.
                </div>
              ) : (
                csvImports.slice(0, 6).map((imp) => (
                  <div
                    key={imp.id}
                    style={{
                      padding: '10px 16px',
                      borderBottom: '1px solid var(--line)',
                      fontSize: 12.5,
                    }}
                  >
                    <div className="mono" style={{ fontWeight: 600, color: 'var(--ink)' }}>
                      {imp.filename}
                    </div>
                    <div style={{ color: 'var(--muted)', marginTop: 2 }}>
                      {imp.created_count} added · {imp.duplicate_count} dupes · {imp.total_rows} rows
                      · {formatShortDate(imp.created_at)}
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
