'use client';

import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  Archive,
  ArrowLeft,
  Building2,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  FlaskConical,
  Inbox,
  KeyRound,
  Link2,
  Mail,
  MailOpen,
  Paperclip,
  RefreshCw,
  Reply,
  Search,
  Sparkles,
  Star,
  Trash2,
  UserPlus,
  Wrench,
} from 'lucide-react';
import { formatRelativeDate } from '@/lib/constants';
import type {
  Company,
  Contact,
  InboundEmail,
  InboundEmailStatus,
  OutreachLog,
  SafeWorkspaceSettings,
  TeamMember,
} from '@/lib/types';

const CLOUDFLARE_WORKER_SNIPPET = `// ACES Leads — Cloudflare Email Worker (*@acesintelligence.xyz -> /api/mail/inbound)
// Paste directly into Cloudflare Dashboard -> Email Routing -> Email Workers
// Required Worker Variables & Secrets:
//   ACES_WEBHOOK_URL  (Text)   = https://<your-acesleads-domain>/api/mail/inbound
//   ACES_MAIL_SECRET  (Secret) = <secret generated in ACES Leads>
//   BACKUP_FORWARD_TO (Text, optional) = verified fallback inbox

const MAX_RAW_BYTES = 4 * 1024 * 1024;

async function readStreamWithLimit(stream, maxBytes) {
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    if (total + value.byteLength > maxBytes) {
      const remaining = Math.max(0, maxBytes - total);
      if (remaining > 0) chunks.push(value.subarray(0, remaining));
      break;
    }
    chunks.push(value);
    total += value.byteLength;
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(merged);
}

export default {
  async email(message, env, ctx) {
    const webhookUrl = (env.ACES_WEBHOOK_URL || '').trim();
    const secret = (env.ACES_MAIL_SECRET || '').trim();
    if (!webhookUrl || !secret) {
      console.error('[ACES Mail Worker] Missing ACES_WEBHOOK_URL or ACES_MAIL_SECRET.');
      if (env.BACKUP_FORWARD_TO) await message.forward(env.BACKUP_FORWARD_TO);
      return;
    }
    try {
      const rawMime = await readStreamWithLimit(message.raw, MAX_RAW_BYTES);
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-aces-mail-secret': secret,
        },
        body: JSON.stringify({
          from: message.from || '',
          to: message.to || '',
          subject: message.headers.get('subject') || '',
          message_id: message.headers.get('message-id') || '',
          in_reply_to: message.headers.get('in-reply-to') || '',
          references: message.headers.get('references') || '',
          raw_mime: rawMime,
          source: 'cloudflare_worker',
        }),
      });
      if (!res.ok) {
        console.error('[ACES Mail Worker] Webhook HTTP ' + res.status);
      }
    } catch (err) {
      console.error('[ACES Mail Worker] Forward failed:', err);
    }
    if (env.BACKUP_FORWARD_TO) {
      ctx.waitUntil(message.forward(env.BACKUP_FORWARD_TO).catch(() => {}));
    }
  },
};`;

interface InboxViewProps {
  currentUser: TeamMember;
  team: TeamMember[];
  companies: Company[];
  contacts: Contact[];
  outreachLogs: OutreachLog[];
  inboundEmails: InboundEmail[];
  settings: SafeWorkspaceSettings;
  onRefreshWorkspace: () => Promise<void>;
  onUpdateEmail: (id: string, patch: Partial<InboundEmail>) => Promise<void>;
  onDeleteEmail: (id: string) => Promise<void>;
  onCreateContact: (payload: Partial<Contact>) => Promise<Contact>;
  onOpenCompany: (companyId: string) => void;
  onOpenReplyComposer: (email: InboundEmail) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

type InboxFilter = 'inbox' | 'unread' | 'starred' | 'matched' | 'archived';

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function InboxView({
  currentUser,
  team,
  companies,
  contacts,
  outreachLogs,
  inboundEmails,
  settings,
  onRefreshWorkspace,
  onUpdateEmail,
  onDeleteEmail,
  onCreateContact,
  onOpenCompany,
  onOpenReplyComposer,
  onToast,
}: InboxViewProps) {
  const isAdmin = currentUser.role === 'admin';
  const [filter, setFilter] = useState<InboxFilter>('inbox');
  const [mailboxFilter, setMailboxFilter] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(inboundEmails[0]?.id || null);
  const [mobileReading, setMobileReading] = useState(false);
  const [bodyMode, setBodyMode] = useState<'text' | 'html'>('text');

  // Setup & Simulator panel state
  const [showSetup, setShowSetup] = useState(
    !settings.has_inbound_mail_secret || inboundEmails.length === 0
  );
  const [generatingSecret, setGeneratingSecret] = useState(false);
  const [revealedSecret, setRevealedSecret] = useState('');
  const [copiedKey, setCopiedKey] = useState('');

  // Simulator form state
  const [showSimulator, setShowSimulator] = useState(false);
  const [simFromName, setSimFromName] = useState('');
  const [simFromEmail, setSimFromEmail] = useState('');
  const [simToEmail, setSimToEmail] = useState(
    currentUser.email.endsWith('@acesintelligence.xyz')
      ? currentUser.email
      : 'joshua@acesintelligence.xyz'
  );
  const [simSubject, setSimSubject] = useState('');
  const [simText, setSimText] = useState('');
  const [simulating, setSimulating] = useState(false);

  // Linking state
  const [linkCompanyId, setLinkCompanyId] = useState('');
  const [savingLink, setSavingLink] = useState(false);

  const webhookOrigin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => 'https://acesleads.vercel.app'
  );

