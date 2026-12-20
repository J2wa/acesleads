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
type Candidate = { candidateId: string; subject: string };
type Inbox = {
  active: boolean;
  version: number;
  send: boolean;
  replies: string[];
  stale: boolean;
  deliveries: Pick<Delivery, 'sendRequestId' | 'state' | 'stale'>[];
};
type Index = { pending?: string; approved: boolean; another: boolean; projects: string[] };
type Preview = { handoffId: string; fields: Record<string, string | number | boolean> };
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
const blank = { to: '', cc: '', bcc: '', subject: '', text: '' };
const split = (value: string) =>
  value
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
const button = 'btn btn-ghost btn-sm';

export default function Partnerships({
  dealId,
  panel,
  canDraft,
}: {
  dealId: string;
  panel: 'mail' | 'projects';
  canDraft: boolean;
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
  const [draft, setDraft] = useState<Draft>();
  const [review, setReview] = useState<Review>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const url = '/api/opportunities/' + encodeURIComponent(dealId) + '/partnerships';

  async function call<T>(action: string, data: object = {}): Promise<T> {
    const signal = controller.current?.signal;
    if (!signal || signal.aborted) throw Error();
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
  function reset() {
    setFields(blank);
    setAttachmentIds([]);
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
    if (panel === 'mail' || inbox) setInbox(await call<Inbox>('open'));
  }
  async function run(work: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (e) {
      reset();
      setIndex(undefined);
      setInbox(undefined);
      setError(
        e instanceof Error && e.message === '409'
          ? 'This version changed. Refresh and review again.'
          : 'Action unavailable. Refresh to check access and recover any pending request.',
      );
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
        if (!ac.signal.aborted) (panel === 'mail' ? setInbox : setIndex)(data);
      })
      .catch(() => {
        if (!ac.signal.aborted) setError('Access unavailable.');
      });
    return () => ac.abort();
  }, [url, panel]);
  const blocked = inbox?.deliveries?.some((d) => d.state === 'uncertain_pending_reconcile');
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
    if (!current.active || !current.send) throw Error();
    setInbox(current);
    setAttachmentIds([]);
    setFields({ ...blank, ...data });
    setDraft(undefined);
    setReview(undefined);
  }
  async function save() {
    const saved = await call<Draft>('save', {
      ...fields,
      to: split(fields.to),
      cc: split(fields.cc),
      bcc: split(fields.bcc),
      operationId: crypto.randomUUID(),
      draftId: draft?.draftId ?? null,
      expectedVersion: draft?.version ?? 0,
      attachmentIds,
      replyMessageId: '00000000-0000-4000-8000-000000000601',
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
  return (
    <fieldset
      disabled={busy}
      aria-busy={busy}
      style={{ border: 0, padding: 12, minWidth: 0, display: 'grid', gap: 10, overflowWrap: 'anywhere' }}
    >
      <legend>{panel === 'projects' ? 'Workzone · local simulation' : 'Partnerships · local pilot'}</legend>
      {error && <p role="alert">{error}</p>}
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
            <div>
              <h4>Review approved scope</h4>
              <dl>
                {Object.entries(preview.fields).map(([key, value]) => (
                  <div key={key}>
                    <dt>{key}</dt>
                    <dd>{String(value)}</dd>
                  </div>
                ))}
              </dl>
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
          )}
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
          {status && (
            <article>
              <strong>
                {status.status} {status.stale && '· Stale'}
              </strong>
              <p>Next milestone · {status.nextMilestone}</p>
              <p>Approved blockers · {status.approvedBlockers.join(', ') || 'None'}</p>
              <p>Last confirmed · {status.refreshedAt}</p>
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
        <>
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
          {items?.length === 0 && <p>No eligible conversations</p>}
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
        </>
      )}
      {inbox?.active && (
        <>
          <div>
            Confirmed replies · {inbox.replies.length} {inbox.stale && '· Stale'}
          </div>
          {inbox.replies.map((id, i) => (
            <div key={id}>Reply received · {i + 1}</div>
          ))}
          {inbox.deliveries.map((d) => (
            <div key={d.sendRequestId} role="status">
              {labels[d.state]} {d.stale && '· Stale'}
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
          ))}
          {panel === 'mail' && (
            <button
              type="button"
              className={button}
              onClick={() => (unlink ? changeLink() : setUnlink(true))}
            >
              {unlink ? 'Confirm unlink · keep original in Mail' : 'Unlink conversation'}
            </button>
          )}
          {inbox.send && !blocked && !review && (
            <>
              <strong>Reply to linked inquiry</strong>
              {panel === 'mail' && (
                <button type="button" className={button} onClick={() => run(() => compose())}>
                  Suggest from approved scope · mock AI
                </button>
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
              <button
                type="button"
                className="btn btn-primary"
                disabled={!fields.to || !fields.subject || !fields.text}
                onClick={() => run(save)}
              >
                Save in Mail and review
              </button>
            </>
          )}
          {review && !blocked && (
            <article>
              <h4>Review version {review.version}</h4>
              <p>From · {review.from}</p>
              <p>To · {review.to.join(', ')}</p>
              <p>CC · {review.cc.join(', ') || 'None'}</p>
              <p>BCC · {review.bcc.join(', ') || 'None'}</p>
              <p>Reply-To · {review.replyTo}</p>
              <p>In reply to · 00000000-0000-4000-8000-000000000601</p>
              <strong>{review.subject}</strong>
              <p style={{ whiteSpace: 'pre-wrap' }}>{review.text}</p>
              <p>Attachments · {review.attachments.map((f) => f.name).join(', ') || 'None'}</p>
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
            </article>
          )}
        </>
      )}
    </fieldset>
  );
}
