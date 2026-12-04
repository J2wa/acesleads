/**
 * ACES Leads — Cloudflare Email Worker (Inbound Receiver for *@acesintelligence.xyz)
 *
 * Setup (takes ~2 minutes in Cloudflare Dashboard — zero npm install required):
 * 1. Cloudflare Dashboard -> acesintelligence.xyz -> Email -> Email Routing -> Enable
 * 2. Email -> Email Routing -> Email Workers -> Create Worker -> Paste this file
 * 3. Worker Settings -> Variables & Secrets:
 *      - ACES_WEBHOOK_URL   (Text)   = https://your-acesleads-domain.vercel.app/api/mail/inbound
 *      - ACES_MAIL_SECRET   (Secret) = <paste the webhook secret generated in ACES Leads Shared Inbox>
 *      - BACKUP_FORWARD_TO  (Text, optional) = verified fallback inbox if you also want a copy
 * 4. Email Routing -> Routing Rules -> Catch-All Address -> Action: "Send to a Worker" -> select this worker.
 */

const MAX_RAW_BYTES = 4 * 1024 * 1024; // 4 MB safety cap for serverless webhook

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

const worker = {
  async email(message, env, ctx) {
    const webhookUrl = (env.ACES_WEBHOOK_URL || '').trim();
    const secret = (env.ACES_MAIL_SECRET || '').trim();

    if (!webhookUrl || !secret) {
      console.error('[ACES Mail Worker] Missing ACES_WEBHOOK_URL or ACES_MAIL_SECRET env vars.');
      if (env.BACKUP_FORWARD_TO) {
        await message.forward(env.BACKUP_FORWARD_TO);
      }
      return;
    }

    try {
      const rawMime = await readStreamWithLimit(message.raw, MAX_RAW_BYTES);

      const payload = {
        from: message.from || '',
        to: message.to || '',
        subject: message.headers.get('subject') || '',
        message_id: message.headers.get('message-id') || '',
        in_reply_to: message.headers.get('in-reply-to') || '',
        references: message.headers.get('references') || '',
        raw_mime: rawMime,
        source: 'cloudflare_worker',
      };

      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-aces-mail-secret': secret,
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        console.error(`[ACES Mail Worker] Webhook HTTP ${res.status}: ${errText.slice(0, 300)}`);
      }
    } catch (err) {
      console.error('[ACES Mail Worker] Failed to forward email to ACES Leads:', err);
    }

    // Optional backup copy to a verified destination address
    if (env.BACKUP_FORWARD_TO) {
      ctx.waitUntil(
        message.forward(env.BACKUP_FORWARD_TO).catch((err) => {
          console.error('[ACES Mail Worker] Backup forward failed:', err);
        })
      );
    }
  },
};

export default worker;
