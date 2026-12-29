export const dynamic = 'force-dynamic';

import Card from '@/components/ui/Card';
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
    <div className="min-h-screen bg-gray-50 flex items-center justify-center px-4">
      <Card className="w-full max-w-sm p-8">
        <h1 className="text-2xl font-bold text-gray-900 mb-2">UMA Recruitment</h1>
        <p className="text-gray-500 text-sm mb-6">
          Sign in with the Google account the admins added you with (your Berkeley email works).
        </p>
        {error && <div className="mb-4"><StatusBanner message={error} type="error" /></div>}
        {sp.signedOut && !error && <div className="mb-4"><StatusBanner message="You're signed out." type="info" /></div>}
        <a
          href={startUrl}
          className="flex items-center justify-center gap-3 w-full border border-gray-300 rounded-lg py-3 text-sm font-medium text-gray-700 bg-white hover:bg-gray-50"
        >
          <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
            <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.7 13.3l7.9 6.1C12.5 13.6 17.8 9.5 24 9.5z"/>
            <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.7 6c4.5-4.2 6.9-10.3 6.9-17.7z"/>
            <path fill="#FBBC05" d="M10.6 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C1 16.6 0 20.2 0 24s1 7.4 2.7 10.7l7.9-6.1z"/>
            <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.7-6c-2.1 1.4-4.9 2.3-8.2 2.3-6.2 0-11.5-4.1-13.4-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z"/>
          </svg>
          Sign in with Google
        </a>
      </Card>
    </div>
  );
}
