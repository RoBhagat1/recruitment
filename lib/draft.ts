// Unsubmitted scores and notes, kept in the grader's browser so closing the
// tab or a refresh doesn't lose work. Keyed by grader and assignment (unique to
// one grader and one application), so another account on a shared computer
// never sees them. Submitting clears it; signing out clears all of them.

export interface Draft {
  scores: Record<string, number>;
  comment: string;
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null | undefined;
type ListStore = (Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>) | null | undefined;

const PREFIX = 'uma-grading-draft:';
const MAX_AGE_MS = 30 * 24 * 3600 * 1000;
export const draftKey = (owner: string, assignmentId: number) => `${PREFIX}${owner.trim().toLowerCase()}:${assignmentId}`;

/** Save (or, when empty, remove) a draft. Returns false if the browser refused. */
export function saveDraft(store: Store, owner: string, assignmentId: number, draft: Draft, now = Date.now()): boolean {
  try {
    if (!store) return false;
    if (Object.keys(draft.scores).length === 0 && !draft.comment.trim()) {
      store.removeItem(draftKey(owner, assignmentId));
      return true;
    }
    store.setItem(draftKey(owner, assignmentId), JSON.stringify({ ...draft, savedAt: now }));
    return true;
  } catch {
    // Storage full or blocked (private mode): grading still works, just unsaved
    return false;
  }
}

/** The saved draft, keeping only valid 1-5 scores for this application's questions. */
export function loadDraft(store: Store, owner: string, assignmentId: number, fields: string[], now = Date.now()): Draft | null {
  try {
    if (!store) return null;
    const key = draftKey(owner, assignmentId);
    const raw = store.getItem(key);
    if (!raw) return null;
    let d: { scores?: unknown; comment?: unknown; savedAt?: unknown };
    try { d = JSON.parse(raw); } catch { store.removeItem(key); return null; }
    if (typeof d?.savedAt !== 'number' || now - d.savedAt > MAX_AGE_MS) { store.removeItem(key); return null; }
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

export function clearDraft(store: Store, owner: string, assignmentId: number): void {
  try { store?.removeItem(draftKey(owner, assignmentId)); } catch { /* ignore */ }
}

function draftKeys(store: ListStore): string[] {
  if (!store) return [];
  const keys: string[] = [];
  for (let i = 0; i < store.length; i++) {
    const k = store.key(i);
    if (k?.startsWith(PREFIX)) keys.push(k);
  }
  return keys;
}

/** Remove drafts older than 30 days or unreadable (e.g. for applications that moved to someone else). */
export function pruneDrafts(store: ListStore, now = Date.now()): void {
  try {
    for (const k of draftKeys(store)) {
      let old = true;
      try { const d = JSON.parse(store!.getItem(k) ?? ''); old = typeof d?.savedAt !== 'number' || now - d.savedAt > MAX_AGE_MS; } catch { /* broken */ }
      if (old) store!.removeItem(k);
    }
  } catch { /* ignore */ }
}

/** Every draft on this browser, e.g. on sign out. */
export function clearAllDrafts(store: ListStore): void {
  try { for (const k of draftKeys(store)) store!.removeItem(k); } catch { /* ignore */ }
}
