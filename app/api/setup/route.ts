export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { getDb, initDb, isSetupComplete } from '@/lib/db';
import { parseCsv, type ParsedCsv } from '@/lib/csv';
import { parseHiddenFields } from '@/lib/hiddenFields';
import { matchCoffeeChats, detectChatColumns, matchInfoSessions, detectAttendanceColumns } from '@/lib/coffeeChats';
import { assignTeams, type TeamPlan } from '@/lib/assignments';
import { parseTeams, allScoreFields, appliesTo, type TeamInput } from '@/lib/teams';
import { generateToken, generateAdminToken } from '@/lib/tokens';
import { validateAdminRequest, unauthorized } from '@/lib/auth';

interface GraderInput {
  name: string;
  email: string;
}

export async function POST(req: NextRequest) {
  try {
    await initDb();
    if (!await validateAdminRequest(req)) return unauthorized();

    if (await isSetupComplete()) {
      return NextResponse.json(
        { error: 'Setup has already been completed.' },
        { status: 409 }
      );
    }

    const formData = await req.formData();
    const csvFile = formData.get('csv') as File | null;
    const gradersRaw = formData.get('graders') as string | null;
    const chatFile = formData.get('coffeeChats') as File | null;
    const infoFile = formData.get('infoSessions') as File | null;

    if (!csvFile) return NextResponse.json({ error: 'CSV file is required.' }, { status: 400 });
    if (!gradersRaw) return NextResponse.json({ error: 'Graders list is required.' }, { status: 400 });

    let graderInputs: GraderInput[];
    try {
      graderInputs = JSON.parse(gradersRaw);
    } catch {
      return NextResponse.json({ error: 'Graders must be valid JSON.' }, { status: 400 });
    }

    if (!Array.isArray(graderInputs) || graderInputs.length < 2) {
      return NextResponse.json({ error: 'At least 2 graders are required.' }, { status: 400 });
    }

    // Validate grader inputs
    for (const g of graderInputs) {
      if (!g.name?.trim() || !g.email?.trim()) {
        return NextResponse.json({ error: 'Each grader must have a name and email.' }, { status: 400 });
      }
    }
    // Emails are unique in the graders table; a repeat would fail halfway
    // through setup, after the old round was already wiped
    const seenEmails = new Set<string>();
    for (const g of graderInputs) {
      const email = g.email.trim().toLowerCase();
      if (seenEmails.has(email)) {
        return NextResponse.json({ error: `${email} is listed twice. Each grader needs their own email.` }, { status: 400 });
      }
      seenEmails.add(email);
    }

    // Parse CSV
    const csvText = await csvFile.text();
    const scoreFieldsRaw = formData.get('scoreFields') as string | null;
    const customScoreFieldsRaw = formData.get('customScoreFields') as string | null;
    let scoreFields: string[] = [];
    let customScoreFields: string[] = [];

    let parsed;
    try {
      parsed = parseCsv(csvText);
    } catch (e: unknown) {
      return NextResponse.json({ error: (e as Error).message }, { status: 400 });
    }

    // Optional coffee chat notes: validate before anything is written
    let chatCsv: ParsedCsv | null = null;
    if (chatFile && chatFile.size > 0) {
      try {
        chatCsv = parseCsv(await chatFile.text());
        detectChatColumns(chatCsv.headers);
      } catch (e: unknown) {
        return NextResponse.json({ error: `Coffee chat CSV: ${(e as Error).message}` }, { status: 400 });
      }
    }
    let infoCsv: ParsedCsv | null = null;
    if (infoFile && infoFile.size > 0) {
      try {
        infoCsv = parseCsv(await infoFile.text());
        detectAttendanceColumns(infoCsv.headers);
      } catch (e: unknown) {
        return NextResponse.json({ error: `Info session CSV: ${(e as Error).message}` }, { status: 400 });
      }
    }

    if (scoreFieldsRaw) {
      try {
        scoreFields = JSON.parse(scoreFieldsRaw);
      } catch {
        scoreFields = [];
      }
    }

    // Validate score fields are actual headers
    scoreFields = scoreFields.filter((f) => parsed.headers.includes(f));
    if (scoreFields.length === 0) {
      return NextResponse.json({ error: 'At least one scored column must be selected.' }, { status: 400 });
    }

    // Optional teams: each team scores its own subset of questions with its
    // own graders. The scored columns are then exactly the teams' questions.
    let teams: TeamInput[] | null = null;
    const teamsRaw = formData.get('teams');
    if (typeof teamsRaw === 'string' && teamsRaw) {
      let raw: unknown;
      try {
        raw = JSON.parse(teamsRaw);
      } catch {
        return NextResponse.json({ error: 'Teams must be valid JSON.' }, { status: 400 });
      }
      const t = parseTeams(raw, parsed.headers, graderInputs.map((g: GraderInput) => g.email));
      if (!t.ok) return NextResponse.json({ error: t.error }, { status: 400 });
      teams = t.teams;
      scoreFields = allScoreFields(teams);
    }

    let hiddenRaw: unknown = undefined;
    try {
      const v = formData.get('hiddenFields');
      if (typeof v === 'string' && v) hiddenRaw = JSON.parse(v);
    } catch {
      return NextResponse.json({ error: 'Hidden columns must be valid JSON.' }, { status: 400 });
    }
    const hidden = parseHiddenFields(hiddenRaw, parsed.headers, scoreFields);
    if (!hidden.ok) return NextResponse.json({ error: hidden.error }, { status: 400 });

    if (customScoreFieldsRaw) {
      try {
        const parsed = JSON.parse(customScoreFieldsRaw);
        if (Array.isArray(parsed)) {
          customScoreFields = parsed.filter((f) => typeof f === 'string' && f.trim()).map((f) => f.trim());
        }
      } catch {
        customScoreFields = [];
      }
    }

    const db = getDb();
    // Legacy column (NOT NULL UNIQUE); admins sign in with Google now, so this is never used to log in
    const adminToken = generateAdminToken();

    // Clear any stale data from a previous incomplete setup
    await db.execute(`DELETE FROM results`);
    await db.execute(`DELETE FROM grader_teams`);
    await db.execute(`DELETE FROM coffee_chats`);
    await db.execute(`DELETE FROM conflicts`);
    await db.execute(`DELETE FROM scores`);
    await db.execute(`DELETE FROM assignments`);
    await db.execute(`DELETE FROM graders`);
    await db.execute(`DELETE FROM applications`);

    // Insert config
    await db.execute({
      sql: `INSERT OR REPLACE INTO config (id, admin_token, status, csv_headers, score_fields, custom_score_fields, hidden_fields, teams)
            VALUES (1, ?, 'setup', ?, ?, ?, ?, ?)`,
      args: [
        adminToken, JSON.stringify(parsed.headers), JSON.stringify(scoreFields), JSON.stringify(customScoreFields),
        JSON.stringify(hidden.hidden),
        teams ? JSON.stringify(teams.map(({ name, column, scoreFields }) => ({ name, column, scoreFields }))) : null,
      ],
    });

    // Insert applications
    const appIds: number[] = [];
    for (let i = 0; i < parsed.rows.length; i++) {
      const result = await db.execute({
        sql: `INSERT INTO applications (row_index, fields) VALUES (?, ?)`,
        args: [i, JSON.stringify(parsed.rows[i])],
      });
      appIds.push(Number(result.lastInsertRowid));
    }

    // Insert coffee chats and info session attendance, each linked to the
    // application it matches (or none, for the admin to link by hand)
    const appsForMatch = parsed.rows.map((fields, i) => ({ id: appIds[i], fields }));
    const insertMatched = async (kind: 'coffee_chat' | 'info_session', rows: ReturnType<typeof matchCoffeeChats>) => {
      if (rows.length > 0) {
        await db.batch(
          rows.map((c) => ({
            sql: `INSERT INTO coffee_chats (kind, application_id, member, chat_date, applicant_name, applicant_email, notes)
                  VALUES (?, ?, ?, ?, ?, ?, ?)`,
            args: [kind, c.applicationId, c.member, c.chatDate, c.applicantName, c.applicantEmail, JSON.stringify(c.notes)],
          })),
          'write',
        );
      }
      return { total: rows.length, matched: rows.filter((c) => c.applicationId !== null).length };
    };
    const coffeeChats = chatCsv
      ? await insertMatched('coffee_chat', matchCoffeeChats(parsed.headers, appsForMatch, chatCsv.headers, chatCsv.rows))
      : { total: 0, matched: 0 };
    const infoSessions = infoCsv
      ? await insertMatched('info_session', matchInfoSessions(parsed.headers, appsForMatch, infoCsv.headers, infoCsv.rows))
      : { total: 0, matched: 0 };

    // Insert graders
    const graderIds: number[] = [];
    const graderList: { name: string; email: string }[] = [];
    for (const g of graderInputs) {
      const token = generateToken();
      const result = await db.execute({
        sql: `INSERT INTO graders (name, email, token) VALUES (?, ?, ?)`,
        args: [g.name.trim(), g.email.trim().toLowerCase(), token],
      });
      graderIds.push(Number(result.lastInsertRowid));
      graderList.push({ name: g.name.trim(), email: g.email.trim().toLowerCase() });
    }

    // Assign graders: 2 per team an applicant applied to (one implicit team,
    // with every grader and applicant, when the round has no teams)
    const idByEmail = new Map(graderList.map((g, i) => [g.email, graderIds[i]]));
    const plans: TeamPlan[] = teams
      ? teams.map((t) => ({
          team: t.name,
          graderIds: t.graderEmails.map((e) => idByEmail.get(e)!),
          applicationIds: appIds.filter((_, i) => appliesTo(parsed.rows[i], t)),
        }))
      : [{ team: '', graderIds, applicationIds: appIds }];
    const { assignments, short } = assignTeams(plans);
    const writes = [
      ...(teams ?? []).flatMap((t) => t.graderEmails.map((e) => ({
        sql: `INSERT INTO grader_teams (grader_id, team) VALUES (?, ?)`,
        args: [idByEmail.get(e)!, t.name],
      }))),
      ...assignments.map((a) => ({
        sql: `INSERT INTO assignments (application_id, grader_id, team) VALUES (?, ?, ?)`,
        args: [a.applicationId, a.graderId, a.team],
      })),
    ];
    if (writes.length > 0) await db.batch(writes, 'write');

    // Activate
    await db.execute(`UPDATE config SET status = 'active' WHERE id = 1`);

    const baseUrl = (process.env.APP_URL || req.headers.get('origin') || req.nextUrl.origin).replace(/\/$/, '');

    return NextResponse.json({
      adminUrl: `${baseUrl}/admin/dashboard`,
      graderUrl: `${baseUrl}/grade`,
      graders: graderList,
      applicationCount: parsed.rows.length,
      graderCount: graderInputs.length,
      coffeeChats,
      infoSessions,
      // Applicant/team pairs that couldn't get 2 different graders
      shortAssignments: short.length,
    });
  } catch (e: unknown) {
    console.error('Setup error:', e);
    return NextResponse.json({ error: 'Internal server error.' }, { status: 500 });
  }
}
