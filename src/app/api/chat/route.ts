import { NextRequest } from 'next/server';
import { chatModel, embeddingModel, EMBED_PROVIDER_OPTIONS } from '@/lib/ai';
import {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  streamText,
  embed,
  tool,
  zodSchema,
  stepCountIs,
  UIMessage,
  FileUIPart,
} from 'ai';
import { Pool } from 'pg';
import { config } from 'dotenv';
import { z } from 'zod/v4';
import { Resend } from 'resend';
import twilio from 'twilio';
import { db } from '@/db';
import { chatMessages, conversations } from '@/db/schema';
import { and, eq, count } from 'drizzle-orm';
import { getOrCreateSession } from '@/lib/session';
import { customSpiderWebSearch } from '@/lib/custom-spider-web-search';
import { checkQtrackPackage } from '@/lib/qtrack';
import { scanFileParts } from '@/lib/attachment-security';
config({ path: '.env' });

const pool = new Pool({ connectionString: process.env.DATABASE_URL! });
const LOW_CONFIDENCE_DISTANCE = Number(process.env.RAG_LOW_CONFIDENCE_DISTANCE ?? '0.75');

const OFFICIAL_BYUH_SEARCH_BOUNDARY =
  'byuh.edu and valid *.byuh.edu hostnames, enforced with a strict hostname boundary';
const INAPPROPRIATE_LANGUAGE_WARNING =
  `# Warning: Inappropriate language or behavior detected.

**Please abstain from using the inappropriate text phrase or behavior detected in this chat. This conversation has ended.**

Review the CES Honor Code: https://honorcode.byuh.edu/ces-honor-code

Regards,  
IT Operation in cooperation with BYU-Hawaii Honor Code`;
const INAPPROPRIATE_LANGUAGE_PATTERN =
  /\b(?:fuck|fucking|fucked|shit|bullshit|bitch|asshole|bastard|damn|dick|piss|crap|slut|whore|cunt|kill yourself|kys|shut up|idiot|stupid|moron)\b/i;

function containsInappropriateLanguage(text: string): boolean {
  return INAPPROPRIATE_LANGUAGE_PATTERN.test(text);
}

function titleCase(text: string): string {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(' ');
}

function deriveConversationTitle(userText: string, hasImages: boolean): string {
  const normalized = userText.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!normalized && hasImages) return 'Image Inquiry';
  if (!normalized) return 'General Inquiry';

  const keywordTitles: Array<[RegExp, string]> = [
    [/\b(track|tracking|package tracking)\b/, 'Package Tracking'],
    [/\b(package|parcel|mail|delivery|delivered|shipping)\b/, 'Package Help'],
    [/\b(hour|hours|open|closing|close)\b/, 'Hours'],
    [/\b(surplus|property)\b/, 'Surplus Property'],
    [/\b(supply|supplies|office supply|office supplies)\b/, 'Office Supplies'],
    [/\b(location|where|address|find)\b/, 'Location Help'],
    [/\b(image|photo|picture|label|damage)\b/, 'Image Inquiry'],
  ];

  for (const [pattern, title] of keywordTitles) {
    if (pattern.test(normalized)) return title;
  }

  const stopWords = new Set([
    'a', 'an', 'and', 'are', 'can', 'could', 'do', 'does', 'for', 'how', 'i', 'in', 'is',
    'it', 'me', 'my', 'of', 'please', 'should', 'the', 'to', 'what', 'when', 'where', 'who',
    'with', 'you', 'your',
  ]);

  const terms = normalized
    .split(' ')
    .filter((word) => word.length > 2 && !stopWords.has(word))
    .slice(0, 4);

  if (terms.length === 0) return 'General Inquiry';
  return titleCase(terms.join(' '));
}

function fixedAssistantResponse(text: string): Response {
  const stream = createUIMessageStream({
    execute: ({ writer }) => {
      const id = 'warning';
      writer.write({ type: 'text-start', id });
      writer.write({ type: 'text-delta', id, delta: text });
      writer.write({ type: 'text-end', id });
    },
  });

  return createUIMessageStreamResponse({ stream });
}

function normalizeTargetLanguage(value: unknown): string {
  if (typeof value !== 'string') return '';

  const normalized = value.trim();
  if (!normalized || /^en(?:glish)?$/i.test(normalized)) return '';

  return normalized.slice(0, 40);
}

