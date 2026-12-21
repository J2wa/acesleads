import { respond } from '@/lib/partnerships/mail';
import { workspace } from '@/lib/partnerships/workspace';
import { requireThat } from '@/lib/partnerships/store';
import { isSameAppOrigin } from '@/lib/service-origins';

export function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    requireThat(req.headers.get('content-type') === 'application/json' && isSameAppOrigin(req));
    const raw = await req.text();
    requireThat(raw.length < 100000, 400);
    return workspace((await context.params).id, JSON.parse(raw));
  });
}
