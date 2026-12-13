import { NextResponse } from 'next/server';

export function PATCH() {
  return NextResponse.json({
    error: 'The inbox has moved to ACES Mail.',
    url: 'https://mail.acesintelligence.xyz',
  }, { status: 410 });
}

export function DELETE() {
  return NextResponse.json({
    error: 'The inbox has moved to ACES Mail.',
    url: 'https://mail.acesintelligence.xyz',
  }, { status: 410 });
}
