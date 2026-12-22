import { describe, expect, it } from 'vitest';
import { buildAcesMailComposeUrl, buildGmailComposeUrl } from '../src/lib/constants';

describe('ACES Mail compose URL builder', () => {
  it('builds a fragment-based ACES Mail compose URL and round-trips multiline body', () => {
    const body = 'Hi Team,\n\nChecking in on our Q1 scope ($500 & 100 hrs).\n\nBest,\nJoshua';
    const url = buildAcesMailComposeUrl({
      to: '  client@example.com  ',
      cc: '  ops@acesintelligence.xyz ',
      subject: '  Pilot Scope & Timeline  ',
      body,
    });
    expect(url.startsWith('https://mail.acesintelligence.xyz/#compose=1')).toBe(true);
    expect(url).not.toContain('mail.google.com');

    const parsed = new URLSearchParams(url.split('#')[1]);
    expect(parsed.get('compose')).toBe('1');
    expect(parsed.get('to')).toBe('client@example.com');
    expect(parsed.get('cc')).toBe('ops@acesintelligence.xyz');
    expect(parsed.get('subject')).toBe('Pilot Scope & Timeline');
    expect(parsed.get('body')).toBe(body);
  });

  it('delegates buildGmailComposeUrl to ACES Mail without referencing mail.google.com', () => {
    const url = buildGmailComposeUrl({
      to: 'partner@example.com',
      subject: 'Follow-up',
      body: 'Hello there',
    });
    expect(url.startsWith('https://mail.acesintelligence.xyz/#compose=1')).toBe(true);
    expect(url).not.toContain('mail.google.com');
  });
});
