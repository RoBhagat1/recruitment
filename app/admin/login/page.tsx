import { redirect } from 'next/navigation';

// Old password page: admins now sign in with Google.
export default function AdminLoginPage() {
  redirect('/login?next=/admin/dashboard');
}
