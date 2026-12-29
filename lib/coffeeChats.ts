// Match coffee-chat notes (one row per chat, from the members' Google Form)
// and info session attendance to applications: by email first, then by name.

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

// Info session attendance: the applicant fills the form in themselves, so the
// name and email columns are theirs; "Which session" or a date is kept.
export function detectAttendanceColumns(headers: string[]): ChatColumns {
  const find = (test: (h: string) => boolean) => headers.find((h) => test(h.toLowerCase()));
  const cols: ChatColumns = {
    applicantName: find((h) => /\bname\b/.test(h) && !/\b(first|last|preferred|nick)\s*name\b/.test(h)),
    applicantEmail: find((h) => EMAIL.test(h)),
    member: undefined,
    date: find((h) => /\bsession\b|\bdate\b/.test(h)),
  };
  if (!cols.applicantName && !cols.applicantEmail) {
    throw new Error('Info session CSV needs a name or email column.');
  }
  return cols;
}

const firstLast = (n: string) => {
  const t = n.split(' ');
  return t.length >= 2 ? `${t[0]} ${t[t.length - 1]}` : n;
};

type Apps = { id: number; fields: Record<string, string> }[];

export function matchCoffeeChats(appHeaders: string[], apps: Apps, chatHeaders: string[], chats: Record<string, string>[]): MatchedChat[] {
  return matchRecords(appHeaders, apps, detectChatColumns(chatHeaders), chatHeaders, chats);
}

export function matchInfoSessions(appHeaders: string[], apps: Apps, headers: string[], rows: Record<string, string>[]): MatchedChat[] {
  return matchRecords(appHeaders, apps, detectAttendanceColumns(headers), headers, rows);
}

function matchRecords(
  appHeaders: string[],
  apps: Apps,
  cols: ChatColumns,
  chatHeaders: string[],
  chats: Record<string, string>[],
): MatchedChat[] {
  const val = (row: Record<string, string>, h?: string) => (h ? (row[h] ?? '').trim() : '');
  const email = (s: string) => s.trim().toLowerCase();

  // Emails are typed by applicants, so two applications can claim the same
  // one. Keep every claimant and trust an email only when it has exactly one.
  const byEmail = new Map<string, Set<number>>();
  const byName = new Map<string, Set<number>>();
  const add = (map: Map<string, Set<number>>, key: string, id: number) => {
    if (!key) return;
    if (!map.has(key)) map.set(key, new Set());
    map.get(key)!.add(id);
  };
  const addName = (key: string, id: number) => add(byName, key, id);
  const nameOf = new Map<number, string>();
  const order = new Map<number, number>();
  // Google Forms' own "Email Address" column comes from the signed-in
  // account, so unlike the typed email columns it can't be made up.
  const verifiedCol = appHeaders.find((h) => h.trim().toLowerCase() === 'email address');
  const verifiedOf = new Map<number, string>();
  const appEmailCols = appHeaders.filter((h) => EMAIL.test(h.toLowerCase()));
  apps.forEach((a, i) => {
    for (const h of appEmailCols) {
      const e = email(a.fields[h] ?? '');
      add(byEmail, e, a.id);
    }
    const n = normalizeName(applicantLabel(appHeaders, a.fields, i));
    nameOf.set(a.id, applicantLabel(appHeaders, a.fields, i).trim().toLowerCase());
    if (verifiedCol) verifiedOf.set(a.id, email(a.fields[verifiedCol] ?? ''));
    order.set(a.id, i);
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
  const alias = new Map<string, Set<number>>();
  for (const c of rows) {
    const e = email(val(c, cols.applicantEmail));
    if (!e || byEmail.has(e)) continue;
    const id = nameMatch(val(c, cols.applicantName));
    if (id !== null) add(alias, e, id);
  }
  // One claimant: that application. Several with the same name and the same
  // verified email: the person resubmitted, so use their latest application.
  // Otherwise: no match.
  const only = (ids?: Set<number>) => {
    if (!ids || ids.size === 0) return null;
    const list = [...ids];
    if (list.length === 1) return list[0];
    const n = nameOf.get(list[0]);
    const v = verifiedOf.get(list[0]);
    if (!n || !v || list.some((id) => nameOf.get(id) !== n || verifiedOf.get(id) !== v)) return null;
    return list.reduce((a, b) => ((order.get(b) ?? 0) > (order.get(a) ?? 0) ? b : a));
  };

  const skip = new Set(
    [cols.applicantName, cols.applicantEmail, cols.member, cols.date].filter(Boolean) as string[],
  );
  for (const h of chatHeaders) {
    const l = h.toLowerCase();
    if (l === 'timestamp' || l === 'email address') skip.add(h);
  }

  return rows.map((c) => {
    const e = email(val(c, cols.applicantEmail));
    // A shared or unknown email falls back to a unique name match; otherwise
    // the chat stays unmatched and is listed for the admin.
    const byMail = e ? only(byEmail.get(e) ?? alias.get(e)) : null;
    const byName = nameMatch(val(c, cols.applicantName));
    // Email and name naming two different applicants: don't guess.
    const applicationId = byMail !== null && byName !== null && byMail !== byName ? null : (byMail ?? byName);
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
