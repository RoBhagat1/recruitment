// Adding a grader to a round that's already running. They start with no
// applications; an admin hands them work with "Reassign to…".

export interface NewGrader {
  name: string;
  email: string;
  /** The teams they grade for (empty when the round has no teams) */
  teams: string[];
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parseNewGrader(
  raw: unknown,
  existingEmails: string[],
  teamNames: string[],
): { ok: true; grader: NewGrader } | { ok: false; error: string } {
  const r = (raw ?? {}) as { name?: unknown; email?: unknown; teams?: unknown };
  const name = typeof r.name === 'string' ? r.name.trim() : '';
  const email = typeof r.email === 'string' ? r.email.trim().toLowerCase() : '';
  if (!name) return { ok: false, error: 'Add their name.' };
  if (name.length > 100) return { ok: false, error: 'That name is too long.' };
  if (!EMAIL.test(email) || email.length > 254) return { ok: false, error: 'Add the Google email they sign in with.' };
  if (existingEmails.some((e) => e.trim().toLowerCase() === email)) {
    return { ok: false, error: `${email} is already grading this round.` };
  }
  if (teamNames.length === 0) return { ok: true, grader: { name, email, teams: [] } };
  const picked = Array.isArray(r.teams) ? [...new Set(r.teams)] : [];
  const unknown = picked.find((t) => typeof t !== 'string' || !teamNames.includes(t));
  if (unknown !== undefined) return { ok: false, error: typeof unknown === 'string' ? `There's no team called "${unknown}".` : 'Teams must be team names.' };
  if (picked.length === 0) return { ok: false, error: 'Pick the team(s) they grade for.' };
  return { ok: true, grader: { name, email, teams: picked as string[] } };
}
