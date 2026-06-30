import { auth } from '@/auth';
import { isAdminSession } from '@/lib/admin-access';
import { redirect } from 'next/navigation';
import AdminChatPage from '../_components/AdminChatPage';

export default async function AdminChatRoutePage() {
  const session = await auth();

  if (!(await isAdminSession(session))) {
    redirect('/admin_chatbot/denied');
  }

  return <AdminChatPage />;
}
