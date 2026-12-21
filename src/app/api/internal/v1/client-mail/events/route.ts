import { respond } from '@/lib/partnerships/mail';
import { consume } from '@/lib/partnerships/events';

export function POST(request: Request) {
  return respond(() => consume(request));
}
