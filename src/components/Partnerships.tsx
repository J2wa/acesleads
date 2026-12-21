'use client';

import { useEffect, useRef, useState } from 'react';
import type { Delivery, Status } from '@/lib/partnerships/store';

const labels: Record<Delivery['state'], string> = {
  provider_accepted: 'Accepted',
  delivered: 'Delivered',
  bounced: 'Bounced',
  uncertain_pending_reconcile: 'Outcome unknown',
  not_accepted: 'Not accepted · review again',
};

const pillColors: Record<Delivery['state'], { bg: string; fg: string; border: string }> = {
  provider_accepted: { bg: '#eff6ff', fg: '#1d4ed8', border: '#bfdbfe' },
  delivered: { bg: '#ecfdf5', fg: '#047857', border: '#a7f3d0' },
  bounced: { bg: '#fef2f2', fg: '#b91c1c', border: '#fecaca' },
  uncertain_pending_reconcile: { bg: '#fffbeb', fg: '#b45309', border: '#fde68a' },
  not_accepted: { bg: '#f8fafc', fg: '#475569', border: '#cbd5e1' },
};

type Candidate = { candidateId: string; subject: string };
type Inbox = {
  active: boolean;
  version: number;
  send: boolean;
  replies: string[];
  parentMessageIds?: string[];
  latestMessageId?: string | null;
  liveMail?: boolean;
  openInMail?: string | null;
  stale: boolean;
  deliveries: Pick<Delivery, 'sendRequestId' | 'state' | 'stale'>[];
};
type Index = {
  pending?: string;
  approved: boolean;
  another: boolean;
  projects: string[];
  liveWorkzone?: boolean;
};
type StaffingItem = {
  role: string;
  language: string;
  skills: string[];
  seats: number;
  hours: number;
  start: string;
  end: string;
  timeZone: string;
  qualificationTest: string;
};
type Preview = { handoffId: string; fields: Record<string, unknown> };
type Draft = { draftId: string; version: number };
type Review = Draft & {
  reviewId: string;
  from: string;
  to: string[];
  cc: string[];
  bcc: string[];
  replyTo: string;
  subject: string;
  text: string;
  attachments: { id: string; name: string }[];
};

const DEFAULT_PARENT_ID = '00000000-0000-4000-8000-000000000601';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const blank = { to: '', cc: '', bcc: '', subject: '', text: '' };
const split = (value: string) =>
  value
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
const button = 'btn btn-ghost btn-sm';

function formatManila(iso: string): string {
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return iso;
  return (
    new Date(parsed).toLocaleString('en-PH', {
      timeZone: 'Asia/Manila',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }) + ' PHT'
  );
}

function describeParent(id: string, parents: string[]): string {
  const idx = parents.indexOf(id);
  if (idx === 0 || id === DEFAULT_PARENT_ID) return `Original inquiry (${id.slice(-4)})`;
  if (idx > 0) return `Confirmed reply #${idx} (${id.slice(-4)})`;
  return `Message · ${id.slice(0, 8)}…${id.slice(-4)}`;
}

const fieldLabels: Record<string, string> = {
  name: 'Project name',
  clientReference: 'Client reference',
  opportunityId: 'Opportunity',
  deliverables: 'Deliverables',
  acceptanceRules: 'Acceptance rules',
  volume: 'Volume',
  unit: 'Unit',
  deadline: 'Deadline (Manila)',
  timeZone: 'Time zone',
  managerId: 'Assigned manager',
  staffingNeeds: 'Staffing summary',
};

const cardStyle = {
  border: '1px solid var(--line, #e2e8f0)',
  borderRadius: 10,
  padding: 12,
  display: 'grid',
  gap: 8,
  background: 'var(--surface, #fff)',
} as const;

