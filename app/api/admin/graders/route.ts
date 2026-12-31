export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { initDb, getDb, getConfig } from '@/lib/db';
import { validateAdminRequest, unauthorized } from '@/lib/auth';
import { parseNewGrader } from '@/lib/addGrader';
import { generateToken } from '@/lib/tokens';

// Add a grader to the running round. They get no applications automatically;
// an admin gives them some with "Reassign to…" on the assignments page.
export async function POST(req: NextRequest) {
  try {
    await initDb();
    if (!await validateAdminRequest(req)) return unauthorized();

    const config = await getConfig();
    if (config?.status !== 'active') {
      return NextResponse.json({ error: 'Graders can only be added while grading is open.' }, { status: 409 });
    }

    const db = getDb();
    const body = await req.json().catch(() => null);
    const rows = (await db.execute(`SELECT id, email, removed FROM graders`)).rows;
    const emails = rows.filter((r) => !r.removed).map((r) => r.email as string);
    const teamNames = (config.teams ?? []).map((t) => t.name).filter(Boolean);
    const parsed = parseNewGrader(body, emails, teamNames);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const { name, email, teams } = parsed.grader;

    // Someone removed earlier this round comes back as an added-later grader,
    // keeping the work they finished
    const returning = rows.find((r) => r.removed && (r.email as string).toLowerCase() === email);
    if (returning) {
      await db.batch(
        [
          { sql: `UPDATE graders SET name = ?, removed = 0, manual_only = 1 WHERE id = ?`, args: [name, returning.id as number] },
          { sql: `DELETE FROM grader_teams WHERE grader_id = ?`, args: [returning.id as number] },
          ...teams.map((team) => ({ sql: `INSERT INTO grader_teams (grader_id, team) VALUES (?, ?)`, args: [returning.id as number, team] })),
        ],
        'write',
      );
      return NextResponse.json({ success: true, name, email, teams });
    }

    // The grader and their teams together, so a grader never exists without a team
    await db.batch(
      [
        { sql: `INSERT INTO graders (name, email, token, manual_only) VALUES (?, ?, ?, 1)`, args: [name, email, generateToken()] },
        ...teams.map((team) => ({
          sql: `INSERT INTO grader_teams (grader_id, team) SELECT id, ? FROM graders WHERE email = ?`,
          args: [team, email],
        })),
      ],
      'write',
    );

    return NextResponse.json({ success: true, name, email, teams });
  } catch (e) {
    // Two admins adding the same email at once: the unique email wins once
    if (String(e).includes('UNIQUE')) return NextResponse.json({ error: 'That email is already grading this round.' }, { status: 400 });
    console.error(e);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
