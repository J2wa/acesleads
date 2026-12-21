import { authorize, respond } from '@/lib/partnerships/mail';

export function POST(request: Request) {
  return respond(() => authorize(request));
}
