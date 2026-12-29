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
  // An unknown name is an error, not ignored: ignoring it would leave the
  // column the admin meant to hide visible
  const unknown = raw.find((h) => !headers.includes(h));
  if (unknown !== undefined) return { ok: false, error: `There's no column called "${unknown}". Re-upload the CSV and try again.` };
  const scored = raw.find((h) => scoreFields.includes(h));
  if (scored) return { ok: false, error: `"${scored}" is scored, so graders need to see it. Unscore it before hiding it.` };
  return { ok: true, hidden: [...new Set(raw as string[])] };
}

/** Only the known, visible columns: an allowlist, so overflow cells from a
 *  malformed CSV row (stored under __parsed_extra) never reach a grader. */
export function withoutHidden(fields: Record<string, string>, headers: string[], hidden: string[]): Record<string, string> {
  return Object.fromEntries(headers.filter((h) => !hidden.includes(h) && h in fields).map((h) => [h, fields[h]]));
}

// Note columns that look like identity or contact details, and note values
// that are themselves an email address or phone number
const CONTACT = /e-?mail|phone|cell|mobile|\btel\b|contact|reach|\bname\b|address|instagram|linkedin|snap|social|handle|discord/i;
const EMAIL_VALUE = /[^\s@]+@[^\s@]+\.[a-z]{2,}/i;
const PHONE_VALUE = /(\+?\d[\s.()-]*){10,}/;
const norm = (s: string) => s.trim().toLowerCase();

/** Coffee chat / info session records as graders may see them: no applicant
 *  name or email, no contact-looking or hidden note columns, and no notes at
 *  all for info sessions (graders only see which session someone attended). */
export function forGraders<T extends { kind: string; applicantName: string; applicantEmail: string; notes: { label: string; value: string }[] }>(
  chats: T[],
  hidden: string[],
): T[] {
  return chats.map((c) => ({
    ...c,
    applicantName: '',
    applicantEmail: '',
    notes: c.kind === 'info_session' ? [] : c.notes.filter((n) =>
      !CONTACT.test(n.label) &&
      !hidden.some((h) => norm(h) === norm(n.label)) &&
      !EMAIL_VALUE.test(n.value) &&
      !PHONE_VALUE.test(n.value)),
  }));
}
