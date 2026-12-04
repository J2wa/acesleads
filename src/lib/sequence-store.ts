import type { FollowUpSequence } from './types';

const STORAGE_KEY = 'acesleads_followup_sequences_v1';
const CHANGE_EVENT = 'acesleads:sequences-changed';

export function loadFollowUpSequences(): FollowUpSequence[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as FollowUpSequence[]) : [];
  } catch {
    return [];
  }
}

export function saveFollowUpSequence(sequence: FollowUpSequence): FollowUpSequence[] {
  if (typeof window === 'undefined') return [sequence];
  const existing = loadFollowUpSequences();
  const next = [
    sequence,
    ...existing.filter((s) => s.company_id !== sequence.company_id),
  ].slice(0, 60);
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
  return next;
}

export function markSequenceTouchSent(
  companyId: string,
  step: number
): FollowUpSequence | null {
  if (typeof window === 'undefined') return null;
  const existing = loadFollowUpSequences();
  let updated: FollowUpSequence | null = null;
  const now = new Date().toISOString();
  const next = existing.map((seq) => {
    if (seq.company_id !== companyId) return seq;
    updated = {
      ...seq,
      touches: seq.touches.map((t) =>
        t.step === step ? { ...t, sent_at: now } : t
      ),
    };
    return updated;
  });
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
  return updated;
}

export function deleteFollowUpSequence(companyId: string): void {
  if (typeof window === 'undefined') return;
  const next = loadFollowUpSequences().filter((s) => s.company_id !== companyId);
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
}

export function subscribeFollowUpSequences(cb: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => cb();
  window.addEventListener(CHANGE_EVENT, handler);
  window.addEventListener('storage', handler);
  return () => {
    window.removeEventListener(CHANGE_EVENT, handler);
    window.removeEventListener('storage', handler);
  };
}
