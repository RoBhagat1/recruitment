export const dynamic = 'force-dynamic';

import { redirect } from 'next/navigation';
import { getServerSession, findGraderByEmail, isAdminEmail } from '@/lib/auth';
import { initDb } from '@/lib/db';
import AccountBar from '@/components/AccountBar';
import NotAllowed from '@/components/NotAllowed';

export default async function GradeLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/grade');
  await initDb();
  const grader = await findGraderByEmail(session.email);
  if (!grader) {
    // Admins who aren't grading this round belong on the dashboard, not a dead end
    if (isAdminEmail(session.email)) redirect('/admin/dashboard');
    return (
      <NotAllowed
        email={session.email}
        message="This Google account isn't on the grader list for this round. Sign in with the email the admins added you with, or ask them to add this one."
      />
    );
  }
  return (
    <>
      <AccountBar email={session.email} />
      {children}
    </>
  );
}
