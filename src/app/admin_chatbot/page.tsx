import ChatApp from '@/components/ChatApp';
import { auth } from '@/auth';

// Admin full-page view: all features and chrome, including the header
// avatar/title/subtitle/menu and the Next.js dev-tools indicator. Access is
// gated by middleware (Okta sign-in + admin group membership).
export default async function AdminChatPage() {
  const session = await auth();
  return <ChatApp admin adminEmail={session?.user?.email ?? null} />;
}
