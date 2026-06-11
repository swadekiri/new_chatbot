import { NextResponse } from 'next/server';
import { db } from '@/db';
import { chatMessages, conversations } from '@/db/schema';
import { eq, desc } from 'drizzle-orm';
import { getOrCreateSession } from '@/lib/session';

const CONSENT_VERSION = 'byuh-chatbot-lead-capture-v1';
const LEAD_CAPTURE_ACKNOWLEDGEMENT =
  'Thank you for understanding the BYU - Hawaii chatbot in terms of free of use and appropriate use of IT resources.';
const LEAD_CAPTURE_ACKNOWLEDGEMENT_TRANSLATIONS: Record<string, string> = {
  Tagalog:
    'Salamat sa pag-unawa sa BYU-Hawaii chatbot kaugnay ng libreng paggamit nito at angkop na paggamit ng IT resources.',
  Spanish:
    'Gracias por comprender el chatbot de BYU-Hawaii en cuanto a su uso gratuito y al uso apropiado de los recursos de TI.',
  Japanese:
    'BYU-Hawaiiチャットボットの無料利用およびITリソースの適切な利用についてご理解いただきありがとうございます。',
  Korean:
    'BYU-Hawaii 챗봇의 무료 사용과 IT 자원의 적절한 사용에 대해 이해해 주셔서 감사합니다.',
};

function formatConversationDate(date: Date): string {
  return date.toLocaleDateString('en-CA', { timeZone: 'Pacific/Honolulu' });
}

function normalizeLeadContact(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, 120) : '';
}

function normalizeTargetLanguage(value: unknown): string | null {
  if (typeof value !== 'string') return null;

  const normalized = value.trim();
  if (!normalized || /^en(?:glish)?$/i.test(normalized)) return null;

  return normalized.slice(0, 40);
}

function formatLeadCaptureAcknowledgement(targetLanguage: string | null): string {
  const translation = targetLanguage
    ? LEAD_CAPTURE_ACKNOWLEDGEMENT_TRANSLATIONS[targetLanguage]
    : undefined;

  if (!translation) return LEAD_CAPTURE_ACKNOWLEDGEMENT;

  return `${LEAD_CAPTURE_ACKNOWLEDGEMENT}\n---\n${translation}`;
}

function isValidLeadContact(value: string): boolean {
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const studentIdPattern = /^[a-zA-Z0-9-]{4,30}$/;
  return emailPattern.test(value) || studentIdPattern.test(value);
}

// GET — list all conversations for the current session
export async function GET() {
  const sessionId = await getOrCreateSession();
  const list = await db
    .select()
    .from(conversations)
    .where(eq(conversations.sessionId, sessionId))
    .orderBy(desc(conversations.createdAt));
  return NextResponse.json(list);
}

// POST — create a new conversation for the current session after lead capture
export async function POST(req: Request) {
  const sessionId = await getOrCreateSession();
  const body = await req.json().catch(() => ({}));
  const leadContact = normalizeLeadContact(body.leadContact);
  const targetLanguage = normalizeTargetLanguage(body.targetLanguage);
  const consentAccepted = body.consentAccepted === true;

  if (!isValidLeadContact(leadContact)) {
    return NextResponse.json(
      { error: 'A valid BYUH email address or student ID is required.' },
      { status: 400 }
    );
  }

  if (!consentAccepted) {
    return NextResponse.json(
      { error: 'Consent is required before starting a chat.' },
      { status: 400 }
    );
  }

  const [conv] = await db
    .insert(conversations)
    .values({
      sessionId,
      leadContact,
      targetLanguage,
      title: formatConversationDate(new Date()),
      consentVersion: CONSENT_VERSION,
      consentAcceptedAt: new Date(),
    })
    .returning();

  await db.insert(chatMessages).values({
    conversationId: conv.id,
    role: 'assistant',
    content: formatLeadCaptureAcknowledgement(targetLanguage),
  });

  return NextResponse.json(conv);
}
