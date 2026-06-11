import { NextResponse } from 'next/server';
import { db } from '@/db';
import { chatMessages, conversations } from '@/db/schema';
import { and, eq } from 'drizzle-orm';
import { getOrCreateSession } from '@/lib/session';

// PATCH — end a conversation without deleting its history
export async function PATCH(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const sessionId = await getOrCreateSession();

  const [conversation] = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(and(eq(conversations.id, id), eq(conversations.sessionId, sessionId)));

  if (!conversation) {
    return NextResponse.json({ error: 'Conversation not found' }, { status: 404 });
  }

  const [updated] = await db
    .update(conversations)
    .set({ endedAt: new Date() })
    .where(eq(conversations.id, id))
    .returning();

  return NextResponse.json(updated);
}

// DELETE — delete a conversation (only if it belongs to the current session)
export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const sessionId = await getOrCreateSession();

  const [conversation] = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(and(eq(conversations.id, id), eq(conversations.sessionId, sessionId)));

  if (!conversation) {
    return NextResponse.json({ error: 'Conversation not found' }, { status: 404 });
  }

  await db.delete(chatMessages).where(eq(chatMessages.conversationId, id));
  await db.delete(conversations).where(eq(conversations.id, id));

  return NextResponse.json({ success: true });
}
