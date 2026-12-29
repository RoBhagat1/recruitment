export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { initDb, getDb, getConfig } from '@/lib/db';
import { validateAdminRequest, unauthorized } from '@/lib/auth';
import { parseHiddenFields } from '@/lib/hiddenFields';

// Change grader instructions and/or which columns graders can see. Only the
// keys sent are changed.
export async function PATCH(req: NextRequest) {
  try {
    await initDb();
    if (!await validateAdminRequest(req)) return unauthorized();

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Send graderInstructions and/or hiddenFields.' }, { status: 400 });
    }
    const db = getDb();

    if ('hiddenFields' in body) {
      const config = await getConfig();
      if (!config) return NextResponse.json({ error: 'Set up a round first.' }, { status: 409 });
      const hidden = parseHiddenFields(body.hiddenFields, config.csv_headers, config.score_fields);
      if (!hidden.ok) return NextResponse.json({ error: hidden.error }, { status: 400 });
      await db.execute({ sql: `UPDATE config SET hidden_fields = ? WHERE id = 1`, args: [JSON.stringify(hidden.hidden)] });
    }

    if ('graderInstructions' in body) {
      const { graderInstructions } = body;
      await db.execute({
        sql: `UPDATE config SET grader_instructions = ? WHERE id = 1`,
        args: [typeof graderInstructions === 'string' ? graderInstructions.trim() || null : null],
      });
    }

    return NextResponse.json({ success: true });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
