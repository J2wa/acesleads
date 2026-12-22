import { requireUser, jsonError, jsonOk } from '@/lib/api-helpers';
import { inquiryDb, retryInquiries } from '@/lib/inquiries';
import { z } from 'zod';

export async function GET() {
  const { errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;
  try {
    const { data, count, error } = await inquiryDb().from('inbound_inquiries')
      .select('id,source_site,submission_id,service_code,crm_status,email_status,last_error,created_at,attempts,next_retry_at', { count: 'exact' })
      .not('next_retry_at', 'is', null).order('created_at').limit(50);
    if (error) throw error;
    return jsonOk({ items: data, count });
  } catch { return jsonError('Delivery status unavailable', 503); }
}

export async function POST(request: Request) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;
  if (user.role !== 'admin') return jsonError('Admin required', 403);
  if (!request.headers.get('content-type')?.startsWith('application/json')) return jsonError('Expected JSON', 415);
  const input = z.object({ id: z.uuid() }).safeParse(await request.json().catch(() => null));
  if (!input.success) return jsonError('Invalid inquiry', 400);
  try { return jsonOk(await retryInquiries(input.data.id)); }
  catch { return jsonError('Retry unavailable', 503); }
}
