import ChatApp from '@/components/ChatApp';

// Client-facing chatbot. Rendered stripped-down (no header avatar/title/
// subtitle/menu, no dev-tools indicator) because it is embedded as the
// floating overlay widget on the host page (see /public/test.html).
export default function ChatPage() {
  return <ChatApp />;
}