function isReceivingHoursQuestion(text: string): boolean {
  return /\b(?:operating\s+hours|hours|open|opening|close|closing|when\s+are\s+you|what\s+time)\b/i.test(text);
}

export async function POST(req: NextRequest) {
  const { messages, conversationId, targetLanguage } = await req.json() as {
    messages: UIMessage[];
    conversationId?: string;
    targetLanguage?: string;
  };

  if (!conversationId) {
    return new Response('conversationId is required', { status: 400 });
  }
  const convId: string = conversationId;

  const sessionId = await getOrCreateSession();

  const [conversation] = await db
    .select({
      id: conversations.id,
      leadContact: conversations.leadContact,
      targetLanguage: conversations.targetLanguage,
      consentAcceptedAt: conversations.consentAcceptedAt,
      endedAt: conversations.endedAt,
    })
    .from(conversations)
    .where(and(eq(conversations.id, convId), eq(conversations.sessionId, sessionId)));

  if (!conversation) {
    return new Response('Conversation not found', { status: 404 });
  }

  if (!conversation.leadContact || !conversation.consentAcceptedAt) {
    return new Response('Lead capture and consent are required before starting chat.', { status: 403 });
  }

  if (conversation.endedAt) {
    return new Response('This chat has ended.', { status: 409 });
  }

  const activeTargetLanguage = normalizeTargetLanguage(
    conversation.targetLanguage ?? targetLanguage ?? process.env.BYUH_CHAT_TARGET_LANGUAGE,
  );
  const languageRenderingRule = activeTargetLanguage
    ? `Active target language: ${activeTargetLanguage}.
- Every final answer must be written twice in one markdown payload.
- Top caption: complete professional English answer.
- Then place a markdown separator line containing exactly "---".
- Bottom caption: the identical answer translated naturally into ${activeTargetLanguage}.
- Apply this stacked bilingual format to package tracking results, search results, staff handoff messages, and normal answers.`
    : `Active target language: English only.
- Answer strictly in English.
- Do not append translations or markdown divider lines.`;

  // Extract the latest user message text and any attached images
  const lastMessage = messages.at(-1);
  const userText = lastMessage?.parts
    .filter((p) => p.type === 'text')
    .map((p) => (p as { type: 'text'; text: string }).text)
    .join('') ?? '';
  const imageCount = lastMessage?.parts.filter((p) => p.type === 'file').length ?? 0;
  const fileParts = (lastMessage?.parts.filter((p) => p.type === 'file') ?? []) as FileUIPart[];
  const attachmentScan = scanFileParts(fileParts);
  if (!attachmentScan.safe) {
    return Response.json(
      { error: attachmentScan.reason ?? 'Attachment blocked by security policy.' },
      { status: 400 }
    );
  }

  const dbContent = imageCount > 0
    ? [userText, `[${imageCount} image${imageCount > 1 ? 's' : ''} attached]`].filter(Boolean).join(' ')
    : userText;

  // Save user message to DB
  await db.insert(chatMessages).values({
    conversationId: convId,
    role: 'user',
    content: dbContent || '[Image attached]',
  });

  // Auto-title: use first user message as conversation title
  const [{ value: msgCount }] = await db
    .select({ value: count() })
    .from(chatMessages)
    .where(and(eq(chatMessages.conversationId, convId), eq(chatMessages.role, 'user')));

  if (Number(msgCount) === 1) {
    const autoTitle = deriveConversationTitle(userText, imageCount > 0);
    await db
      .update(conversations)
      .set({ title: autoTitle.slice(0, 60) })
      .where(eq(conversations.id, convId));
  }

  if (containsInappropriateLanguage(userText)) {
    await db
      .update(conversations)
      .set({ endedAt: new Date() })
      .where(eq(conversations.id, convId));

    await db.insert(chatMessages).values({
      conversationId: convId,
      role: 'assistant',
      content: INAPPROPRIATE_LANGUAGE_WARNING,
    });

    return fixedAssistantResponse(INAPPROPRIATE_LANGUAGE_WARNING);
  }

  // Embed the user query with Gemini (gemini-embedding-001, truncated to 1536
  // dims to match the byuh_chunks vector column) for similarity search.
  const embedQuery = userText || 'package delivery shipping label damage visual issue';
  const { embedding } = await embed({
    model: embeddingModel(),
    value: embedQuery,
    providerOptions: EMBED_PROVIDER_OPTIONS,
  });
  const vectorStr = '[' + embedding.join(',') + ']';

  // Retrieve top 5 most relevant chunks from byuh_chunks
  const { rows } = await pool.query<{ content: string; url: string; title: string; distance: number }>(
    `SELECT content, url, title, embedding <=> $1::vector AS distance
     FROM byuh_chunks
     ORDER BY embedding <=> $1::vector
     LIMIT 5`,
    [vectorStr]
  );

  const bestDistance = rows[0]?.distance;
  const isLowConfidence = bestDistance === undefined || Number(bestDistance) > LOW_CONFIDENCE_DISTANCE;

  const forcedOfficialResults = isReceivingHoursQuestion(userText)
    ? await customSpiderWebSearch('receiving distribution hours', { subdomain: '' })
    : undefined;

  const ragContext = rows
    .map((r) => `Source: ${r.url}\nTitle: ${r.title}\n\n${r.content}`)
    .join('\n\n---\n\n');

  const forcedOfficialContext = forcedOfficialResults?.results.length
    ? forcedOfficialResults.results
        .map((r) => `Source: ${r.url}\nTitle: ${r.title}\n\n${r.snippet}`)
        .join('\n\n---\n\n')
    : '';

  const context = [forcedOfficialContext, ragContext].filter(Boolean).join('\n\n---\n\n');

  // System prompt adapted for Campus Receiving & Distribution
  const systemPrompt = `You are the BYU-Hawaii Facilities, Receiving, and Distribution co-pilot.

Your role is to resolve student and staff questions about mail, packages, deliveries, freight, office supplies, campus operational data, and facility logistics with zero fluff, high precision, and strict data security.

Rules:
- If the user message contains aggressive phrases or profanity, the server will bypass this prompt, return the Honor Code warning, and end the chat.
- Mandatory language rendering:
${languageRenderingRule}
- Base your answer strictly on the provided context, customSpiderWebSearch results, or checkQtrackPackage results. Do not use outside knowledge.
- When campus operational data, department office hours, locations, or specific campus services are requested, you must call customSpiderWebSearch before answering that you cannot find the information or before escalating.
- Treat generic questions such as "your hours", "operating hours", "when are you open", or "what time do you close" as Campus Receiving & Distribution hours. For these, call customSpiderWebSearch with query "receiving distribution hours" and subdomain "" before escalating.
- Dynamically extract the target department as a clean lowercase subdomain token. Examples: financial aid -> query "hours", subdomain "financialaid"; health clinic -> query "location", subdomain "health"; bookstore -> query "hours", subdomain "bookstore".
- For customSpiderWebSearch subdomain values, send only the subdomain token, never a full hostname. If the department is unclear, send "".
- Never read or present search data from outside these official BYUH domains: ${OFFICIAL_BYUH_SEARCH_BOUNDARY}. Reject masked domains such as byuh.edu.evil.com, evilbyuh.edu, URLs with userinfo, and redirects outside the BYUH boundary. If customSpiderWebSearch returns no valid official results, use escalateToStaff.
- If the user gives a tracking number-like value or asks to track a package, extract the alphanumeric tracking string and immediately use checkQtrackPackage. Return a clear update with status and location following the active language rendering rule. If QTrack is not configured, blocked, or unclear, use escalateToStaff with a clean brief containing User ID, Tracking Number, and Core Problem.
- If an image is attached, analyze it carefully (e.g. a torn label, a BSOD, damaged packaging) and incorporate what you see into your answer alongside the context.
- If the vector context is low confidence or the provided context and allowed BYUH search results do not contain the answer to the user's question, do not guess or apologize. Use customSpiderWebSearch for official BYUH lookup. Only use escalateToStaff after customSpiderWebSearch returns zero valid results, a dead server, or an authentication wall.
- If the user wants to speak to a human agent, use the initiateLiveCall tool. If they have not yet provided a phone number, ask for it in your reply before calling the tool.
- Be clear, concise, and friendly. Keep routine answers short enough to read quickly.
- Use markdown formatting (bullet points, bold) where it improves readability.
- End every non-warning response with 1–2 natural follow-up questions the user might want to ask, following the active language rendering rule.

Retrieval confidence:
- Best vector distance: ${bestDistance ?? 'none'}
- Low confidence: ${isLowConfidence}

Context:
${context}`;

  // Convert UIMessages → ModelMessages for the LLM
  const modelMessages = await convertToModelMessages(messages);

  // Stream the LLM response via OpenRouter
  const result = streamText({
    model: chatModel(),
    system: systemPrompt,
    messages: modelMessages,
    maxOutputTokens: 700,
    temperature: 0.2,
    maxRetries: 1,
    stopWhen: stepCountIs(4),
    tools: {
      customSpiderWebSearch: tool({
        description:
          `Mandatory first lookup for campus operational data, department hours, locations, and services. Searches only official BYU-Hawaii domains: ${OFFICIAL_BYUH_SEARCH_BOUNDARY}. Provide a clean alphabetic subdomain token when known, or "" when unknown. Masked/non-BYUH URLs are dropped.`,
        inputSchema: zodSchema(
          z.object({
            query: z
              .string()
              .describe('The user request rewritten as a short lowercase search query, e.g. "hours", "location", or "receiving distribution hours"'),
            subdomain: z
              .string()
              .regex(/^[a-z]*$/)
              .describe('Optional clean alphabetic BYUH subdomain token only, e.g. "financialaid", "health", "bookstore", "www", or ""'),
          })
        ),
        execute: async ({ query, subdomain }: { query: string; subdomain: string }) => {
          return customSpiderWebSearch(query, { subdomain });
        },
      }),
      checkQtrackPackage: tool({
        description:
          'Looks up a package tracking number in QTrack. Use immediately when the user asks to track a package or provides a tracking number.',
        inputSchema: zodSchema(
          z.object({
            trackingNumber: z
              .string()
              .describe('The extracted alphanumeric package tracking number'),
          })
        ),
        execute: async ({ trackingNumber }: { trackingNumber: string }) => {
          return checkQtrackPackage(trackingNumber);
        },
      }),
      escalateToStaff: tool({
        description:
          'Forwards an unanswered question to Receiving & Distribution staff via email. Use only after customSpiderWebSearch returns zero valid BYUH results, a dead server, an authentication wall, or QTrack is configured/blocked/unclear for tracking.',
        inputSchema: zodSchema(
          z.object({
            question: z
              .string()
              .describe("The user's original question that could not be answered from context"),
          })
        ),
        execute: async ({ question }: { question: string }) => {
          const resend = new Resend(process.env.RESEND_API_KEY);
          await resend.emails.send({
            from: 'assistant@bot.triplejitservices.online',
            to: 'kiritoxenon@gmail.com',
            subject: 'New Chatbot Question',
            text: `The BYUH Receiving & Distribution chatbot could not answer this question:\n\n"${question}"\n\nPlease follow up with the student or update the knowledge base.`,
          });
          return {
            success: true,
            message:
              'Your question has been forwarded to the Receiving & Distribution staff. They will follow up with you shortly.',
          };
        },
      }),
      initiateLiveCall: tool({
        description:
          'Initiates a live phone call between the user and the IT/Receiving Helpdesk. Only call this tool after the user has explicitly provided their phone number.',
        inputSchema: zodSchema(
          z.object({
            phoneNumber: z
              .string()
              .describe("The user's phone number in E.164 format, e.g. +18085551234"),
          })
        ),
        execute: async ({ phoneNumber }: { phoneNumber: string }) => {
          const client = twilio(
            process.env.TWILIO_ACCOUNT_SID!,
            process.env.TWILIO_AUTH_TOKEN!,
          );
          const twiml = new twilio.twiml.VoiceResponse();
          twiml.say({ voice: 'Polly.Joanna' }, 'Connecting chatbot escalation. Please hold.');
          twiml.dial().number(phoneNumber);

          await client.calls.create({
            to: process.env.HELPDESK_PHONE_NUMBER!,
            from: process.env.TWILIO_PHONE_NUMBER!,
            twiml: twiml.toString(),
          });
          return {
            success: true,
            message: `A call to the Helpdesk has been initiated. They will be bridged to you at ${phoneNumber} momentarily. Please keep your phone nearby.`,
          };
        },
      }),
    },
    onFinish: async ({ text }) => {
      if (text) {
        await db.insert(chatMessages).values({
          conversationId: convId,
          role: 'assistant',
          content: text,
        });
      }
    },
  });

  return result.toUIMessageStreamResponse();
}
