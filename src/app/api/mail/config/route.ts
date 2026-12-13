import { NextResponse } from 'next/server';

export function POST() {
  return NextResponse.json({
    error: 'The inbox has moved to ACES Mail.',
    url: 'https://mail.acesintelligence.xyz',
  }, { status: 410 });
}
