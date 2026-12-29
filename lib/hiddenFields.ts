// Columns an admin hides from graders. They stay in the database (for the
// dashboard, export and coffee chat matching) but are stripped from what
// graders' browsers receive.

/** Check a requested list of hidden columns; returns the clean list or an error. */
export function parseHiddenFields(
  raw: unknown,
  headers: string[],
  scoreFields: string[],
): { ok: true; hidden: string[] } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, hidden: [] };
  if (!Array.isArray(raw) || raw.some((h) => typeof h !== 'string')) {
    return { ok: false, error: 'Hidden columns must be a list of column names.' };
  }
  const scored = raw.find((h) => scoreFields.includes(h));
  if (scored) return { ok: false, error: `"${scored}" is scored, so graders need to see it. Unscore it before hiding it.` };
  return { ok: true, hidden: [...new Set(raw.filter((h) => headers.includes(h)))] };
}

/** The application fields with hidden columns removed. */
export function withoutHidden(fields: Record<string, string>, hidden: string[]): Record<string, string> {
  return Object.fromEntries(Object.entries(fields).filter(([k]) => !hidden.includes(k)));
}
