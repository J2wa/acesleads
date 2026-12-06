import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'ACES Leads — Interactive CRM & Lead Pipeline Demo | ACES Intelligence',
  description:
    'Explore a live interactive sandbox of ACES Leads: move pipeline deals, simulate automated website lead capture, generate AI outreach drafts, and test daily follow-up queues.',
  alternates: {
    canonical: 'https://leads.acesintelligence.xyz/demo',
  },
};

export default function DemoLayout({ children }: { children: React.ReactNode }) {
  return children;
}
