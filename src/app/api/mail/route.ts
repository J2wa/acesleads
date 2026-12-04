import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { db } from '@/lib/db';

export async function GET(req: NextRequest) {
  const { errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const status = req.nextUrl.searchParams.get('status')?.trim().toLowerCase() || '';
    const toFilter = req.nextUrl.searchParams.get('to')?.trim().toLowerCase() || '';
    const companyId = req.nextUrl.searchParams.get('company_id')?.trim() || '';

    const [emails, secret] = await Promise.all([
      db.listInboundEmails(),
      db.getEffectiveInboundMailSecret(),
    ]);

    const filtered = emails.filter((e) => {
      if (status && e.status !== status) return false;
      if (toFilter && e.to_email.toLowerCase() !== toFilter) return false;
      if (companyId && e.company_id !== companyId) return false;
      return true;
    });

    return jsonOk({
      emails: filtered,
      total: emails.length,
      unreadCount: emails.filter((e) => e.status === 'unread').length,
      configured: Boolean(secret),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load inbound emails.';
    return jsonError(message, 500);
  }
}
