export const dynamic = 'force-dynamic';

import { redirect } from 'next/navigation';
import { getServerSession, isAdminEmail } from '@/lib/auth';
import AccountBar from '@/components/AccountBar';
import NotAllowed from '@/components/NotAllowed';

export default async function SetupLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/setup');
  if (!isAdminEmail(session.email)) {
    return <NotAllowed email={session.email} message="Only UMA admins can set up a recruitment round." />;
  }
  return (
    <>
      <AccountBar email={session.email} />
      {children}
    </>
  );
}
