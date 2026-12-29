// Pick a human-readable label for an applicant from their CSV row, whatever
// the Google Form called the name column.

const FULL = /^(?:(?:full|your|applicant(?:'s)?|student|legal)\s+)?name\b(?!\s+of\b)|\bfull name\b|\bwhat(?:'s| is) your (?:full )?name\b/;
const FIRST = /\bfirst\s+name\b|\bgiven\s+name\b/;
const LAST = /\blast\s+name\b|\bsurname\b|\bfamily\s+name\b/;
const PREFERRED = /\b(?:preferred|nick)\s*name\b/;
const EMAIL = /\be-?mail\b/;

export function applicantLabel(headers: string[], fields: Record<string, string>, rowIndex: number): string {
  const val = (h: string | undefined) => (h ? (fields[h] ?? '').trim() : '');
  const find = (re: RegExp, not?: RegExp) =>
    headers.find((h) => re.test(h.toLowerCase()) && !(not && not.test(h.toLowerCase())) && val(h));

  const full = find(FULL, new RegExp(`${FIRST.source}|${LAST.source}|${PREFERRED.source}`));
  if (full) return val(full);

  const first = val(find(PREFERRED)) || val(find(FIRST));
  const last = val(find(LAST));
  const joined = [first, last].filter(Boolean).join(' ');
  if (joined) return joined;

  const email = find(EMAIL);
  if (email) return val(email);

  return `Application #${rowIndex + 1}`;
}
