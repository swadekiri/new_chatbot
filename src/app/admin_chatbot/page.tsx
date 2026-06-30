import { auth } from '@/auth';
import { isAdminSession } from '@/lib/admin-access';
import { redirect } from 'next/navigation';
import AdminDashboardClient from './_components/AdminDashboardClient';

export default async function AdminDashboardPage() {
  const session = await auth();

  if (!(await isAdminSession(session))) {
    redirect('/admin_chatbot/denied');
  }

  return <AdminDashboardClient />;
}
