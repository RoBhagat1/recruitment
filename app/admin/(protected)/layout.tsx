import { redirect } from 'next/navigation';
import { getServerSession, isAdminEmail } from '@/lib/auth';
import AccountBar from '@/components/AccountBar';
import NotAllowed from '@/components/NotAllowed';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/dashboard');
  if (!isAdminEmail(session.email)) {
    return <NotAllowed email={session.email} message="Only UMA admins can open the dashboard." />;
  }
  return (
    <>
      <AccountBar email={session.email} />
      {children}
    </>
  );
}
