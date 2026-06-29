import { NextRequest, NextResponse } from 'next/server';
import { embeddingModel, EMBED_PROVIDER_OPTIONS } from '@/lib/ai';
import { embed } from 'ai';
import { Resend } from 'resend';
import { config } from 'dotenv';
import { Webhook } from 'svix';
import { db } from '@/db';
import { byuhChunks } from '@/db/schema';
config({ path: '.env' });

const resend = new Resend(process.env.RESEND_API_KEY);

function parseUnsignedPayload(rawBody: string): unknown {
  try {
    return JSON.parse(rawBody);
  } catch (err) {
    console.error('[webhook] Failed to parse JSON body:', err);
    throw err;
  }
}

export async function POST(req: NextRequest) {
  // Read raw body for signature verification
  const rawBody = await req.text();

  const webhookSecret = process.env.RESEND_WEBHOOK_SECRET;
  let payload: unknown;

  try {
    if (webhookSecret) {
      const webhook = new Webhook(webhookSecret);
      payload = webhook.verify(rawBody, {
        'svix-id': req.headers.get('svix-id') ?? '',
        'svix-timestamp': req.headers.get('svix-timestamp') ?? '',
        'svix-signature': req.headers.get('svix-signature') ?? '',
      });
    } else {
      console.warn('[webhook] RESEND_WEBHOOK_SECRET is not configured; accepting unsigned webhook payload.');
      payload = parseUnsignedPayload(rawBody);
    }
  } catch (err) {
    console.error('[webhook] Signature verification or JSON parsing failed:', err);
    return NextResponse.json({ 
      error: 'Webhook verification failed',
      details: err instanceof Error ? err.message : String(err) 
    }, { status: 400 });
  }

  console.log('[webhook] Full payload:', JSON.stringify(payload, null, 2));

  const p = payload as Record<string, unknown>;

  // Only handle email.received events
  if (p.type !== 'email.received') {
    console.log('[webhook] Ignoring event type:', p.type);
    return NextResponse.json({ received: true }, { status: 200 });
  }

  const data = (p.data && typeof p.data === 'object' ? p.data : {}) as Record<string, unknown>;
  const emailId = typeof data.email_id === 'string' ? data.email_id : null;
  const subject = typeof data.subject === 'string' ? data.subject : 'Staff Update';

  if (!emailId) {
    console.warn('[webhook] No email_id in payload — cannot fetch email body.');
    return NextResponse.json({ received: true }, { status: 200 });
  }

  console.log('[webhook] Fetching email content for id:', emailId);

  // Fetch the actual email body via Resend API
  let text = '';
  try {
    const result = await resend.emails.receiving.get(emailId);
    console.log('[webhook] Email fetch result:', JSON.stringify(result, null, 2));

    const email = result.data as Record<string, unknown> | null;
    if (email && typeof email.text === 'string' && email.text.trim()) {
      text = email.text.trim();
    } else if (email && typeof email.html === 'string' && email.html.trim()) {
      // Fallback: strip HTML tags if only HTML body available
      text = email.html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    }
  } catch (err) {
    console.error('[webhook] Failed to fetch email content:', err);
    return NextResponse.json({ received: true }, { status: 200 });
  }

  if (!text) {
    console.warn('[webhook] Email body is empty after fetching — skipping DB insert.');
    return NextResponse.json({ received: true }, { status: 200 });
  }

  // Extract the original question — it sits between the two known landmark phrases
  const LANDMARK_START = 'could not answer this question:';
  const LANDMARK_END = 'Please follow up with the student';
  const startIdx = text.toLowerCase().indexOf(LANDMARK_START.toLowerCase());
  const endIdx = text.indexOf(LANDMARK_END);
  const questionTitle =
    startIdx !== -1 && endIdx !== -1 && endIdx > startIdx
      ? text.slice(startIdx + LANDMARK_START.length, endIdx).replace(/["\r\n]/g, '').trim()
      : subject;

  // Scrub quoted reply thread — keep only the staff's new reply
  let cleanText = text;
  const markers = [/On\s[\s\S]*?wrote:/i, /---Original Message---/i, /From:[\s\S]*?assistant@bot/i];
  for (const marker of markers) {
    if (cleanText.match(marker)) {
      cleanText = cleanText.split(marker)[0];
      break;
    }
  }
  cleanText = cleanText.trim();

  if (!cleanText) {
    console.warn('[webhook] Clean text is empty after scrubbing — skipping DB insert.');
    return NextResponse.json({ received: true }, { status: 200 });
  }

  console.log('[webhook] Question (title):', questionTitle);
  console.log('[webhook] Answer (content):', cleanText);

  // Combine question + answer so the vector captures both halves of the Q&A pair
  const embedText = `Question: ${questionTitle}\nAnswer: ${cleanText}`;

  // Generate embedding and save to byuh_chunks
  console.log('[webhook] Generating embedding...');
  const { embedding } = await embed({
    model: embeddingModel(),
    value: embedText,
    providerOptions: EMBED_PROVIDER_OPTIONS,
  });

  console.log('[webhook] Inserting into DB...');
  try {
    await db.insert(byuhChunks).values({
      url: 'staff-update',
      title: questionTitle,
      content: cleanText,
      chunkIndex: 0,
      embedding,
    });
    console.log('[webhook] DB insert successful. Title:', questionTitle);
  } catch (dbErr) {
    console.error('[webhook] DB insert FAILED:', dbErr);
  }

  return NextResponse.json({ received: true }, { status: 200 });
}
