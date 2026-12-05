'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, ArrowUpRight, Lock, Mail, Play, ShieldCheck } from 'lucide-react';
import AcesLoader, { InteractiveAcesLogo } from '@/components/AcesLoader';
import { getSupabaseBrowser } from '@/lib/supabase';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [allowedDomain, setAllowedDomain] = useState('acesintelligence.xyz');
  const [googleAuthEnabled, setGoogleAuthEnabled] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/me')
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        if (data.user) {
          router.replace('/');
          return;
        }
        if (data.allowedDomain) setAllowedDomain(data.allowedDomain);
        setGoogleAuthEnabled(Boolean(data.googleAuthEnabled));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [router]);

  async function handleEmailLogin(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not sign in.');
        return;
      }
      router.replace('/');
      router.refresh();
    } catch {
      setError('Network error while signing in. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleLogin() {
    setError('');
    setInfo('');
    const sb = getSupabaseBrowser();
    if (!sb || !googleAuthEnabled) {
      setInfo(
        'Google Sign-In activates automatically once NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, and Google provider are configured in Supabase Auth. You can sign in right now with your @acesintelligence.xyz email.'
      );
      return;
    }
    setGoogleLoading(true);
    try {
      const redirectTo = `${window.location.origin}/auth/callback`;
      const { error: oauthError } = await sb.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo,
          queryParams: {
            hd: allowedDomain,
            prompt: 'select_account',
          },
        },
      });
      if (oauthError) {
        setError(oauthError.message);
        setGoogleLoading(false);
      }
    } catch {
      setError('Failed to start Google sign-in.');
      setGoogleLoading(false);
    }
  }

  return (
    <div className="login-shell">
      <div className="login-bloom-1" aria-hidden="true" />
      <div className="login-bloom-2" aria-hidden="true" />

      {/* Left editorial showcase matching acesintelligence.xyz */}
      <section className="login-editorial">
        <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
          <div className="aces-brand">
            <InteractiveAcesLogo size={46} animate={false} />
            <a href="https://acesintelligence.xyz" target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>
              ACES<br />INTELLIGENCE
              <span className="aces-brand-sub">LEADS WORKSPACE</span>
            </a>
          </div>
          <a
            href="https://acesintelligence.xyz"
            target="_blank"
            rel="noreferrer"
            className="btn btn-ghost btn-sm"
          >
            acesintelligence.xyz <ArrowUpRight size={14} />
          </a>
        </header>

        <div className="login-hero-copy">
          <p className="kicker">
            <span className="kicker-muted">01 /</span> ACES ECOSYSTEM · PRIVATE LEAD OPERATIONS
          </p>
          <h1 className="login-h1">
            Human expertise.<br />
            <span className="serif">Sharper pipeline.</span>
          </h1>
          <p className="login-lede">
            Built for the ACES Intelligence team to answer three questions every morning: which
            companies to contact, who owns each opportunity, and what happens next.
          </p>

          <div className="login-demo-actions">
            <Link id="login-hero-demo-btn" href="/demo" className="btn btn-primary">
              <Play size={14} /> Try Interactive Leads Demo
            </Link>
            <a
              href="https://business.acesintelligence.xyz/?solution=AI+Lead+%26+CRM+System#contact"
              className="btn btn-secondary"
            >
              Request Custom CRM <ArrowUpRight size={14} />
            </a>
          </div>

          {/* Illustrative Pipeline Console echoing acesintelligence.xyz review console */}
          <div className="login-console" aria-hidden="true">
            <div className="login-console-bar">
              <div className="console-dots">
                <i />
                <i />
                <i />
              </div>
              <span className="mono" style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                leads.acesintelligence.xyz / daily-queue
              </span>
              <span className="pill pill-ok" style={{ fontSize: 10.5 }}>
                Invite-only
              </span>
            </div>
            <div className="login-console-body">
              <div className="console-row">
                <div>
                  <strong>VoxSEA Labs — Tagalog Speech 50-Sample Pilot</strong>
                  <span>Proposal / Pilot · Owner: Maya · Send revised SOW today</span>
                </div>
                <span className="pill pill-blue mono">$48,000</span>
              </div>
              <div className="console-row">
                <div>
                  <strong>MedSight Diagnostics AI — Clinical VLM Safety RLHF</strong>
                  <span>In discussion · Owner: Carlo · Share PT reviewer credentials</span>
                </div>
                <span className="pill pill-warn">Due today</span>
              </div>
              <div className="console-row">
                <div>
                  <strong>LexBridge Legal Ops — Contract Triage AI Agent</strong>
                  <span>Qualified · Gemini outreach + web scrape ready</span>
                </div>
                <span className="pill pill-ok">High fit</span>
              </div>
            </div>
          </div>
        </div>

        <footer className="login-foot">
          <span>© 2026 ACES Intelligence · Philippines · Working globally</span>
          <span className="mono" style={{ fontSize: 11 }}>
            01 ANNOTATION · 02 MODEL EVAL · 03 BUSINESS SYSTEMS · 04 AI AGENTS
          </span>
        </footer>
      </section>

      {/* Right Sign-In Card */}
      <section className="login-panel-wrap">
        <div className="login-card">
          <p className="kicker">
            <ShieldCheck size={14} /> PRIVATE TEAM ACCESS
          </p>
          <h2>Sign in to ACES Leads</h2>
          <p className="login-card-sub">
            Use your <strong className="mono">@{allowedDomain}</strong> work email or an
            admin-invited account.
          </p>

          {error && (
            <div className="banner banner-danger" style={{ marginBottom: 16 }} role="alert">
              <span>{error}</span>
            </div>
          )}

          {info && (
            <div className="banner" style={{ marginBottom: 16 }}>
              <span>{info}</span>
            </div>
          )}

          <form onSubmit={handleEmailLogin} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="field">
              <label htmlFor="login-email">Work email</label>
              <div style={{ position: 'relative' }}>
                <Mail
                  size={15}
                  style={{
                    position: 'absolute',
                    left: 12,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--muted-2)',
                  }}
                />
                <input
                  id="login-email"
                  type="email"
                  required
                  autoComplete="email"
                  className="input"
                  style={{ paddingLeft: 36 }}
                  placeholder={`name@${allowedDomain}`}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="login-password">Access password</label>
              <div style={{ position: 'relative' }}>
                <Lock
                  size={15}
                  style={{
                    position: 'absolute',
                    left: 12,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--muted-2)',
                  }}
                />
                <input
                  id="login-password"
                  type="password"
                  required
                  autoComplete="current-password"
                  className="input"
                  style={{ paddingLeft: 36 }}
                  placeholder="Enter team access password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
            </div>

            <button
              id="login-submit-btn"
              type="submit"
              className="btn btn-primary btn-lg"
              disabled={loading}
              style={{ width: '100%', marginTop: 4 }}
            >
              {loading ? 'Verifying access…' : 'Sign in with Email'}
            </button>
          </form>

          <div className="login-divider">or</div>

          <button
            id="login-google-btn"
            type="button"
            className="btn btn-secondary btn-lg"
            disabled={googleLoading}
            onClick={handleGoogleLogin}
            style={{ width: '100%' }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.94H1.3v3.09A12 12 0 0 0 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.29 14.3A7.2 7.2 0 0 1 4.91 12c0-.8.14-1.57.38-2.3V6.61H1.3A12 12 0 0 0 0 12c0 1.94.46 3.78 1.3 5.39l3.99-3.09Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.43-3.43C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.69 1.3 6.61l3.99 3.09C6.23 6.87 8.88 4.76 12 4.76Z"
              />
            </svg>
            {googleLoading ? 'Redirecting to Google…' : 'Continue with Google'}
          </button>

          {(loading || googleLoading) && (
            <div style={{ marginTop: 14 }}>
              <AcesLoader
                variant="compact"
                title={
                  googleLoading
                    ? 'Connecting to Google Sign-In…'
                    : 'Verifying ACES workspace access…'
                }
                estimatedMs={2600}
                steps={
                  googleLoading
                    ? ['Preparing secure Google OAuth redirect…', 'Opening Google authentication…']
                    : ['Checking @acesintelligence.xyz domain & invite list…', 'Creating encrypted workspace session…']
                }
              />
            </div>
          )}

          <div
            style={{
              marginTop: 20,
              paddingTop: 16,
              borderTop: '1px solid var(--line)',
              fontSize: 12,
              color: 'var(--muted)',
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            }}
          >
            <div>
              All <span className="mono">@{allowedDomain}</span> domain emails are automatically
              authorized.
            </div>
            <div>
              Need external collaborator access? Ask an ACES Admin to add your email in{' '}
              <strong>Access &amp; Roles</strong>.
            </div>
          </div>

          <div className="login-demo-callout">
            <div>
              <strong>Visiting for a Leads System demo?</strong>
              <span>No login required — explore our sample pipeline, AI drafts &amp; follow-up queue.</span>
            </div>
            <Link id="login-card-demo-btn" href="/demo" className="btn btn-primary btn-sm">
              Open Demo <ArrowRight size={13} />
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
