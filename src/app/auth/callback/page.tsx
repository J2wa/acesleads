'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getSupabaseBrowser } from '@/lib/supabase';

export default function AuthCallbackPage() {
  const router = useRouter();
  const [status, setStatus] = useState('Completing Google sign-in…');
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

      setStatus('Verifying ACES domain & invite list…');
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
      router.replace('/');
      router.refresh();
    }

    finish();
    return () => {
      mounted = false;
    };
  }, [router]);

  return (
    <main
      style={{
        minHeight: '100dvh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        background: 'var(--paper)',
      }}
    >
      <div className="card card-pad" style={{ maxWidth: 440, width: '100%', textAlign: 'center' }}>
        <img
          src="/logo.svg"
          alt="ACES Intelligence"
          style={{ width: 52, height: 40, margin: '0 auto 14px', objectFit: 'contain' }}
        />
        <h1 style={{ margin: '0 0 8px', fontSize: 20, color: 'var(--ink)' }}>
          {error ? 'Sign-in blocked' : status}
        </h1>
        {error ? (
          <>
            <p style={{ color: 'var(--danger)', fontSize: 13.5, marginBottom: 18 }}>{error}</p>
            <button className="btn btn-primary" onClick={() => router.replace('/login')}>
              Back to Login
            </button>
          </>
        ) : (
          <p style={{ color: 'var(--muted)', fontSize: 13.5 }}>
            Redirecting you into ACES Leads…
          </p>
        )}
      </div>
    </main>
  );
}
