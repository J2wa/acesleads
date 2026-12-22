import { getSupabaseAdmin, hasSupabaseServiceRole } from './supabase';

export function inquiryDb() {
  const client = hasSupabaseServiceRole() && getSupabaseAdmin();
  if (!client) throw new Error('Inquiry storage unavailable');
  return client;
}

export async function deliverEmail(id: string, force = false) {
  const client = inquiryDb();
  const { data, error } = await client.rpc('claim_inquiry_email', { inquiry_id: id, force_retry: force });
  if (error) throw error;
  const row = data?.[0];
  if (!row) return;
  const apiKey = process.env.RESEND_API_KEY || process.env.connect_RESEND_API_KEY;
  const domain = process.env.RESEND_EMAIL_DOMAIN || process.env.connect_RESEND_EMAIL_DOMAIN;
  const from = process.env.RESEND_FROM_EMAIL || (domain && `ACES Intelligence <forms@${domain}>`);
  const to = process.env.INQUIRY_RECIPIENT_EMAIL || 'partners@acesintelligence.xyz';
  const copy = 'acesintelligenceph@gmail.com';
  let providerId: string | null = null;
  let failure = 'Missing notification configuration';
  const relay = process.env.INQUIRY_NOTIFICATION_SECRET;
  if (relay || (apiKey && from)) {
    try {
      const endpoint = relay ? 'https://acesintelligence.xyz/api/inquiry-notification' : 'https://api.resend.com/emails';
      const response = await fetch(endpoint, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(relay ? 15000 : 8000),
        headers: {
          Authorization: `Bearer ${relay || apiKey}`, 'Content-Type': 'application/json',
          'Idempotency-Key': `aces/${row.submission_id}`,
        },
        body: JSON.stringify({
          ...(relay ? {} : { from, to: [to], ...(to.toLowerCase() === copy ? {} : { bcc: [copy] }) }),
          reply_to: row.contact_email,
          subject: `New ACES inquiry — ${row.service_code} (${row.source_site})`,
          text: [row.payload.name, row.contact_email, row.payload.companyName,
            row.payload.industry, row.payload.facebookUrl, row.payload.instagramUrl,
            row.payload.notes, `Consent recorded at ${row.consent_recorded_at}`].filter(Boolean).join('\n'),
        }),
      });
      failure = `Notification failed (HTTP ${response.status})`;
      if (response.ok) {
        const result = await response.json();
        if (typeof result.id === 'string' && result.id) providerId = result.id;
        else failure = 'Missing provider receipt';
      }
    } catch { failure = 'Notification connection or receipt error'; }
  }
  const now = Date.now();
  const delay = 60000 * Math.min(60, 2 ** Math.max(0, row.attempts - 2));
  const saved = await client.from('inbound_inquiries').update({
    email_status: providerId ? 'sent' : 'failed', email_provider_id: providerId,
    last_error: providerId ? null : failure, updated_at: new Date(now).toISOString(),
    next_retry_at: providerId ? null : new Date(now + delay).toISOString(),
  }).eq('id', id).eq('email_status', 'sending').eq('attempts', row.attempts);
  if (saved.error) throw saved.error;
}

export async function retryInquiries(id?: string) {
  const client = inquiryDb();
  const query = client.from('inbound_inquiries').select('id,crm_status,payload')
    .not('next_retry_at', 'is', null).order('next_retry_at').limit(10);
  const { data, error } = await (id ? query.eq('id', id) : query.lte('next_retry_at', new Date().toISOString()));
  if (error) throw error;
  const results = await Promise.allSettled((data || []).map(async row => {
    if (row.crm_status !== 'synced') {
      const capture = await client.rpc('capture_inquiry', { p: row.payload });
      if (capture.error) throw capture.error;
      if (!capture.data?.ok || !capture.data.emailQueued) return;
    }
    await deliverEmail(row.id, !!id);
  }));
  if (results.some(result => result.status === 'rejected')) throw new Error('Retry storage unavailable');
  return { checked: results.length };
}
