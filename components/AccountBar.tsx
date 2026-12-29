export default function AccountBar({ email }: { email: string }) {
  return (
    <div className="flex justify-end items-center gap-3 px-4 py-2 text-xs text-gray-500 bg-white border-b border-gray-200">
      <span>Signed in as {email}</span>
      <form method="post" action="/api/auth/logout">
        <button type="submit" className="text-indigo-600 hover:underline">Sign out</button>
      </form>
    </div>
  );
}
