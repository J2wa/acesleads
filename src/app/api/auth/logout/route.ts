import { jsonOk } from '@/lib/api-helpers';
import { clearSessionCookie } from '@/lib/auth';

export async function POST() {
  await clearSessionCookie();
  return jsonOk({ ok: true });
}
