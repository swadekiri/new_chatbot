import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { chatMessages, conversations } from '@/db/schema';
import { and, asc, eq } from 'drizzle-orm';
import { getOrCreateSession } from '@/lib/session';

// GET — load messages for a conversation (scoped to current session)
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const conversationId = searchParams.get('conversationId');
  if (!conversationId) return NextResponse.json([], { status: 400 });

  const sessionId = await getOrCreateSession();

  // Verify conversation belongs to this session
  const [conv] = await db
    .select()
    .from(conversations)
    .where(and(eq(conversations.id, conversationId), eq(conversations.sessionId, sessionId)));
  if (!conv) return NextResponse.json([], { status: 403 });

  const msgs = await db
    .select()
    .from(chatMessages)
    .where(eq(chatMessages.conversationId, conversationId))
    .orderBy(asc(chatMessages.createdAt));

  // Convert DB rows → UIMessage format expected by useChat
  const uiMessages = msgs.map((m) => ({
    id: String(m.id),
    role: m.role,
    parts: [{ type: 'text', text: m.content }],
    createdAt: m.createdAt,
  }));

  return NextResponse.json(uiMessages);
}