export default function Partnerships({
  dealId,
  panel,
  canDraft,
  onClose,
}: {
  dealId: string;
  panel: 'mail' | 'projects';
  canDraft: boolean;
  onClose?: () => void;
}) {
  const [inbox, setInbox] = useState<Inbox>();
  const [index, setIndex] = useState<Index>();
  const [preview, setPreview] = useState<Preview>();
  const [status, setStatus] = useState<Status & { projectId: string; stale: boolean }>();
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<Candidate[]>();
  const [chosen, setChosen] = useState<Candidate>();
  const [unlink, setUnlink] = useState(false);
  const [fields, setFields] = useState(blank);
  const [attachmentIds, setAttachmentIds] = useState<string[]>([]);
  const [attachmentInput, setAttachmentInput] = useState('');
  const [attachmentError, setAttachmentError] = useState('');
  const [replyMessageId, setReplyMessageId] = useState<string>(DEFAULT_PARENT_ID);
  const [draft, setDraft] = useState<Draft>();
  const [review, setReview] = useState<Review>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const url = '/api/opportunities/' + encodeURIComponent(dealId) + '/partnerships';

  async function call<T>(action: string, data: object = {}): Promise<T> {
    const signal = controller.current?.signal;
    if (!signal || signal.aborted) throw Error('aborted');
    const res = await fetch(url, {
      method: 'POST',
      cache: 'no-store',
      redirect: 'error',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...data }),
    });
    if (!res.ok) throw Error(String(res.status));
    return res.json();
  }

  function applyInbox(next: Inbox) {
    setInbox(next);
    const parents = next.parentMessageIds ?? [];
    const latest = next.latestMessageId || parents[parents.length - 1] || DEFAULT_PARENT_ID;
    setReplyMessageId((prev) => (parents.length > 0 && parents.includes(prev) ? prev : latest));
  }

  function reset() {
    setFields(blank);
    setAttachmentIds([]);
    setAttachmentInput('');
    setAttachmentError('');
    setDraft(undefined);
    setReview(undefined);
    setChosen(undefined);
    setItems(undefined);
    setUnlink(false);
    setQuery('');
    setStatus(undefined);
    setPreview(undefined);
  }

  async function load() {
    if (panel === 'projects') setIndex(await call<Index>('projects'));
    if (panel === 'mail' || inbox) applyInbox(await call<Inbox>('open'));
  }

  async function run(work: () => Promise<void>, { clearOnError = false } = {}) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (e) {
      const code = e instanceof Error ? e.message : '';
      if (code === '401' || code === '403' || code === '404' || clearOnError) {
        reset();
        setIndex(undefined);
        setInbox(undefined);
        setError('Access unavailable. Refresh to verify permissions.');
      } else if (code === '409') {
        setReview(undefined);
        setError('This version changed. Refresh and review again.');
      } else if (code === '400') {
        setError('Check recipient addresses, subject, and body before saving. Your draft was kept.');
      } else {
        setError('Action unavailable. Your draft was kept — refresh or retry when connected.');
      }
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  useEffect(() => {
    const ac = new AbortController();
    controller.current = ac;
    const action = panel === 'mail' ? 'open' : 'projects';
    fetch(url, {
      method: 'POST',
      cache: 'no-store',
      redirect: 'error',
      signal: ac.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    })
      .then(async (res) => {
        if (!res.ok) throw Error();
        const data = await res.json();
        if (!ac.signal.aborted) {
          if (panel === 'mail') applyInbox(data as Inbox);
          else setIndex(data as Index);
        }
      })
      .catch(() => {
        if (!ac.signal.aborted) setError('Access unavailable.');
      });
    return () => ac.abort();
  }, [url, panel]);

  const blocked = inbox?.deliveries?.some((d) => d.state === 'uncertain_pending_reconcile');
  const parentOptions = inbox?.parentMessageIds?.length ? inbox.parentMessageIds : [DEFAULT_PARENT_ID];

  function changeLink() {
    return run(async () => {
      await call(chosen ? 'link' : 'unlink', {
        operationId: crypto.randomUUID(),
        confirmed: true,
        expectedVersion: inbox?.version,
        candidateId: chosen?.candidateId,
      });
      reset();
      await load();
    });
  }

  async function compose(projectId?: string) {
    const data = await call<Pick<typeof blank, 'subject' | 'text'>>(projectId ? 'milestone' : 'suggest', {
      projectId,
    });
    const current = await call<Inbox>('open');
    if (!current.active || !current.send) throw Error('403');
    applyInbox(current);
    setAttachmentIds([]);
    setAttachmentInput('');
    setAttachmentError('');
    setFields({ ...blank, ...data });
    setDraft(undefined);
    setReview(undefined);
  }

  function addAttachment() {
    const candidate = attachmentInput.trim();
    if (!UUID_RE.test(candidate)) {
      setAttachmentError('Enter a valid Mail attachment UUID.');
      return;
    }
    setAttachmentError('');
    if (!attachmentIds.includes(candidate)) setAttachmentIds([...attachmentIds, candidate]);
    setAttachmentInput('');
  }

  async function save() {
    const parentId = parentOptions.includes(replyMessageId)
      ? replyMessageId
      : (inbox?.latestMessageId || parentOptions[parentOptions.length - 1] || DEFAULT_PARENT_ID);
    const saved = await call<Draft>('save', {
      ...fields,
      to: split(fields.to),
      cc: split(fields.cc),
      bcc: split(fields.bcc),
      operationId: crypto.randomUUID(),
      draftId: draft?.draftId ?? null,
      expectedVersion: draft?.version ?? 0,
      attachmentIds,
      replyMessageId: parentId,
    });
    setDraft(saved);
    const effective = await call<Review>('review', saved);
    setAttachmentIds(effective.attachments.map((a) => a.id));
    setReview({ ...effective, draftId: saved.draftId });
  }

  async function create(handoffId: string) {
    await call('confirm', { handoffId, confirmed: true });
    reset();
    await load();
  }

  const legend =
    panel === 'projects'
      ? index?.liveWorkzone
        ? 'Workzone · connected'
        : 'Workzone · local simulation'
      : inbox?.liveMail
        ? 'Partnerships · connected to ACES Mail'
        : 'Partnerships · local pilot';

  function renderPreviewFields(rawFields: Record<string, unknown>) {
    const orderedKeys = [
      'name',
      'deliverables',
      'acceptanceRules',
      'volume',
      'unit',
      'deadline',
      'timeZone',
      'managerId',
      'clientReference',
      'staffingNeeds',
    ];
    const extraKeys = Object.keys(rawFields).filter(
      (k) => !orderedKeys.includes(k) && k !== 'approved' && k !== 'staffing' && k !== 'opportunityId',
    );
    const staffingList = Array.isArray(rawFields.staffing) ? (rawFields.staffing as StaffingItem[]) : [];

    return (
      <div style={{ display: 'grid', gap: 10 }}>
        <dl style={{ display: 'grid', gap: 6, margin: 0 }}>
          {[...orderedKeys, ...extraKeys].map((key) => {
            if (!(key in rawFields) || rawFields[key] === undefined || rawFields[key] === null) return null;
            const val = rawFields[key];
            if (key === 'deadline' && typeof val === 'string') {
              return (
                <div key={key}>
                  <dt style={{ fontSize: 12, color: 'var(--muted, #64748b)' }}>{fieldLabels[key] || key}</dt>
                  <dd style={{ margin: 0 }}>{formatManila(val)}</dd>
                </div>
              );
            }
            return (
              <div key={key}>
                <dt style={{ fontSize: 12, color: 'var(--muted, #64748b)' }}>{fieldLabels[key] || key}</dt>
                <dd style={{ margin: 0 }}>{typeof val === 'object' ? JSON.stringify(val) : String(val)}</dd>
              </div>
            );
          })}
        </dl>
        {staffingList.length > 0 && (
          <div style={{ display: 'grid', gap: 6 }}>
            <strong style={{ fontSize: 12, color: 'var(--muted, #64748b)' }}>Staffing plan</strong>
            {staffingList.map((role, idx) => (
              <div
                key={`${role.role}-${idx}`}
                style={{
                  border: '1px solid var(--line, #e2e8f0)',
                  borderRadius: 8,
                  padding: '8px 10px',
                  fontSize: 13,
                }}
              >
                <strong>
                  {role.role} · {role.language}
                </strong>
                <div>
                  {role.seats} {role.seats === 1 ? 'seat' : 'seats'} · {role.hours}h · {role.start} to {role.end} ({role.timeZone})
                </div>
                <div style={{ color: 'var(--muted, #64748b)' }}>
                  Skills: {role.skills.join(', ')} · Test: {role.qualificationTest}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <fieldset
      disabled={busy}
      aria-busy={busy}
      style={{ border: 0, padding: 12, minWidth: 0, display: 'grid', gap: 10, overflowWrap: 'anywhere' }}
    >
      <legend style={{ fontWeight: 600, fontSize: 13 }}>{legend}</legend>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        {inbox?.openInMail && (
          <a href={inbox.openInMail} target="_blank" rel="noopener noreferrer" style={{ fontSize: 13 }}>
            Open in Mail ↗
          </a>
        )}
        {(error || index || inbox) && (
          <button
            type="button"
            className={button}
            onClick={() =>
              run(async () => {
                reset();
                await load();
              })
            }
          >
            Refresh workspace
          </button>
        )}
        {onClose && (
          <button type="button" className={button} onClick={onClose}>
            Close / Lock view
          </button>
        )}
      </div>
      {error && (
        <p role="alert" style={{ color: '#b91c1c', background: '#fef2f2', padding: '8px 10px', borderRadius: 8, margin: 0 }}>
          {error}
        </p>
      )}
      {error && panel === 'mail' && (
        <button
          type="button"
          className={button}
          onClick={() =>
            run(async () => {
              const link = await call<Pick<Inbox, 'active' | 'version'>>('manage');
              setInbox({ ...link, send: false, deliveries: [], replies: [], stale: true });
              setUnlink(true);
            })
          }
        >
          Manage link without opening Mail
        </button>
      )}
      {index && (
        <>
          {index.pending ? (
            <button type="button" className={button} onClick={() => run(() => create(index.pending!))}>
              Recover original project
            </button>
          ) : index.approved ? (
            <button
              type="button"
              className={button}
              onClick={() =>
                run(async () => {
                  setPreview(await call<Preview>('preview', { another: index.another }));
                })
              }
            >
              {index.another ? 'Create another project' : 'Create Workzone project'}
            </button>
          ) : (
            <p>Approved scope required</p>
          )}
          {preview && (
            <div style={cardStyle}>
              <h4 style={{ margin: 0 }}>Review approved scope</h4>
              {renderPreviewFields(preview.fields)}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => run(() => create(preview.handoffId))}
                >
                  Confirm project creation
                </button>
                <button type="button" className={button} onClick={() => setPreview(undefined)}>
                  Cancel
                </button>
              </div>
            </div>
          )}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {index.projects.map((projectId, i) => (
              <button
                type="button"
                className={button}
                key={projectId}
                onClick={() =>
                  run(async () => {
                    reset();
                    setInbox(undefined);
                    setStatus({
                      projectId,
                      ...(await call<Status & { stale: boolean }>('refresh', { projectId })),
                    });
                  })
                }
              >
                Refresh project {i + 1}
              </button>
            ))}
          </div>
          {status && (
            <article style={cardStyle}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                <span
                  style={{
                    fontSize: 12,
                    fontWeight: 600,
                    padding: '2px 8px',
                    borderRadius: 999,
                    background: status.stale ? '#fffbeb' : '#ecfdf5',
                    color: status.stale ? '#b45309' : '#047857',
                    border: `1px solid ${status.stale ? '#fde68a' : '#a7f3d0'}`,
                  }}
                >
                  {status.status} {status.stale ? '· Stale' : ''}
                </span>
              </div>
              <p style={{ margin: 0 }}>Next milestone · {status.nextMilestone || 'None scheduled'}</p>
              <p style={{ margin: 0 }}>Approved blockers · {status.approvedBlockers.join(', ') || 'None'}</p>
              <p style={{ margin: 0, fontSize: 12, color: 'var(--muted, #64748b)' }}>
                Last confirmed · {formatManila(status.refreshedAt)}
              </p>
              {!status.stale && canDraft && (
                <button type="button" className={button} onClick={() => run(() => compose(status.projectId))}>
                  Draft milestone update
                </button>
              )}
            </article>
          )}
        </>
      )}
      {inbox && !inbox.active && (
        <div style={cardStyle}>
          <label>
            Find a conversation
            <input
              className="input"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setChosen(undefined);
                setItems(undefined);
              }}
            />
          </label>
          <button
            type="button"
            className={button}
            onClick={() =>
              run(async () => {
                setChosen(undefined);
                setItems((await call<{ items: Candidate[] }>('picker', { query })).items);
              })
            }
          >
            Search Partnerships
          </button>
          {items?.length === 0 && <p style={{ margin: 0 }}>No eligible conversations</p>}
          {items?.map((item) => (
            <button type="button" className={button} key={item.candidateId} onClick={() => setChosen(item)}>
              {item.subject}
            </button>
          ))}
          {chosen && (
            <button type="button" className="btn btn-primary" onClick={changeLink}>
              Confirm link · {chosen.subject}
            </button>
          )}
        </div>
      )}
      {inbox?.active && (
        <>
          <div style={cardStyle}>
            <div>
              <strong>Confirmed replies · {inbox.replies.length}</strong> {inbox.stale && '· Stale'}
            </div>
            {inbox.replies.map((id, i) => (
              <div key={id} style={{ fontSize: 13 }}>
                Reply received · {i + 1} <span style={{ color: 'var(--muted, #64748b)' }}>({id.slice(-4)})</span>
              </div>
            ))}
            {inbox.deliveries.map((d) => {
              const palette = pillColors[d.state];
              return (
                <div
                  key={d.sendRequestId}
                  role="status"
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '6px 10px',
                    borderRadius: 8,
                    background: palette.bg,
                    border: `1px solid ${palette.border}`,
                    color: palette.fg,
                    fontSize: 13,
                  }}
                >
                  <span>
                    <strong>{labels[d.state]}</strong> {d.stale && '· Stale'}
                  </span>
                  <button
                    type="button"
                    className={button}
                    onClick={() =>
                      run(async () => {
                        await call('check', { sendRequestId: d.sendRequestId });
                        await load();
                      })
                    }
                  >
                    Check delivery
                  </button>
                </div>
              );
            })}
            {panel === 'mail' && (
              <div style={{ display: 'grid', gap: 6 }}>
                {unlink && (
                  <p style={{ margin: 0, fontSize: 12, color: '#b45309', background: '#fffbeb', padding: '6px 8px', borderRadius: 6 }}>
                    Unlinking removes deal access here only. The original thread and history remain safely in ACES Mail.
                  </p>
                )}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  <button
                    type="button"
                    className={button}
                    onClick={() => (unlink ? changeLink() : setUnlink(true))}
                  >
                    {unlink ? 'Confirm unlink · keep original in Mail' : 'Unlink conversation'}
                  </button>
                  {unlink && (
                    <button type="button" className={button} onClick={() => setUnlink(false)}>
                      Cancel
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
          {inbox.send && !blocked && !review && (
            <div style={cardStyle}>
              <strong>Reply to linked inquiry</strong>
              {panel === 'mail' && (
                <button type="button" className={button} onClick={() => run(() => compose())}>
                  Suggest from approved scope · mock AI
                </button>
              )}
              {parentOptions.length > 1 && (
                <label>
                  Replying to
                  <select
                    className="input"
                    value={replyMessageId}
                    onChange={(e) => setReplyMessageId(e.target.value)}
                  >
                    {parentOptions.map((pid) => (
                      <option key={pid} value={pid}>
                        {describeParent(pid, parentOptions)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {(['to', 'cc', 'bcc', 'subject'] as const).map((key) => (
                <label key={key}>
                  {key === 'subject' ? 'Subject' : key.toUpperCase()}
                  <input
                    className="input"
                    autoComplete="off"
                    value={fields[key]}
                    onChange={(e) => setFields({ ...fields, [key]: e.target.value })}
                  />
                </label>
              ))}
              <label>
                Body
                <textarea
                  className="input"
                  rows={6}
                  value={fields.text}
                  onChange={(e) => setFields({ ...fields, text: e.target.value })}
                />
              </label>
              <div style={{ display: 'grid', gap: 6 }}>
                <label>
                  Mail attachment ID (optional)
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      className="input"
                      placeholder="UUID from ACES Mail"
                      value={attachmentInput}
                      onChange={(e) => setAttachmentInput(e.target.value)}
                    />
                    <button type="button" className={button} onClick={addAttachment}>
                      Add
                    </button>
                  </div>
                </label>
                {attachmentError && <span style={{ fontSize: 12, color: '#b91c1c' }}>{attachmentError}</span>}
                {attachmentIds.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {attachmentIds.map((attId) => (
                      <span
                        key={attId}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          fontSize: 12,
                          padding: '2px 8px',
                          borderRadius: 999,
                          background: '#f1f5f9',
                        }}
                      >
                        {attId.slice(0, 8)}…
                        <button
                          type="button"
                          aria-label={`Remove attachment ${attId}`}
                          style={{ border: 0, background: 'transparent', cursor: 'pointer', padding: 0 }}
                          onClick={() => setAttachmentIds(attachmentIds.filter((id) => id !== attId))}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!fields.to || !fields.subject || !fields.text}
                onClick={() => run(save)}
              >
                Save in Mail and review
              </button>
            </div>
          )}
          {review && !blocked && (
            <article style={cardStyle}>
              <h4 style={{ margin: 0 }}>Review version {review.version}</h4>
              <p style={{ margin: 0 }}>From · {review.from}</p>
              <p style={{ margin: 0 }}>To · {review.to.join(', ')}</p>
              <p style={{ margin: 0 }}>CC · {review.cc.join(', ') || 'None'}</p>
              <p style={{ margin: 0 }}>BCC · {review.bcc.join(', ') || 'None'}</p>
              <p style={{ margin: 0 }}>Reply-To · {review.replyTo}</p>
              <p style={{ margin: 0 }}>In reply to · {describeParent(replyMessageId, parentOptions)}</p>
              <strong>{review.subject}</strong>
              <p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{review.text}</p>
              <p style={{ margin: 0 }}>Attachments · {review.attachments.map((f) => f.name).join(', ') || 'None'}</p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <button type="button" className={button} onClick={() => setReview(undefined)}>
                  Edit
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() =>
                    run(async () => {
                      await call('send', {
                        draftId: review.draftId,
                        version: review.version,
                        reviewId: review.reviewId,
                        attachmentIds: review.attachments.map((a) => a.id),
                        confirmed: true,
                      });
                      reset();
                      await load();
                    })
                  }
                >
                  Send version {review.version}
                </button>
              </div>
            </article>
          )}
        </>
      )}
    </fieldset>
  );
}
