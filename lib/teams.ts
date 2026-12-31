// Teams: applicants apply to one or more teams (e.g. Strategy, Events, Design),
// each with its own questions and graders. A round without teams has one
// implicit team, named '', holding every scored column, grader and applicant,
// so the rest of the app can always work per team.

export interface Team {
  name: string;
  /** The Yes/No "Are you applying to …?" column; null for the implicit team */
  column: string | null;
  /** CSV columns this team's graders score (custom questions are added on top) */
  scoreFields: string[];
}

export interface TeamInput extends Team {
  graderEmails: string[];
}

export interface DetectedTeam {
  name: string;
  column: string;
  /** The team's own numbered question block ("1) … UMA Strategy Team", "2) …", …) */
  questions: string[];
}

export const IMPLICIT_TEAM = (scoreFields: string[]): Team => ({ name: '', column: null, scoreFields });

const APPLYING = /applying (?:to|for) (?:the )?(.+?)(?: team)?\??$/i;
const NUMBERED = /^\s*(\d+)[a-z]?\)/i;

const YES_NO = /^\s*(yes|no|y|n)\b/i;

/** Suggest teams from the headers: Yes/No "applying to X" columns, and each
 *  team's numbered question block. The admin confirms or edits these. With
 *  rows, a column only counts if its answers are Yes/No (so an essay like
 *  "Why are you applying to UMA?" isn't mistaken for a team). */
