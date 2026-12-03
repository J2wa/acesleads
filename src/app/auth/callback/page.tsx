'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import AcesLoader, { InteractiveAcesLogo } from '@/components/AcesLoader';
import { getSupabaseBrowser } from '@/lib/supabase';

export default function AuthCallbackPage() {
  const router = useRouter();
  const [status, setStatus] = useState('Completing Google sign-in…');
  const [progress, setProgress] = useState(22);
  const [error, setError] = useState('');

  useEffect(() => {
    let mounted = true;
    async function finish() {
      const sb = getSupabaseBrowser();
      if (!sb) {
        if (mounted) setError('Supabase client is not configured.');
        return;
      }

      const { data, error: sessionErr } = await sb.auth.getSession();
      if (sessionErr || !data.session?.access_token) {
        if (mounted) {
          setError(sessionErr?.message || 'No active Google OAuth session found.');
        }
        return;
      }

      if (mounted) {
        setStatus('Verifying ACES domain & invite list…');
        setProgress(62);
      }

      const res = await fetch('/api/auth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ access_token: data.session.access_token }),
      });
      const json = await res.json();
      if (!res.ok) {
        if (mounted) setError(json.error || 'Access denied.');
        return;
      }

      if (mounted) {
        setStatus('Opening ACES Leads workspace…');
        setProgress(100);
      }
      router.replace('/');
      router.refresh();
    }

    finish();
    return () => {
      mounted = false;
    };
  }, [router]);

  if (!error) {
    return (
      <AcesLoader
        variant="fullscreen"
        title={status}
        subtitle="Redirecting you securely into ACES Leads…"
        progress={progress}
      />
    );
  }

  return (
    <main className="aces-loader-fullscreen">
      <div className="aces-loader-panel">
        <InteractiveAcesLogo size={88} animate={false} />
        <h1 style={{ margin: '0 0 6px', fontSize: 20, color: 'var(--ink)' }}>
          Sign-in blocked
        </h1>
        <p style={{ color: 'var(--danger)', fontSize: 13.5, margin: '0 0 14px' }}>{error}</p>
        <button type="button" className="btn btn-primary" onClick={() => router.replace('/login')}>
          Back to Login
        </button>
      </div>
    </main>
  );
}
