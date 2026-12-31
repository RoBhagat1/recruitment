import type { Team } from '@/lib/teams';
import type { NormalizationFactor } from '@/lib/normalize';
import { createClient, type Client, type ResultSet } from '@libsql/client';

let client: Client | null = null;

export function getDb(): Client {
  if (!client) {
    const rawUrl = process.env.TURSO_DATABASE_URL;
    const authToken = process.env.TURSO_AUTH_TOKEN;

    if (!rawUrl) {
      throw new Error('TURSO_DATABASE_URL environment variable is required');
    }

    // Force HTTPS transport — libsql:// tries WebSocket/hrana-v3 which fails
    // in serverless environments (Vercel). https:// uses plain HTTP.
    const url = rawUrl.startsWith('libsql://')
      ? rawUrl.replace('libsql://', 'https://')
      : rawUrl;

    client = createClient({ url, authToken, fetch: globalThis.fetch });
  }
  return client;
}

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS config (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    admin_token TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'setup' CHECK (status IN ('setup', 'active', 'finalized')),
    csv_headers TEXT NOT NULL DEFAULT '[]',
    score_fields TEXT NOT NULL DEFAULT '[]',
    custom_score_fields TEXT NOT NULL DEFAULT '[]',
    normalization_factors TEXT,
    grader_instructions TEXT,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  )`,
  `CREATE TABLE IF NOT EXISTS applications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    row_index INTEGER NOT NULL UNIQUE,
    fields TEXT NOT NULL,
    admin_note TEXT,
    final_score REAL,
    rank INTEGER,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  )`,
  `CREATE TABLE IF NOT EXISTS graders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    token TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  )`,
  `CREATE TABLE IF NOT EXISTS assignments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    grader_id INTEGER NOT NULL REFERENCES graders(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed')),
    completed_at INTEGER,
    comment TEXT,
    UNIQUE (application_id, grader_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_assignments_grader ON assignments(grader_id)`,
  `CREATE INDEX IF NOT EXISTS idx_assignments_application ON assignments(application_id)`,
  `CREATE TABLE IF NOT EXISTS scores (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    assignment_id INTEGER NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
    field_name TEXT NOT NULL,
    score INTEGER NOT NULL CHECK (score BETWEEN 1 AND 5),
    UNIQUE (assignment_id, field_name)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_scores_assignment ON scores(assignment_id)`,
  `CREATE TABLE IF NOT EXISTS coffee_chats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    application_id INTEGER REFERENCES applications(id) ON DELETE CASCADE,
    member TEXT NOT NULL DEFAULT '',
    chat_date TEXT NOT NULL DEFAULT '',
    applicant_name TEXT NOT NULL DEFAULT '',
    applicant_email TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '[]'
  )`,
  `CREATE INDEX IF NOT EXISTS idx_coffee_chats_application ON coffee_chats(application_id)`,
  `CREATE TABLE IF NOT EXISTS conflicts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    grader_id INTEGER NOT NULL REFERENCES graders(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
    UNIQUE (application_id, grader_id)
  )`,
  // Which team(s) each grader grades for (rounds with teams only)
  `CREATE TABLE IF NOT EXISTS grader_teams (
    grader_id INTEGER NOT NULL REFERENCES graders(id) ON DELETE CASCADE,
    team TEXT NOT NULL,
    UNIQUE (grader_id, team)
  )`,
  // Final score and rank per applicant per team ('' when the round has no teams)
  `CREATE TABLE IF NOT EXISTS results (
    application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    team TEXT NOT NULL DEFAULT '',
    final_score REAL,
    rank INTEGER,
    UNIQUE (application_id, team)
  )`,
];

// Create tables and run migrations once per server process. Every API route
// calls this first; without the cache each request paid ~20 round trips to
// Turso, several of them ALTERs that fail every time once a column exists.
let ready: Promise<void> | null = null;
export function initDb(): Promise<void> {
  ready ??= createSchema().catch((e) => {
    ready = null; // try again on the next request
    throw e;
  });
  return ready;
}

async function createSchema(): Promise<void> {
  const db = getDb();

  for (let i = 0; i < SCHEMA_STATEMENTS.length; i++) {
    try {
      await db.execute(SCHEMA_STATEMENTS[i]);
    } catch (e) {
      console.error(`initDb: statement ${i} failed:`, SCHEMA_STATEMENTS[i].slice(0, 80), e);
      throw e;
    }
  }

  // Migrations for existing databases
  try {
    await db.execute(`ALTER TABLE assignments ADD COLUMN comment TEXT`);
  } catch {
    // Column already exists
  }
  try {
    await db.execute(`ALTER TABLE config ADD COLUMN normalization_factors TEXT`);
  } catch {
    // Column already exists
  }
  try {
    // The team an assignment grades for ('' when the round has no teams)
    await db.execute(`ALTER TABLE assignments ADD COLUMN team TEXT NOT NULL DEFAULT ''`);
  } catch {
    // Column already exists
  }
  for (const col of ['teams TEXT', 'team_top_n TEXT']) {
    try {
      await db.execute(`ALTER TABLE config ADD COLUMN ${col}`);
    } catch {
      // Column already exists
    }
  }
  // Ranks from before per-team results lived on applications. Copy them only
  // for a round the per-team finalize never ran on (it always sets
  // team_top_n), so a re-finalize can't bring back a stale rank.
  await db.execute(
    `INSERT OR IGNORE INTO results (application_id, team, final_score, rank)
     SELECT id, '', final_score, rank FROM applications
     WHERE rank IS NOT NULL AND NOT EXISTS (SELECT 1 FROM config WHERE team_top_n IS NOT NULL)`
  );
  try {
    // Columns hidden from graders (JSON list)
    await db.execute(`ALTER TABLE config ADD COLUMN hidden_fields TEXT`);
  } catch {
    // Column already exists
  }
  try {
    // How many applicants the admin chose to accept at finalize
    await db.execute(`ALTER TABLE config ADD COLUMN top_n INTEGER`);
  } catch {
    // Column already exists
  }
  try {
    await db.execute(`ALTER TABLE applications ADD COLUMN admin_note TEXT`);
  } catch {
    // Column already exists
  }
  try {
    await db.execute(`ALTER TABLE config ADD COLUMN grader_instructions TEXT`);
  } catch {
    // Column already exists
  }
  try {
    await db.execute(`ALTER TABLE config ADD COLUMN score_tabs TEXT`);
  } catch {
    // Column already exists
  }
  try {
    await db.execute(`ALTER TABLE config ADD COLUMN custom_score_fields TEXT NOT NULL DEFAULT '[]'`);
  } catch {
    // Column already exists
  }
  try {
    // 1 = added after setup: only gets applications an admin hands them, never
    // an automatic pick (conflict hand-offs, "Fewest assignments (auto)")
    await db.execute(`ALTER TABLE graders ADD COLUMN manual_only INTEGER NOT NULL DEFAULT 0`);
  } catch {
    // Column already exists
  }
  try {
    // 1 = removed mid-round: can't sign in or get applications; what they
    // already graded stays and still counts
    await db.execute(`ALTER TABLE graders ADD COLUMN removed INTEGER NOT NULL DEFAULT 0`);
  } catch {
    // Column already exists
  }
  try {
    // 'coffee_chat' or 'info_session'
    await db.execute(`ALTER TABLE coffee_chats ADD COLUMN kind TEXT NOT NULL DEFAULT 'coffee_chat'`);
  } catch {
    // Column already exists
  }
}

// Typed helpers

export async function getConfig() {
  const db = getDb();
  const result = await db.execute('SELECT * FROM config WHERE id = 1');
  if (result.rows.length === 0) return null;
  const row = result.rows[0];
  return {
    id: row.id as number,
    admin_token: row.admin_token as string,
    status: row.status as 'setup' | 'active' | 'finalized',
    csv_headers: JSON.parse(row.csv_headers as string) as string[],
    score_fields: JSON.parse(row.score_fields as string) as string[],
    custom_score_fields: row.custom_score_fields
      ? (JSON.parse(row.custom_score_fields as string) as string[])
      : [],
    normalization_factors: row.normalization_factors
      ? (JSON.parse(row.normalization_factors as string) as NormalizationFactor[] | Record<string, NormalizationFactor[]>)
      : null,
    grader_instructions: (row.grader_instructions as string | null) ?? null,
    top_n: row.top_n == null ? null : Number(row.top_n),
    hidden_fields: row.hidden_fields ? (JSON.parse(row.hidden_fields as string) as string[]) : [],
    teams: row.teams ? (JSON.parse(row.teams as string) as Team[]) : null,
    team_top_n: row.team_top_n ? (JSON.parse(row.team_top_n as string) as Record<string, number>) : {},
    created_at: row.created_at as number,
  };
}

export async function isSetupComplete(): Promise<boolean> {
  const config = await getConfig();
  return config !== null && config.status !== 'setup';
}

export interface CoffeeChat {
  id: number;
  kind: 'coffee_chat' | 'info_session';
  member: string;
  chatDate: string;
  applicantName: string;
  applicantEmail: string;
  notes: { label: string; value: string }[];
}

function toCoffeeChat(r: Record<string, unknown>): CoffeeChat {
  return {
    id: r.id as number,
    kind: ((r.kind as string) ?? 'coffee_chat') as CoffeeChat['kind'],
    member: r.member as string,
    chatDate: r.chat_date as string,
    applicantName: r.applicant_name as string,
    applicantEmail: r.applicant_email as string,
    notes: JSON.parse(r.notes as string),
  };
}

export async function getCoffeeChats(applicationId: number): Promise<CoffeeChat[]> {
  const result = await getDb().execute({
    sql: `SELECT * FROM coffee_chats WHERE application_id = ? ORDER BY id`,
    args: [applicationId],
  });
  return result.rows.map((r) => toCoffeeChat(r as unknown as Record<string, unknown>));
}

/** Every coffee chat, grouped by application id; unmatched chats under null. */
export async function getAllCoffeeChats(): Promise<{ byApplication: Record<number, CoffeeChat[]>; unmatched: CoffeeChat[] }> {
  const result = await getDb().execute(`SELECT * FROM coffee_chats ORDER BY id`);
  const byApplication: Record<number, CoffeeChat[]> = {};
  const unmatched: CoffeeChat[] = [];
  for (const r of result.rows) {
    const chat = toCoffeeChat(r as unknown as Record<string, unknown>);
    const appId = r.application_id as number | null;
    if (appId === null) unmatched.push(chat);
    else (byApplication[appId] ??= []).push(chat);
  }
  return { byApplication, unmatched };
}

export type { NormalizationFactor } from '@/lib/normalize';

export type { ResultSet };
