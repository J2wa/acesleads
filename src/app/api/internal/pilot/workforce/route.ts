import { exitEvent } from '@/lib/partnerships/exit';
import { respond } from '@/lib/partnerships/mail';

export function POST(request: Request) {
  return respond(() => exitEvent(request));
}
