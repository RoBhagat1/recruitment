'use client';

import { clearAllDrafts } from '@/lib/draft';

// Signing out also clears unsubmitted grading drafts from this browser, so the
// next person on a shared computer can't read them
export default function SignOutButton() {
  return (
    <form method="post" action="/api/auth/logout" onSubmit={() => { try { clearAllDrafts(window.localStorage); } catch { /* blocked */ } }}>
      <button
        type="submit"
        className="rounded-full border border-white/80 px-3 py-1 text-xs text-white hover:bg-white/15 cursor-pointer"
      >
        sign out
      </button>
    </form>
  );
}
