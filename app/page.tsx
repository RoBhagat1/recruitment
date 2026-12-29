export const dynamic = 'force-dynamic';

import { redirect } from 'next/navigation';
import { initDb, getConfig } from '@/lib/db';
import { getServerSession, isAdminEmail } from '@/lib/auth';

export default async function RootPage() {
  const session = await getServerSession();
  if (!session) redirect('/login');
  if (!isAdminEmail(session.email)) redirect('/grade');

  let setupDone = false;
  try {
    await initDb();
    const config = await getConfig();
    setupDone = !!config && config.status !== 'setup';
  } catch {
    // DB not configured yet: go to setup
  }
  redirect(setupDone ? '/admin/dashboard' : '/setup');
}
