import { timingSafeEqual } from 'node:crypto';
import { retryInquiries } from '@/lib/inquiries';
import { jsonError, jsonOk } from '@/lib/api-helpers';

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(request.headers.get('authorization') || '');
  if (!secret?.trim() || actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return jsonError('Unauthorized', 401);
  }
  try { return jsonOk(await retryInquiries()); }
  catch { return jsonError('Retry storage unavailable', 503); }
}

// Vercel cron invokes GET with the same authorization header.
export const GET = POST;
