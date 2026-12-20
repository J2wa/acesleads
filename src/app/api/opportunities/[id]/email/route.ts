import { readDealMail } from '@/lib/deal-mail';
import type { NextRequest } from 'next/server';

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return readDealMail(id, req.nextUrl.searchParams.get('attachmentId'));
}
