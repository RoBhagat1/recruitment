// Unsubmitted scores and notes, kept in the grader's browser so closing the
// tab or a refresh doesn't lose work. Keyed by assignment, which is unique to
// one grader and one application in one round. Submitting clears it.

export interface Draft {
  scores: Record<string, number>;
  comment: string;
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null | undefined;

const MAX_AGE_MS = 30 * 24 * 3600 * 1000;
export const draftKey = (assignmentId: number) => `uma-grading-draft:${assignmentId}`;

export function saveDraft(store: Store, assignmentId: number, draft: Draft, now = Date.now()): void {
  try {
    if (!store) return;
    if (Object.keys(draft.scores).length === 0 && !draft.comment.trim()) {
      store.removeItem(draftKey(assignmentId));
      return;
    }
    store.setItem(draftKey(assignmentId), JSON.stringify({ ...draft, savedAt: now }));
  } catch {
    // Storage full or blocked (private mode): grading still works, just unsaved
  }
}

/** The saved draft, keeping only valid 1-5 scores for this application's questions. */
export function loadDraft(store: Store, assignmentId: number, fields: string[], now = Date.now()): Draft | null {
  try {
    if (!store) return null;
    const raw = store.getItem(draftKey(assignmentId));
    if (!raw) return null;
    let d: { scores?: unknown; comment?: unknown; savedAt?: unknown };
    try { d = JSON.parse(raw); } catch { store.removeItem(draftKey(assignmentId)); return null; }
    if (typeof d?.savedAt !== 'number' || now - d.savedAt > MAX_AGE_MS) { store.removeItem(draftKey(assignmentId)); return null; }
    const src = d.scores && typeof d.scores === 'object' ? (d.scores as Record<string, unknown>) : {};
    const scores: Record<string, number> = {};
    for (const f of fields) {
      const v = Object.hasOwn(src, f) ? src[f] : undefined;
      if (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 5) scores[f] = v;
    }
    return { scores, comment: typeof d.comment === 'string' ? d.comment.slice(0, 5000) : '' };
  } catch {
    return null;
  }
}

export function clearDraft(store: Store, assignmentId: number): void {
  try { store?.removeItem(draftKey(assignmentId)); } catch { /* ignore */ }
}
