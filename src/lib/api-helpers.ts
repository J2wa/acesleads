import { NextResponse } from 'next/server';
import { getSessionUser } from './auth';
import type { TeamMember } from './types';

export function jsonOk(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

export function jsonError(message: string, status = 400, extra?: Record<string, unknown>) {
  return NextResponse.json({ error: message, ...extra }, { status });
}

export async function requireUser(): Promise<
  { user: TeamMember; errorResponse: null } | { user: null; errorResponse: NextResponse }
> {
  const user = await getSessionUser();
  if (!user) {
    return {
      user: null,
      errorResponse: jsonError('Unauthorized. Please sign in with your ACES account.', 401),
    };
  }
  return { user, errorResponse: null };
}
