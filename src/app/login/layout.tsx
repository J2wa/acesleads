import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Team Sign In — ACES Leads',
  description: 'Private ACES Intelligence team login. Visitors can explore the interactive Leads System demo at /demo.',
  robots: {
    index: false,
    follow: false,
  },
};

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return children;
}
