import Link from 'next/link';
import { redirect } from 'next/navigation';
import ResumePdfPreviewClient from '@/components/ResumePdfPreviewClient';
import { canManageProjects, getSessionUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { evaluateResumeFreshness } from '@/lib/project-resume-engine';

export const dynamic = 'force-dynamic';

export default async function ProjectResumePreviewPage(props: {
  params: Promise<{ id: string }>;
}) {
  const user = await getSessionUser();
  if (!user) {
    redirect('/login');
  }

  const { id } = await props.params;
  const resume = await db.findProjectResumeById(id);

  if (!resume) {
    return (
      <main className="pdf-preview-error-shell">
        <section className="card card-pad pdf-preview-error-card">
          <span className="kicker">ACES LEADS · PDF PREVIEW</span>
          <h1 style={{ margin: '8px 0 6px', fontSize: 22 }}>Resume Not Found</h1>
          <p style={{ margin: '0 0 18px', fontSize: 13.5, color: 'var(--muted)' }}>
            This finalized project resume could not be located or may have been deleted.
          </p>
          <Link className="btn btn-primary" href="/">
            Back to Workspace
          </Link>
        </section>
      </main>
    );
  }

  const isPrivileged = canManageProjects(user);
  if (!isPrivileged) {
    const ownEmp = await db.findEmployeeForTeamMember(user);
    if (!ownEmp || ownEmp.id !== resume.employee_id || resume.status !== 'finalized') {
      return (
        <main className="pdf-preview-error-shell">
          <section className="card card-pad pdf-preview-error-card">
            <span className="kicker" style={{ color: 'var(--danger)' }}>
              ACCESS RESTRICTED · 403
            </span>
            <h1 style={{ margin: '8px 0 6px', fontSize: 22 }}>Access Denied</h1>
            <p style={{ margin: '0 0 18px', fontSize: 13.5, color: 'var(--muted)' }}>
              You may only preview your own finalized project resumes. Contact an ACES admin if you
              believe your profile linkage needs updating.
            </p>
            <Link className="btn btn-primary" href="/">
              Return to My Workspace
            </Link>
          </section>
        </main>
      );
    }
  }

  const [employee, project, allSiblingVersions] = await Promise.all([
    db.findEmployeeById(resume.employee_id),
    db.findResumeProjectById(resume.project_id),
    db.listProjectResumes({
      projectId: resume.project_id,
      employeeId: resume.employee_id,
    }),
  ]);

  const siblingVersions = (isPrivileged
    ? allSiblingVersions
    : allSiblingVersions.filter((r) => r.status === 'finalized')
  ).sort((a, b) => b.version - a.version);

  const freshness = evaluateResumeFreshness(resume, employee, project);

  return (
    <ResumePdfPreviewClient
      resume={resume}
      versions={siblingVersions}
      freshness={freshness}
      canManage={isPrivileged}
    />
  );
}
