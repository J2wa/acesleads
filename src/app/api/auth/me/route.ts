import { jsonOk } from '@/lib/api-helpers';
import { getSessionUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { isGoogleAuthConfigured } from '@/lib/supabase';

export async function GET() {
  const user = await getSessionUser();
  const settings = await db.getSettings();
  return jsonOk({
    user,
    storageMode: db.getStorageMode(),
    googleAuthEnabled: isGoogleAuthConfigured(),
    allowedDomain: settings.allowed_domain || 'acesintelligence.xyz',
  });
}
