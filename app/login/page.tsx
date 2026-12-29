export const dynamic = 'force-dynamic';

import StatusBanner from '@/components/StatusBanner';
import { safeNext } from '@/lib/session';

const ERRORS: Record<string, string> = {
  config: 'Google sign-in is not set up on the server yet. Ask an admin to add the Google settings.',
  cancelled: 'Sign-in was cancelled.',
  state: 'Your sign-in expired or came from another tab. Please try again.',
  google: "Google couldn't confirm your account. Please try again.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string; signedOut?: string }>;
}) {
  const sp = await searchParams;
  const next = safeNext(sp.next) ?? '/';
  const error = sp.error ? ERRORS[sp.error] ?? ERRORS.google : null;
  const startUrl = `/api/auth/google/start?next=${encodeURIComponent(next)}`;

  return (
    <main className="uma-gradient min-h-screen flex flex-col px-6 py-8 sm:px-12 sm:py-10 text-white">
      <p className="text-sm font-light tracking-wide opacity-90">Undergraduate Marketing Association · UC Berkeley</p>
      <div className="mt-auto w-full max-w-md self-end text-right">
        <h1 className="text-[7rem] sm:text-[9rem] font-normal leading-[0.8] tracking-tighter">uma</h1>
        <p className="mt-3 text-2xl font-light">recruitment</p>
        <p className="mt-4 text-sm font-light opacity-90">
          Sign in with the Google account the admins added you with. Your Berkeley email works.
        </p>
        {error && <div className="mt-4 text-left"><StatusBanner message={error} type="error" /></div>}
        {sp.signedOut && !error && <div className="mt-4 text-left"><StatusBanner message="You're signed out." type="info" /></div>}
        <div className="mt-6 flex justify-end">
        <a
          href={startUrl}
          className="inline-flex items-center gap-3 rounded-full bg-white px-6 py-3 text-sm text-gray-800 hover:bg-uma-cream"
        >
          <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
            <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.7 13.3l7.9 6.1C12.5 13.6 17.8 9.5 24 9.5z"/>
            <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.7 6c4.5-4.2 6.9-10.3 6.9-17.7z"/>
            <path fill="#FBBC05" d="M10.6 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C1 16.6 0 20.2 0 24s1 7.4 2.7 10.7l7.9-6.1z"/>
            <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.7-6c-2.1 1.4-4.9 2.3-8.2 2.3-6.2 0-11.5-4.1-13.4-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z"/>
          </svg>
          Sign in with Google
        </a>
        </div>
      </div>
    </main>
  );
}
