'use client';

import Partnerships from './Partnerships';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

interface Conversation {
  openInMail: string;
  messages: {
    id: string;
    subject: string;
    receivedAt: string;
    text: string;
    attachments: { id: string; name: string }[];
  }[];
}

export default function DealEmail({ dealId, title, children, projects, email, partnerships }: { projects:boolean;email:boolean;partnerships:boolean; dealId: string; title: string; children: ReactNode }) {
  const [panel,setPanel] = useState<'mail'|'projects'|null>(null);
  const [open, setOpen] = useState(false);
  const [thread, setThread] = useState<Conversation | null>(null);
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);

  const clearThread = useCallback(() => {
    active.current?.abort();
    active.current = null;
    setThread(null);
    setOpen(false);
    setBusy(false);
  }, []);

  const clearAll = useCallback(() => {
    setPanel(null);
    clearThread();
  }, [clearThread]);

  useEffect(() => {
    window.addEventListener('pagehide', clearAll);
    window.addEventListener('blur', clearThread);
    document.addEventListener('visibilitychange', clearThread);
    return () => {
      active.current?.abort();
      window.removeEventListener('pagehide', clearAll);
      window.removeEventListener('blur', clearThread);
      document.removeEventListener('visibilitychange', clearThread);
    };
  }, [clearAll, clearThread]);

  async function read(file?: { id: string; name: string }) {
    clearAll();
    setOpen(true);
    setBusy(true);
    const controller = new AbortController();
    active.current = controller;
    try {
      const path = '/api/opportunities/' + encodeURIComponent(dealId) + '/email';
      const response = await fetch(path + (file ? '?attachmentId=' + encodeURIComponent(file.id) : ''), {
        cache: 'no-store', signal: controller.signal, redirect: 'error',
      });
      if (!response.ok) return;
      if (!file) {
        const data = await response.json();
        if (!controller.signal.aborted) setThread(data);
        return;
      }
      const bytes = await response.blob();
      if (controller.signal.aborted) return;
      const link = document.createElement('a');
      link.href = URL.createObjectURL(bytes);
      link.download = file.name;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      setOpen(false);
    } catch {
      // All denials and network errors clear the previous view.
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return (
    <section style={{ minWidth: 0, width: '100%' }}>
      <div className="tabs" aria-label={title} role="group">
        <button type="button" aria-pressed={!open && !panel} className={'tab-btn' + (!open && !panel ? ' active' : '')}
          onClick={() => clearAll()}>Details</button>
        {email && <button type="button" aria-pressed={open} className={'tab-btn' + (open ? ' active' : '')}
          onClick={() => void read()}>Email</button>}
        {(['mail','projects'] as const).map(p => (p==='mail' ? partnerships : projects) &&
          <button key={p} type="button" className={'tab-btn'+(panel===p?' active':'')} aria-pressed={panel===p}
            onClick={()=>{clearThread();setPanel(p);}}>{p==='mail'?'Partnerships':'Workzone'}</button>)}
      </div>
      {panel ? <Partnerships key={panel} dealId={dealId} panel={panel} canDraft={partnerships} onClose={() => clearAll()} /> : !open ? children : (
        <div style={{ padding: 16, overflowWrap: 'anywhere' }} aria-busy={busy}>
          <strong>{title}</strong>
          {busy ? <p role="status">Checking access…</p> : !thread ? (
            <p role="status">Email unavailable. <button type="button" className="btn btn-ghost btn-sm"
              onClick={() => void read()}>Try again</button></p>
          ) : (
            <>
              <div className="row-between" style={{ gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
                <strong>Partnerships · Read only</strong>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  {partnerships && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => {
                        clearThread();
                        setPanel('mail');
                      }}
                    >
                      Reply in Partnerships
                    </button>
                  )}
                  <a href={thread.openInMail} target="_blank" rel="noopener noreferrer">Open in Mail ↗</a>
                </div>
              </div>
              {thread.messages.map(message => (
                <article key={message.id} style={{ borderTop: '1px solid var(--line)', marginTop: 12 }}>
                  <h4>{message.subject}</h4>
                  <time dateTime={message.receivedAt}>{new Date(message.receivedAt).toLocaleString()}</time>
                  <p style={{ whiteSpace: 'pre-wrap' }}>{message.text || 'Open in Mail to view formatted content.'}</p>
                  {message.attachments.map(file => (
                    <button key={file.id} type="button" className="btn btn-ghost btn-sm"
                      onClick={() => void read(file)}>Download {file.name}</button>
                  ))}
                </article>
              ))}
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void read()}>Refresh</button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
