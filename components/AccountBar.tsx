import Link from 'next/link';
import SignOutButton from '@/components/SignOutButton';

export default function AccountBar({ email }: { email: string }) {
  return (
    <header className="uma-gradient text-white">
      <div className="flex items-center gap-4 px-5 py-3">
        <Link href="/" className="flex items-baseline gap-2 text-white">
          <span className="text-2xl font-normal leading-none tracking-tight">uma</span>
          <span className="text-sm font-light opacity-90">recruitment</span>
        </Link>
        <span className="ml-auto hidden sm:inline text-xs font-light opacity-90">Signed in as {email}</span>
        <SignOutButton />
      </div>
    </header>
  );
}
