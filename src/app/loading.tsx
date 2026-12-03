import AcesLoader from '@/components/AcesLoader';

export default function Loading() {
  return (
    <AcesLoader
      variant="fullscreen"
      title="Loading ACES Leads Workspace"
      estimatedMs={3500}
      steps={[
        'Authenticating ACES Intelligence session…',
        'Loading companies, contacts & pipeline deals…',
        'Syncing shared outreach history & AI settings…',
        'Preparing your daily workspace…',
      ]}
    />
  );
}
