'use client';

import { useEffect, useState } from 'react';

type Delivery = {
  id: string; submission_id: string; source_site: string; service_code: string;
  crm_status: string; email_status: string; last_error: string | null;
  created_at: string; attempts: number; next_retry_at: string;
};

export default function InquiryDeliveries({ admin }: { admin: boolean }) {
  const [queue, setQueue] = useState<{ items: Delivery[]; count: number; age: number }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function refresh(id?: string) {
    try {
      if (id) {
        setBusy(true);
        const result = await fetch('/api/inquiries', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }),
        });
        if (!result.ok) throw new Error();
      }
      const response = await fetch('/api/inquiries', { cache: 'no-store' });
      if (!response.ok) throw new Error();
      const { items, count } = await response.json();
      const age = items.length ? Math.max(0, Math.floor((Date.now() - Date.parse(items[0].created_at)) / 60000)) : 0;
      setQueue({ items, count, age });
      setError('');
    } catch { setError(id ? 'Could not confirm retry.' : 'Delivery status unavailable.'); }
    finally { setBusy(false); }
  }

  useEffect(() => {
    const first = setTimeout(() => void refresh(), 0);
    const timer = setInterval(() => void refresh(), 30000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, []);

  return <section className="card" style={{ marginBottom: 16 }}>
    <div className="card-head">
      <h3 className="card-title">Inquiry deliveries</h3>
      <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => refresh()}>Refresh</button>
    </div>
    <div className="card-pad" aria-live="polite">
      {error && <p role="alert">{error}</p>}
      {queue && <strong>{queue.count ? `${queue.count} unresolved · Oldest open for ${queue.age} min` : 'All inquiries delivered'}</strong>}
      {queue && queue.count > queue.items.length && <p>Showing the oldest {queue.items.length}.</p>}
      {queue?.items.map(item => <details key={item.id} style={{ paddingBlock: 8, overflowWrap: 'anywhere' }}>
        <summary>{item.source_site} · {item.service_code} · CRM {item.crm_status} · Email {item.email_status}</summary>
        <p>{item.submission_id} · {item.attempts} attempts · Next check {new Date(item.next_retry_at).toLocaleString()}</p>
        {item.last_error && <p>{item.last_error}</p>}
        {admin && <button className="btn btn-secondary btn-sm" disabled={busy}
          onClick={() => refresh(item.id)}>Retry delivery</button>}
      </details>)}
    </div>
  </section>;
}
