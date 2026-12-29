import Card from '@/components/ui/Card';

export default function NotAllowed({ email, message }: { email: string; message: string }) {
  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center px-4">
      <Card className="w-full max-w-sm p-8 text-center">
        <h1 className="text-2xl font-light text-uma-rust mb-2">No access</h1>
        <p className="text-gray-600 text-sm mb-1">{message}</p>
        <p className="text-gray-400 text-xs mb-6">Signed in as {email}</p>
        <form method="post" action="/api/auth/logout">
          <button type="submit" className="text-sm text-indigo-600 hover:underline">
            Sign out and use a different Google account
          </button>
        </form>
      </Card>
    </div>
  );
}