export function detectTeams(headers: string[], rows?: Record<string, string>[]): DetectedTeam[] {
  const teams: DetectedTeam[] = [];
  const yesNo = (h: string) => !rows || rows.every((r) => !(r[h] ?? '').trim() || YES_NO.test(r[h]));
  for (const h of headers) {
    const m = h.trim().match(APPLYING);
    if (m && yesNo(h) && !teams.some((t) => t.name.toLowerCase() === m[1].trim().toLowerCase())) {
      teams.push({ name: m[1].trim(), column: h, questions: [] });
    }
  }
  const blocks = questionBlocks(headers, teams.map((t) => t.name));
  for (const t of teams) t.questions = blocks[t.name];
  return teams;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Each named team's numbered question block. A block starts at a "1)"
 *  question naming the team and runs through the numbered questions after it.
 *  "<name> Team" in the header wins over the name alone (so "1) Events Team:
 *  your event strategy" belongs to Events, not Strategy), and a longer name
 *  wins over one inside it ("Product Design" over "Design"). `aliases` gives
 *  other names a team may go by in the headers. */
export function questionBlocks(headers: string[], names: string[], aliases: Record<string, string[]> = {}): Record<string, string[]> {
  const out: Record<string, string[]> = Object.fromEntries(names.map((n) => [n, []]));
  // Word edges that also work next to punctuation ("Events (Spring)"; no
  // lookbehind, which older iPhone Safari can't parse), and any
  // whitespace, line breaks included, between the words of a name
  const pattern = (alias: string, suffix: string) =>
    new RegExp(`(?:^|[^\\w])${escapeRe(alias.trim()).replace(/\s+/g, '\\s+')}${suffix}(?![\\w])`, 'i');
  // Longest name first, so "Product Design" beats "Design"; on a tie a team's
  // own name beats an alias, and an alias that is another team's own name is
  // dropped (it can never take that team's block)
  const own = new Set(names.map((n) => n.trim().toLowerCase()));
  const candidates = [
    ...names.filter((n) => n.trim()).map((n) => ({ n, alias: n, mine: true })),
    ...names.flatMap((n) => (Object.hasOwn(aliases, n) ? aliases[n] : [])
      .filter((a) => a.trim() && !own.has(a.trim().toLowerCase()))
      .map((alias) => ({ n, alias, mine: false }))),
  ].sort((x, y) => y.alias.trim().length - x.alias.trim().length || Number(y.mine) - Number(x.mine));
  const owner = (h: string) =>
    candidates.find((c) => pattern(c.alias, '\\s+team').test(h))?.n ??
    candidates.find((c) => pattern(c.alias, '').test(h))?.n ?? null;
  let current: string | null = null;
  for (const h of headers) {
    const num = h.match(NUMBERED);
    if (!num) { current = null; continue; }
    if (num[1] === '1') current = owner(h);
    if (current) out[current].push(h);
  }
  return out;
}

/** Did this applicant apply to this team? */
export function appliesTo(fields: Record<string, string>, team: Team): boolean {
  if (team.column === null) return true;
  return /^\s*yes/i.test(fields[team.column] ?? '');
}

/** The round's teams: the stored ones, or the implicit team. */
export function teamsOf(config: { teams: Team[] | null; score_fields: string[] }): Team[] {
  return config.teams && config.teams.length > 0 ? config.teams : [IMPLICIT_TEAM(config.score_fields)];
}

/** Every column any team scores. */
export function allScoreFields(teams: Team[]): string[] {
  return [...new Set(teams.flatMap((t) => t.scoreFields))];
}

/** Validate the Teams step of setup. */
export function parseTeams(
  raw: unknown,
  headers: string[],
  graderEmails: string[],
): { ok: true; teams: TeamInput[] } | { ok: false; error: string } {
  if (!Array.isArray(raw) || raw.length === 0) return { ok: false, error: 'Teams must be a non-empty list.' };
  const graders = new Set(graderEmails.map((e) => e.trim().toLowerCase()));
  const teams: TeamInput[] = [];
  for (const t of raw) {
    const name = typeof t?.name === 'string' ? t.name.trim() : '';
    if (!name) return { ok: false, error: 'Every team needs a name.' };
    if (['__proto__', 'constructor', 'prototype'].includes(name.toLowerCase())) return { ok: false, error: `"${name}" can't be a team name.` };
    if (teams.some((x) => x.name.toLowerCase() === name.toLowerCase())) return { ok: false, error: `There are two teams called "${name}".` };
    if (typeof t.column !== 'string' || !headers.includes(t.column)) {
      return { ok: false, error: `${name}: pick the "Are you applying to ${name}?" column.` };
    }
    const fields = Array.isArray(t.scoreFields) ? t.scoreFields : [];
    if (fields.length === 0) return { ok: false, error: `${name}: pick at least one question to score.` };
    const unknown = fields.find((f: unknown) => typeof f !== 'string' || !headers.includes(f));
    if (unknown !== undefined) return { ok: false, error: `${name}: there's no column called "${unknown}".` };
    if (fields.includes(t.column)) return { ok: false, error: `${name}: the Yes/No column can't also be a scored question.` };
    const emails = [...new Set((Array.isArray(t.graderEmails) ? t.graderEmails : []).map((e: unknown) => String(e).trim().toLowerCase()))] as string[];
    const stranger = emails.find((e) => !graders.has(e));
    if (stranger) return { ok: false, error: `${name}: ${stranger} isn't on the grader list.` };
    if (emails.length < 2) return { ok: false, error: `${name}: needs at least 2 graders, so each applicant gets two independent reads.` };
    teams.push({ name, column: t.column, scoreFields: [...new Set(fields as string[])], graderEmails: emails });
  }
  return { ok: true, teams };
}

/** Columns a grader on `myTeam` must not see: every other team's scored
 *  questions plus its whole numbered question block (unscored ones too, like a
 *  design-only "4)"), so they don't fall through into "Applicant Info". A
 *  column this team scores, or that sits in this team's own block, stays. */
export function otherTeamsQuestions(headers: string[], teams: Team[], myTeam: string): string[] {
  // Blocks come from the round's own teams only (never re-detected from the
  // headers, where an essay like "Why are you applying to UMA?" could pose as a
  // team). The name in the headers is the one in the team's Yes/No column, in
  // case the admin renamed the team in setup.
  const named = teams.filter((t) => t.column !== null).map((t) => ({ team: t, label: t.column!.trim().match(APPLYING)?.[1].trim() || t.name }));
  // ...and by the team's own name, in case the column words it differently
  const blocks = questionBlocks(headers, named.map((x) => x.label), Object.fromEntries(named.map((x) => [x.label, [x.team.name]])));
  const blockOf = (t: Team) => blocks[named.find((x) => x.team === t)?.label ?? ''] ?? [];
  const mine = teams.find((t) => t.name === myTeam);
  const others = teams.filter((t) => t !== mine);
  const othersScored = new Set(others.flatMap((t) => t.scoreFields));
  // What I score always stays; my own block stays unless another team scores it
  const keep = new Set(mine ? [...mine.scoreFields, ...blockOf(mine).filter((h) => !othersScored.has(h))] : []);
  const hide = new Set(others.flatMap((t) => [...t.scoreFields, ...blockOf(t)]));
  return headers.filter((h) => hide.has(h) && !keep.has(h));
}