  // Light real-time polling every 25 seconds while viewing Shared Inbox
  useEffect(() => {
    const timer = window.setInterval(() => {
      onRefreshWorkspace().catch(() => {});
    }, 25000);
    return () => window.clearInterval(timer);
  }, [onRefreshWorkspace]);

  const companyMap = useMemo(() => new Map(companies.map((c) => [c.id, c])), [companies]);
  const contactMap = useMemo(() => new Map(contacts.map((c) => [c.id, c])), [contacts]);
  const outreachMap = useMemo(() => new Map(outreachLogs.map((o) => [o.id, o])), [outreachLogs]);

  const uniqueMailboxes = useMemo(() => {
    const set = new Set<string>();
    for (const e of inboundEmails) {
      if (e.to_email) set.add(e.to_email.toLowerCase());
    }
    return Array.from(set).sort();
  }, [inboundEmails]);

  const unreadCount = useMemo(
    () => inboundEmails.filter((e) => e.status === 'unread').length,
    [inboundEmails]
  );
  const matchedCount = useMemo(
    () => inboundEmails.filter((e) => Boolean(e.company_id)).length,
    [inboundEmails]
  );

  const filteredEmails = useMemo(() => {
    const q = query.trim().toLowerCase();
    return inboundEmails.filter((e) => {
      if (filter === 'inbox' && e.status === 'archived') return false;
      if (filter === 'unread' && e.status !== 'unread') return false;
      if (filter === 'starred' && !e.starred) return false;
      if (filter === 'matched' && !e.company_id) return false;
      if (filter === 'archived' && e.status !== 'archived') return false;

      if (mailboxFilter !== 'all' && e.to_email.toLowerCase() !== mailboxFilter) {
        return false;
      }

      if (!q) return true;
      const compName = e.company_id ? companyMap.get(e.company_id)?.name || '' : '';
      return (
        e.from_email.toLowerCase().includes(q) ||
        e.from_name.toLowerCase().includes(q) ||
        e.to_email.toLowerCase().includes(q) ||
        e.subject.toLowerCase().includes(q) ||
        e.snippet.toLowerCase().includes(q) ||
        compName.toLowerCase().includes(q)
      );
    });
  }, [inboundEmails, filter, mailboxFilter, query, companyMap]);

  const selectedEmail = useMemo(() => {
    if (!selectedId) return filteredEmails[0] || null;
    return (
      filteredEmails.find((e) => e.id === selectedId) ||
      inboundEmails.find((e) => e.id === selectedId) ||
      filteredEmails[0] ||
      null
    );
  }, [selectedId, filteredEmails, inboundEmails]);

  const linkedCompany = selectedEmail?.company_id
    ? companyMap.get(selectedEmail.company_id) || null
    : null;
  const linkedContact = selectedEmail?.contact_id
    ? contactMap.get(selectedEmail.contact_id) || null
    : null;
  const linkedOutreach = selectedEmail?.outreach_log_id
    ? outreachMap.get(selectedEmail.outreach_log_id) || null
    : null;

  async function handleSelectEmail(email: InboundEmail) {
    setSelectedId(email.id);
    setMobileReading(true);
    setBodyMode('text');
    setLinkCompanyId(email.company_id || '');
    if (email.status === 'unread') {
      try {
        await onUpdateEmail(email.id, { status: 'read' });
      } catch {
        // non-blocking
      }
    }
  }

