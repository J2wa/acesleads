import { respond } from '@/lib/partnerships/mail';
import { workspace } from '@/lib/partnerships/workspace';
import { loopback, requireThat } from '@/lib/partnerships/store';

export function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const origin = req.headers.get('origin');
    // Next may normalize the internal URL to localhost. Compare with the original HTTP Host.
    requireThat(
      req.headers.get('content-type') === 'application/json' &&
        (!origin || (loopback.test(origin) && origin === 'http://' + req.headers.get('host'))),
    );
    const raw = await req.text();
    requireThat(raw.length < 100000, 400);
    return workspace((await context.params).id, JSON.parse(raw));
  });
}
