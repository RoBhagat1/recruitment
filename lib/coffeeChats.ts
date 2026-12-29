// Match coffee-chat notes (one row per chat, from the members' Google Form)
// to applications: by email first, then by name.

import { applicantLabel } from './applicantLabel.ts';

export interface ChatColumns {
  applicantName?: string;
  applicantEmail?: string;
  member?: string;
  date?: string;
}

export interface MatchedChat {
  applicationId: number | null;
  member: string;
  chatDate: string;
  applicantName: string;
  applicantEmail: string;
  notes: { label: string; value: string }[];
}

const EMAIL = /\be-?mail\b/;

export function detectChatColumns(headers: string[]): ChatColumns {
  const find = (test: (h: string) => boolean) => headers.find((h) => test(h.toLowerCase()));
  const cols: ChatColumns = {
    applicantName: find((h) => /\b(applicant|candidate|prospective)\b/.test(h) && /\bname\b/.test(h)),
    applicantEmail: find((h) => /\b(applicant|candidate|prospective)\b/.test(h) && EMAIL.test(h)),
    member: find((h) => /\b(your|member|interviewer)\b.*\bname\b/.test(h)),
    date: find((h) => /\bdate\b/.test(h)),
  };
  if (!cols.applicantName && !cols.applicantEmail) {
    throw new Error('Coffee chat CSV needs an "Applicant Name" or "Applicant Email" column.');
  }
  return cols;
}

export function normalizeName(s: string): string {
  return (s ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/[^a-z ]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .join(' ');
}

const firstLast = (n: string) => {
  const t = n.split(' ');
  return t.length >= 2 ? `${t[0]} ${t[t.length - 1]}` : n;
};

export function matchCoffeeChats(
  appHeaders: string[],
  apps: { id: number; fields: Record<string, string> }[],
  chatHeaders: string[],
  chats: Record<string, string>[],
): MatchedChat[] {
  const cols = detectChatColumns(chatHeaders);
  const val = (row: Record<string, string>, h?: string) => (h ? (row[h] ?? '').trim() : '');
  const email = (s: string) => s.trim().toLowerCase();

  const byEmail = new Map<string, number>();
  const byName = new Map<string, Set<number>>();
  const addName = (key: string, id: number) => {
    if (!key) return;
    if (!byName.has(key)) byName.set(key, new Set());
    byName.get(key)!.add(id);
  };
  const appEmailCols = appHeaders.filter((h) => EMAIL.test(h.toLowerCase()));
  apps.forEach((a, i) => {
    for (const h of appEmailCols) {
      const e = email(a.fields[h] ?? '');
      if (e) byEmail.set(e, a.id);
    }
    const n = normalizeName(applicantLabel(appHeaders, a.fields, i));
    addName(n, a.id);
    addName(firstLast(n), a.id);
  });

  const nameMatch = (raw: string): number | null => {
    const n = normalizeName(raw);
    for (const key of [n, firstLast(n)]) {
      const ids = byName.get(key);
      if (ids && ids.size === 1) return [...ids][0];
    }
    return null;
  };

  const rows = chats.filter((c) => Object.values(c).some((v) => (v ?? '').trim()));

  // An email the chat form used (e.g. a personal Gmail) that a name match ties
  // to an application also links that person's other chats.
  const alias = new Map<string, number>();
  for (const c of rows) {
    const e = email(val(c, cols.applicantEmail));
    if (!e || byEmail.has(e)) continue;
    const id = nameMatch(val(c, cols.applicantName));
    if (id !== null) alias.set(e, id);
  }

  const skip = new Set(
    [cols.applicantName, cols.applicantEmail, cols.member, cols.date].filter(Boolean) as string[],
  );
  for (const h of chatHeaders) {
    const l = h.toLowerCase();
    if (l === 'timestamp' || l === 'email address') skip.add(h);
  }

  return rows.map((c) => {
    const e = email(val(c, cols.applicantEmail));
    const byMail = e ? (byEmail.get(e) ?? alias.get(e) ?? null) : null;
    const applicationId = byMail ?? nameMatch(val(c, cols.applicantName));
    return {
      applicationId,
      member: val(c, cols.member),
      chatDate: val(c, cols.date),
      applicantName: val(c, cols.applicantName),
      applicantEmail: val(c, cols.applicantEmail),
      notes: chatHeaders
        .filter((h) => !skip.has(h) && val(c, h))
        .map((h) => ({ label: h, value: val(c, h) })),
    };
  });
}