  async function copyText(key: string, value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      onToast(`Copied ${label}.`);
      window.setTimeout(() => setCopiedKey((cur) => (cur === key ? '' : cur)), 2000);
    } catch {
      onToast(`Could not copy ${label}.`, true);
    }
  }

  async function handleGenerateSecret() {
    if (!isAdmin) {
      onToast('Only workspace admins can generate or rotate the webhook secret.', true);
      return;
    }
    setGeneratingSecret(true);
    try {
      const res = await fetch('/api/mail/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'generate' }),
      });
      const json = (await res.json()) as { secret?: string; error?: string };
      if (!res.ok) throw new Error(json.error || 'Failed to generate secret');
      setRevealedSecret(json.secret || '');
      await onRefreshWorkspace();
      onToast('Generated new Cloudflare inbound webhook secret. Copy it into your Email Worker!');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to generate secret', true);
    } finally {
      setGeneratingSecret(false);
    }
  }

  async function handleSimulateInbound(e: React.FormEvent) {
    e.preventDefault();
    setSimulating(true);
    try {
      const res = await fetch('/api/mail/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from_name: simFromName.trim() || undefined,
          from_email: simFromEmail.trim() || undefined,
          to_email: simToEmail.trim() || undefined,
          subject: simSubject.trim() || undefined,
          text: simText.trim() || undefined,
          use_raw_mime: true,
        }),
      });
      const json = (await res.json()) as {
        email?: InboundEmail;
        matchedCompanyName?: string | null;
        updatedOutreachId?: string | null;
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || 'Simulation failed');
      await onRefreshWorkspace();
      if (json.email) {
        setSelectedId(json.email.id);
        setFilter('inbox');
      }
      setShowSimulator(false);
      onToast(
        json.matchedCompanyName
          ? `Test email received & auto-matched to ${json.matchedCompanyName}!`
          : 'Test email received via RFC 5322 MIME parser!'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Simulation failed', true);
    } finally {
      setSimulating(false);
    }
  }

  async function handleLinkCompany(email: InboundEmail, nextCompanyId: string) {
    setSavingLink(true);
    try {
      await onUpdateEmail(email.id, { company_id: nextCompanyId || null });
      onToast(nextCompanyId ? 'Linked email to company.' : 'Unlinked company.');
    } finally {
      setSavingLink(false);
    }
  }

  async function handleSaveSenderAsContact(email: InboundEmail) {
    const targetCompanyId = email.company_id || linkCompanyId;
    if (!targetCompanyId) {
      onToast('Select a company to link first, then save the sender as a contact.', true);
      return;
    }
    setSavingLink(true);
    try {
      const created = await onCreateContact({
        company_id: targetCompanyId,
        full_name: email.from_name || email.from_email.split('@')[0],
        role: 'Inbound Email Contact',
        email: email.from_email,
        preferred_channel: 'email',
        notes: `Added from Shared Inbox email "${email.subject}"`,
      });
      await onUpdateEmail(email.id, {
        company_id: targetCompanyId,
        contact_id: created.id,
      });
      onToast(`Saved ${created.full_name} to Contacts & linked thread.`);
    } finally {
      setSavingLink(false);
    }
  }

  const webhookUrl = `${webhookOrigin}/api/mail/inbound`;
  const curlExample = `curl -X POST "${webhookUrl}" \\\n  -H "Content-Type: application/json" \\\n  -H "x-aces-mail-secret: ${revealedSecret || '<YOUR_ACES_MAIL_SECRET>'}" \\\n  -d '{"from":"Vincent Tan <vincent@primeintellect.ai>","to":"joshua@acesintelligence.xyz","subject":"Re: Human review team","text":"Hi Joshua, thanks for reaching out! Can you share a sample?"}'`;

  return (
    <div className="stack">
      {/* Header Banner */}
      <div className="card" style={{ padding: '16px 20px' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div>
            <div className="kicker">
              <Inbox size={13} /> Shared Domain Receiving · *@acesintelligence.xyz
            </div>
            <h2 style={{ margin: '4px 0 2px', fontSize: 19, color: 'var(--ink)' }}>
              Shared Team Inbox (Cloudflare Email Routing)
            </h2>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>
              Every reply sent to any <code>*@acesintelligence.xyz</code> address lands here in
              real time, auto-matches CRM companies/outreach logs, and stays visible to the whole
              team.
            </p>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <span
              className={`pill ${settings.has_inbound_mail_secret ? 'pill-ok' : 'pill-warn'}`}
              title={
                settings.has_inbound_mail_secret
                  ? `Secret active (${settings.inbound_mail_secret_source}: ${settings.inbound_mail_secret_preview})`
                  : 'Generate a webhook secret to activate Cloudflare receiving'
              }
            >
              {settings.has_inbound_mail_secret ? (
                <>
                  <CheckCircle2 size={12} /> Webhook Ready
                </>
              ) : (
                <>
                  <KeyRound size={12} /> Secret Needed
                </>
              )}
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setShowSetup((v) => !v)}
            >
              <Wrench size={14} /> {showSetup ? 'Hide Setup' : 'Cloudflare Setup'}
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => setShowSimulator((v) => !v)}
            >
              <FlaskConical size={14} /> Test Receive Email
            </button>
          </div>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="kpi-grid-4">
        <div className="kpi-card">
          <div className="kpi-label">Unread Replies</div>
          <div className="kpi-value" style={{ color: unreadCount > 0 ? 'var(--blue)' : undefined }}>
            {unreadCount}
          </div>
          <div className="kpi-sub">Needs team review</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Total Received</div>
          <div className="kpi-value">{inboundEmails.length}</div>
          <div className="kpi-sub">All *@acesintelligence.xyz mail</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Matched to CRM</div>
          <div className="kpi-value" style={{ color: 'var(--ok)' }}>
            {matchedCount}
          </div>
          <div className="kpi-sub">Linked to company / outreach</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Active Addresses</div>
          <div className="kpi-value">{uniqueMailboxes.length}</div>
          <div className="kpi-sub">Catch-all aliases receiving mail</div>
        </div>
      </div>

      {/* Cloudflare Setup Guide Panel */}
      {showSetup && (
        <div className="card" style={{ padding: 18, borderColor: 'var(--line-2)' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-start',
              gap: 12,
              flexWrap: 'wrap',
              marginBottom: 14,
            }}
          >
            <div>
              <div className="kicker">2-Minute Free Setup · Cloudflare Email Routing</div>
              <h3 style={{ margin: '4px 0 2px', fontSize: 16, color: 'var(--ink)' }}>
                Connect <code>*@acesintelligence.xyz</code> to ACES Leads
              </h3>
              <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>
                100% free, unlimited inbound emails — zero Gmail or Google Workspace seats needed.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setShowSetup(false)}
            >
              Close Guide
            </button>
          </div>

          <div className="inbox-setup-grid">
            {/* Step 1: Webhook URL & Secret */}
            <div className="inbox-setup-box">
              <div style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--ink)', marginBottom: 8 }}>
                Step 1 · Webhook Endpoint &amp; Secret
              </div>

              <div className="field" style={{ marginBottom: 10 }}>
                <label className="label">ACES_WEBHOOK_URL</label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input className="input mono" readOnly value={webhookUrl} style={{ fontSize: 12 }} />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => copyText('url', webhookUrl, 'Webhook URL')}
                  >
                    {copiedKey === 'url' ? <Check size={14} /> : <Copy size={14} />}
                  </button>
                </div>
              </div>

              <div className="field" style={{ marginBottom: 10 }}>
                <label className="label">ACES_MAIL_SECRET</label>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <input
                    className="input mono"
                    readOnly
                    value={
                      revealedSecret ||
                      (settings.has_inbound_mail_secret
                        ? `${settings.inbound_mail_secret_preview} (${settings.inbound_mail_secret_source})`
                        : 'Not generated yet — click Generate Secret')
                    }
                    style={{ fontSize: 12, flex: 1, minWidth: 180 }}
                  />
                  {revealedSecret && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => copyText('secret', revealedSecret, 'Webhook Secret')}
                    >
                      {copiedKey === 'secret' ? <Check size={14} /> : <Copy size={14} />} Copy
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={generatingSecret || !isAdmin}
                    onClick={handleGenerateSecret}
                  >
                    <KeyRound size={13} />{' '}
                    {generatingSecret
                      ? 'Generating…'
                      : settings.has_inbound_mail_secret
                        ? 'Rotate Secret'
                        : 'Generate Secret'}
                  </button>
                </div>
                {revealedSecret && (
                  <div style={{ fontSize: 11.5, color: 'var(--ok)', marginTop: 4 }}>
                    Copy this secret into Cloudflare Worker → Settings → Variables &amp; Secrets now
                    (masked after refresh).
                  </div>
                )}
              </div>

              <ol
                style={{
                  margin: '10px 0 0',
                  paddingLeft: 18,
                  fontSize: 12.5,
                  color: 'var(--ink-2)',
                  lineHeight: 1.6,
                }}
              >
                <li>
                  Open Cloudflare Dashboard → <strong>acesintelligence.xyz</strong> →{' '}
                  <strong>Email</strong> → <strong>Email Routing</strong> → enable routing (adds MX
                  + SPF records automatically).
                </li>
                <li>
                  Go to <strong>Email Routing → Email Workers → Create</strong>, paste the worker
                  code on the right, and click <strong>Deploy</strong>.
                </li>
                <li>
                  In that Worker&apos;s <strong>Settings → Variables &amp; Secrets</strong>, add{' '}
                  <code>ACES_WEBHOOK_URL</code> and <code>ACES_MAIL_SECRET</code>.
                </li>
                <li>
                  In <strong>Email Routing → Routing Rules → Catch-All Address</strong>, set Action
                  to <strong>Send to a Worker</strong> → select your worker → Enable.
                </li>
                <li>
                  Send a real email from your personal Gmail to{' '}
                  <code>test@acesintelligence.xyz</code> — it will appear here in seconds!
                </li>
              </ol>
            </div>

            {/* Step 2: Copyable Worker Script & curl Test */}
            <div className="inbox-setup-box">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 8,
                  gap: 8,
                }}
              >
                <div style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--ink)' }}>
                  <Code2 size={14} style={{ verticalAlign: -2, marginRight: 5 }} />
                  Step 2 · Cloudflare Email Worker (<code>worker.js</code>)
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() =>
                    copyText('worker', CLOUDFLARE_WORKER_SNIPPET, 'Cloudflare Worker code')
                  }
                >
                  {copiedKey === 'worker' ? <Check size={13} /> : <Copy size={13} />} Copy Worker
                </button>
              </div>
              <pre className="inbox-code-block">{CLOUDFLARE_WORKER_SNIPPET}</pre>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginTop: 10,
                  marginBottom: 6,
                }}
              >
                <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                  Optional CLI Webhook Test (curl)
                </span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => copyText('curl', curlExample, 'curl test command')}
                >
                  {copiedKey === 'curl' ? <Check size={12} /> : <Copy size={12} />} Copy curl
                </button>
              </div>
              <pre className="inbox-code-block" style={{ maxHeight: 96 }}>
                {curlExample}
              </pre>
            </div>
          </div>
        </div>
      )}

      {/* Test Inbound Email Simulator */}
      {showSimulator && (
        <form
          className="card"
          style={{ padding: 18, borderColor: 'var(--blue)', background: 'var(--blue-tint)' }}
          onSubmit={handleSimulateInbound}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 12,
              gap: 8,
            }}
          >
            <div>
              <div className="kicker">Live Pipeline Test</div>
              <h3 style={{ margin: '2px 0 0', fontSize: 15, color: 'var(--ink)' }}>
                Simulate an Inbound Email to <code>*@acesintelligence.xyz</code>
              </h3>
              <p className="muted" style={{ margin: '2px 0 0', fontSize: 12.5 }}>
                Runs a real RFC 5322 multipart MIME email through the exact same parser, CRM
                contact/company matcher, and Outreach reply-sync used by Cloudflare. Leave fields
                blank to auto-pick a CRM contact!
              </p>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setShowSimulator(false)}
            >
              Cancel
            </button>
          </div>

          <div className="form-grid-3" style={{ marginBottom: 10 }}>
            <div className="field">
              <label className="label">From Name (optional)</label>
              <input
                className="input"
                placeholder="Auto-pick CRM contact or Vincent Tan"
                value={simFromName}
                onChange={(e) => setSimFromName(e.target.value)}
              />
            </div>
            <div className="field">
              <label className="label">From Email (optional)</label>
              <input
                className="input"
                placeholder="Auto-pick CRM contact email"
                value={simFromEmail}
                onChange={(e) => setSimFromEmail(e.target.value)}
              />
            </div>
            <div className="field">
              <label className="label">To (*@acesintelligence.xyz)</label>
              <input
                className="input"
                placeholder="joshua@acesintelligence.xyz"
                value={simToEmail}
                onChange={(e) => setSimToEmail(e.target.value)}
              />
            </div>
          </div>

          <div className="field" style={{ marginBottom: 10 }}>
            <label className="label">Subject (optional)</label>
            <input
              className="input"
              placeholder="Re: Human review team for upcoming eval batch"
              value={simSubject}
              onChange={(e) => setSimSubject(e.target.value)}
            />
          </div>

          <div className="field" style={{ marginBottom: 12 }}>
            <label className="label">Message Body (optional)</label>
            <textarea
              className="textarea"
              rows={3}
              placeholder="Leave blank for a realistic sample client reply…"
              value={simText}
              onChange={(e) => setSimText(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setShowSimulator(false)}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={simulating}>
              <FlaskConical size={14} />{' '}
              {simulating ? 'Receiving & Parsing…' : 'Receive Test Email Now'}
            </button>
          </div>
        </form>
      )}

      {/* Filter Toolbar */}
      <div className="filter-bar">
        <div className="segmented">
          {(
            [
              ['inbox', `Inbox (${inboundEmails.filter((e) => e.status !== 'archived').length})`],
              ['unread', `Unread (${unreadCount})`],
              ['matched', `CRM Matched (${matchedCount})`],
              ['starred', 'Starred'],
              ['archived', 'Archived'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`seg-btn ${filter === key ? 'active' : ''}`}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', flex: 1, justifyContent: 'flex-end' }}>
          {uniqueMailboxes.length > 0 && (
            <select
              className="select"
              style={{ width: 'auto', minWidth: 185 }}
              value={mailboxFilter}
              onChange={(e) => setMailboxFilter(e.target.value)}
            >
              <option value="all">All *@acesintelligence.xyz</option>
              {uniqueMailboxes.map((addr) => (
                <option key={addr} value={addr}>
                  {addr}
                </option>
              ))}
            </select>
          )}
          <div className="search-input-wrap" style={{ minWidth: 220, flex: '0 1 280px' }}>
            <Search size={14} className="search-icon" />
            <input
              className="input search-input"
              placeholder="Search sender, subject, company…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => onRefreshWorkspace()}
            title="Check for new inbound emails"
          >
            <RefreshCw size={14} /> Check Mail
          </button>
        </div>
      </div>

      {/* Main Split Inbox */}
      <div className={`card inbox-split ${mobileReading ? 'mobile-reading' : ''}`}>
        {/* Left Pane: Thread List */}
        <div className="inbox-list-pane">
          {filteredEmails.length === 0 ? (
            <div style={{ padding: '42px 20px', textAlign: 'center' }}>
              <Mail size={28} style={{ color: 'var(--muted-2)', marginBottom: 8 }} />
              <div style={{ fontWeight: 700, color: 'var(--ink)', marginBottom: 4 }}>
                No emails in this view yet
              </div>
              <p className="muted" style={{ fontSize: 12.5, margin: '0 auto 14px', maxWidth: 280 }}>
                Click <strong>Test Receive Email</strong> to verify the inbox immediately, or
                connect Cloudflare Email Routing to receive live <code>*@acesintelligence.xyz</code>{' '}
                mail.
              </p>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setShowSimulator(true)}
              >
                <FlaskConical size={13} /> Send Test Email
              </button>
            </div>
          ) : (
            filteredEmails.map((email) => {
              const isSelected = selectedEmail?.id === email.id;
              const isUnread = email.status === 'unread';
              const comp = email.company_id ? companyMap.get(email.company_id) : null;
              return (
                <button
                  key={email.id}
                  type="button"
                  className={`inbox-row ${isSelected ? 'selected' : ''} ${isUnread ? 'unread' : ''}`}
                  onClick={() => handleSelectEmail(email)}
                >
                  <div className="inbox-row-top">
                    <span className="inbox-sender">
                      {isUnread && <span className="inbox-unread-dot" />}
                      {email.from_name || email.from_email}
                    </span>
                    <span className="mono" style={{ fontSize: 11, color: 'var(--muted-2)', flexShrink: 0 }}>
                      {formatRelativeDate(email.received_at)}
                    </span>
                  </div>
                  <div className="inbox-subject">{email.subject || '(No Subject)'}</div>
                  <div className="inbox-snippet">{email.snippet || 'No message body'}</div>
                  <div className="inbox-row-meta">
                    <span className="pill" style={{ fontSize: 10.5, padding: '1px 7px' }}>
                      to: {email.to_email}
                    </span>
                    {comp && (
                      <span className="pill pill-blue" style={{ fontSize: 10.5, padding: '1px 7px' }}>
                        <Building2 size={10} /> {comp.name}
                      </span>
                    )}
                    {email.source === 'test_simulator' && (
                      <span className="pill pill-warn" style={{ fontSize: 10, padding: '1px 6px' }}>
                        Test
                      </span>
                    )}
                    {email.starred && (
                      <Star size={12} fill="#eab308" color="#eab308" style={{ marginLeft: 'auto' }} />
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Right Pane: Email Reader */}
        <div className="inbox-reader-pane">
          {!selectedEmail ? (
            <div style={{ padding: 48, textAlign: 'center', color: 'var(--muted)' }}>
              Select an email on the left to read it and link or reply.
            </div>
          ) : (
            <>
              {/* Reader Action Toolbar */}
              <div className="inbox-reader-toolbar">
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm inbox-mobile-back"
                    onClick={() => setMobileReading(false)}
                  >
                    <ArrowLeft size={14} /> Inbox
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => onOpenReplyComposer(selectedEmail)}
                  >
                    <Reply size={14} /> Draft Reply (Joshua&apos;s Voice)
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() =>
                      onUpdateEmail(selectedEmail.id, {
                        status:
                          selectedEmail.status === 'unread' ? 'read' : ('unread' as InboundEmailStatus),
                      })
                    }
                  >
                    {selectedEmail.status === 'unread' ? (
                      <>
                        <MailOpen size={14} /> Mark Read
                      </>
                    ) : (
                      <>
                        <Mail size={14} /> Mark Unread
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() =>
                      onUpdateEmail(selectedEmail.id, { starred: !selectedEmail.starred })
                    }
                    title={selectedEmail.starred ? 'Unstar' : 'Star'}
                  >
                    <Star
                      size={14}
                      fill={selectedEmail.starred ? '#eab308' : 'none'}
                      color={selectedEmail.starred ? '#eab308' : 'currentColor'}
                    />
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() =>
                      onUpdateEmail(selectedEmail.id, {
                        status: selectedEmail.status === 'archived' ? 'read' : 'archived',
                      })
                    }
                  >
                    <Archive size={14} />{' '}
                    {selectedEmail.status === 'archived' ? 'Unarchive' : 'Archive'}
                  </button>
                </div>

                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <select
                    className="select"
                    style={{ width: 'auto', fontSize: 12, padding: '5px 10px' }}
                    value={selectedEmail.assigned_to || ''}
                    onChange={(e) =>
                      onUpdateEmail(selectedEmail.id, { assigned_to: e.target.value || null })
                    }
                    title="Assign email to team member"
                  >
                    <option value="">Unassigned</option>
                    {team
                      .filter((m) => m.active)
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          Owner: {m.full_name}
                        </option>
                      ))}
                  </select>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ color: 'var(--danger)' }}
                    onClick={async () => {
                      if (!window.confirm('Delete this inbound email permanently?')) return;
                      await onDeleteEmail(selectedEmail.id);
                      setSelectedId(null);
                      setMobileReading(false);
                    }}
                    title="Delete email"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>

              {/* Email Header Metadata */}
              <div className="inbox-reader-header">
                <h3 style={{ margin: '0 0 10px', fontSize: 18, color: 'var(--ink)', lineHeight: 1.3 }}>
                  {selectedEmail.subject || '(No Subject)'}
                </h3>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    gap: 12,
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ display: 'flex', gap: 10, alignItems: 'center', minWidth: 0 }}>
                    <span className="avatar" style={{ flexShrink: 0 }}>
                      {(selectedEmail.from_name || selectedEmail.from_email)
                        .slice(0, 2)
                        .toUpperCase()}
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, color: 'var(--ink)', fontSize: 14 }}>
                        {selectedEmail.from_name || selectedEmail.from_email}{' '}
                        {selectedEmail.from_name && (
                          <span className="mono muted" style={{ fontWeight: 400, fontSize: 12 }}>
                            &lt;{selectedEmail.from_email}&gt;
                          </span>
                        )}
                      </div>
                      <div className="muted" style={{ fontSize: 12 }}>
                        To: <strong style={{ color: 'var(--ink-2)' }}>{selectedEmail.to_email}</strong>
                        {selectedEmail.cc.length > 0 && ` · CC: ${selectedEmail.cc.join(', ')}`}
                        {selectedEmail.reply_to &&
                          selectedEmail.reply_to !== selectedEmail.from_email &&
                          ` · Reply-To: ${selectedEmail.reply_to}`}
                      </div>
                    </div>
                  </div>
                  <div className="mono muted" style={{ fontSize: 11.5 }}>
                    {new Date(selectedEmail.received_at).toLocaleString()}
                  </div>
                </div>
              </div>

              {/* CRM Match & Linking Bar */}
              <div className="inbox-crm-bar">
                {linkedCompany ? (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      flexWrap: 'wrap',
                      width: '100%',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span className="pill pill-ok">
                        <Sparkles size={11} /> CRM Matched
                      </span>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => onOpenCompany(linkedCompany.id)}
                      >
                        <Building2 size={13} /> {linkedCompany.name}
                      </button>
                      {linkedContact && (
                        <span className="muted" style={{ fontSize: 12.5 }}>
                          Contact: <strong>{linkedContact.full_name}</strong>
                          {linkedContact.role ? ` (${linkedContact.role})` : ''}
                        </span>
                      )}
                      {linkedOutreach && (
                        <span className="pill pill-blue" style={{ fontSize: 11 }}>
                          Outreach marked Replied
                        </span>
                      )}
                    </div>
                    {!linkedContact && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={savingLink}
                        onClick={() => handleSaveSenderAsContact(selectedEmail)}
                      >
                        <UserPlus size={13} /> Save Sender to Contacts
                      </button>
                    )}
                  </div>
                ) : (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      flexWrap: 'wrap',
                      width: '100%',
                    }}
                  >
                    <span className="muted" style={{ fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <Link2 size={13} /> Not linked to a CRM company yet:
                    </span>
                    <select
                      className="select"
                      style={{ width: 'auto', minWidth: 200, fontSize: 12.5, padding: '5px 10px' }}
                      value={linkCompanyId}
                      onChange={(e) => setLinkCompanyId(e.target.value)}
                    >
                      <option value="">Select company to link…</option>
                      {companies.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={!linkCompanyId || savingLink}
                      onClick={() => handleLinkCompany(selectedEmail, linkCompanyId)}
                    >
                      Link Company
                    </button>
                    {linkCompanyId && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={savingLink}
                        onClick={() => handleSaveSenderAsContact(selectedEmail)}
                      >
                        <UserPlus size={13} /> Link &amp; Save Contact
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Attachments */}
              {selectedEmail.attachments.length > 0 && (
                <div
                  style={{
                    padding: '10px 18px',
                    borderBottom: '1px solid var(--line)',
                    display: 'flex',
                    gap: 8,
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    background: '#fafbfe',
                  }}
                >
                  <Paperclip size={13} className="muted" />
                  {selectedEmail.attachments.map((att, idx) => (
                    <span key={`${att.filename}-${idx}`} className="pill" style={{ fontSize: 11.5 }}>
                      {att.filename} ({formatBytes(att.size)})
                    </span>
                  ))}
                </div>
              )}

              {/* Plain Text / HTML View Switcher */}
              {selectedEmail.html_body && (
                <div
                  style={{
                    padding: '8px 18px',
                    borderBottom: '1px solid var(--line)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    background: '#fcfdff',
                  }}
                >
                  <span className="muted" style={{ fontSize: 11.5 }}>
                    Message Format
                  </span>
                  <div className="segmented">
                    <button
                      type="button"
                      className={`seg-btn ${bodyMode === 'text' ? 'active' : ''}`}
                      onClick={() => setBodyMode('text')}
                    >
                      Plain Text
                    </button>
                    <button
                      type="button"
                      className={`seg-btn ${bodyMode === 'html' ? 'active' : ''}`}
                      onClick={() => setBodyMode('html')}
                    >
                      Sandboxed HTML
                    </button>
                  </div>
                </div>
              )}

              {/* Message Body */}
              <div className="inbox-reader-body">
                {bodyMode === 'html' && selectedEmail.html_body ? (
                  <iframe
                    title="Sandboxed HTML email preview"
                    sandbox=""
                    srcDoc={selectedEmail.html_body}
                    style={{
                      width: '100%',
                      minHeight: 360,
                      border: '1px solid var(--line)',
                      borderRadius: 10,
                      background: '#fff',
                    }}
                  />
                ) : (
                  <div className="inbox-plain-body">
                    {selectedEmail.text_body || '(Empty message body)'}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
