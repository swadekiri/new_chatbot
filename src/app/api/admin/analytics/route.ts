import { auth } from '@/auth';
import { db } from '@/db';
import { byuhChunks, chatMessages, conversations } from '@/db/schema';
import { isAdminSession } from '@/lib/admin-access';
import { asc, desc, gte, inArray, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';

const FALLBACK_PATTERN =
  /\b(not covered|not have enough|don't know|do not know|couldn't answer|could not answer|not sure|contact the relevant|contact .*office)\b/i;

const LOW_SIGNAL_MESSAGES = new Set([
  'aloha',
  'hello',
  'hey',
  'hi',
  'no',
  'nope',
  'ok',
  'okay',
  'thanks',
  'thank you',
  'yes',
  'yep',
]);

type MessageRow = {
  conversationId: string;
  role: string;
  content: string;
  createdAt: Date | null;
};

function clampRangeDays(value: string | null) {
  if (!value || value === 'all' || value === '0') return 0;

  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 0;

  return Math.min(Math.max(Math.trunc(parsed), 1), 90);
}

function normalizeQuestion(content: string) {
  return content
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[^\w\s?'-]/g, '')
    .trim()
    .slice(0, 140);
}

function getUsefulQuestion(content: string) {
  const text = content.trim();
  const normalized = normalizeQuestion(text);
  const lowSignalKey = normalized.replace(/[?'-]/g, '').trim();
  const words = normalized.split(/\s+/).filter(Boolean);

  if (!normalized || LOW_SIGNAL_MESSAGES.has(lowSignalKey)) return null;
  if (!text.includes('?') && words.length < 3) return null;

  return text.slice(0, 140);
}

function createDelta(current: number, previous: number) {
  return {
    current,
    previous,
    absolute: current - previous,
    percent: previous > 0 ? Math.round(((current - previous) / previous) * 100) : current > 0 ? 100 : 0,
  };
}

function getAverage(values: number[]) {
  if (!values.length) return 0;
  return Math.round(values.reduce((total, value) => total + value, 0) / values.length);
}

function groupMessages(rows: MessageRow[]) {
  const grouped = new Map<string, MessageRow[]>();

  for (const row of rows) {
    const current = grouped.get(row.conversationId) ?? [];
    current.push(row);
    grouped.set(row.conversationId, current);
  }

  return grouped;
}

function getResponseTimes(rows: MessageRow[]) {
  const responseTimes: number[] = [];

  rows.forEach((message, index) => {
    if (message.role !== 'user' || !message.createdAt) return;

    const nextAssistant = rows
      .slice(index + 1)
      .find((candidate) => candidate.role === 'assistant' && candidate.createdAt);

    if (nextAssistant?.createdAt) {
      responseTimes.push(nextAssistant.createdAt.getTime() - message.createdAt.getTime());
    }
  });

  return responseTimes;
}

function calculateMetrics(rows: MessageRow[], conversationCount: number) {
  const assistantMessages = rows.filter((message) => message.role === 'assistant');
  const fallbackMessages = assistantMessages.filter((message) => FALLBACK_PATTERN.test(message.content));
  const grouped = groupMessages(rows);
  const responseTimes = Array.from(grouped.values()).flatMap(getResponseTimes);

  return {
    totalConversations: conversationCount,
    totalMessages: rows.length,
    userMessages: rows.filter((message) => message.role === 'user').length,
    assistantMessages: assistantMessages.length,
    fallbackCount: fallbackMessages.length,
    successRate:
      assistantMessages.length > 0
        ? Math.round(((assistantMessages.length - fallbackMessages.length) / assistantMessages.length) * 100)
        : 0,
    fallbackRate:
      assistantMessages.length > 0
        ? Math.round((fallbackMessages.length / assistantMessages.length) * 100)
        : 0,
    averageResponseMs: getAverage(responseTimes),
  };
}

function getReviewStatus(rows: MessageRow[]) {
  const fallbackCount = rows.filter(
    (message) => message.role === 'assistant' && FALLBACK_PATTERN.test(message.content),
  ).length;

  if (fallbackCount > 0) return 'Needs review';
  if (rows.filter((message) => message.role === 'user').length >= 4) return 'Long thread';
  return 'Answered';
}

function summarize(content?: string) {
  const text = content?.trim() ?? '';
  return text ? text.slice(0, 96) : 'No message content';
}

export async function GET(req: Request) {
  const session = await auth();

  if (!(await isAdminSession(session))) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const url = new URL(req.url);
  const rangeDays = clampRangeDays(url.searchParams.get('rangeDays'));
  const now = new Date();
  const since = new Date(now);
  since.setDate(now.getDate() - rangeDays);
  const previousSince = new Date(now);
  previousSince.setDate(now.getDate() - rangeDays * 2);

  const comparisonConversations =
    rangeDays === 0
      ? await db.select().from(conversations).orderBy(desc(conversations.createdAt))
      : await db
          .select()
          .from(conversations)
          .where(gte(conversations.createdAt, previousSince))
          .orderBy(desc(conversations.createdAt));

  const currentConversations =
    rangeDays === 0
      ? comparisonConversations
      : comparisonConversations.filter((conversation) => {
          const createdAt = conversation.createdAt;
          return createdAt ? createdAt.getTime() >= since.getTime() : false;
        });

  const previousConversations =
    rangeDays === 0
      ? []
      : comparisonConversations.filter((conversation) => {
          const createdAt = conversation.createdAt;
          return createdAt ? createdAt.getTime() < since.getTime() : false;
        });

  const comparisonIds = comparisonConversations.map((conversation) => conversation.id);
  const messageRows =
    comparisonIds.length > 0
      ? await db
          .select({
            conversationId: chatMessages.conversationId,
            role: chatMessages.role,
            content: chatMessages.content,
            createdAt: chatMessages.createdAt,
          })
          .from(chatMessages)
          .where(inArray(chatMessages.conversationId, comparisonIds))
          .orderBy(asc(chatMessages.createdAt))
      : [];

  const currentIds = new Set(currentConversations.map((conversation) => conversation.id));
  const previousIds = new Set(previousConversations.map((conversation) => conversation.id));
  const currentMessages = messageRows.filter((message) => currentIds.has(message.conversationId));
  const previousMessages = messageRows.filter((message) => previousIds.has(message.conversationId));
  const currentMetrics = calculateMetrics(currentMessages, currentConversations.length);
  const previousMetrics = calculateMetrics(previousMessages, previousConversations.length);
  const groupedCurrentMessages = groupMessages(currentMessages);

  const questionCounts = new Map<string, { question: string; count: number }>();
  const unansweredCounts = new Map<string, { question: string; count: number }>();

  for (const rows of groupedCurrentMessages.values()) {
    rows.forEach((message, index) => {
      if (message.role !== 'user') return;

      const question = getUsefulQuestion(message.content);
      if (!question) return;

      const key = normalizeQuestion(question);
      const current = questionCounts.get(key);
      questionCounts.set(key, { question: current?.question ?? question, count: (current?.count ?? 0) + 1 });

      const nextAssistant = rows.slice(index + 1).find((candidate) => candidate.role === 'assistant');
      if (nextAssistant && FALLBACK_PATTERN.test(nextAssistant.content)) {
        const unanswered = unansweredCounts.get(key);
        unansweredCounts.set(key, {
          question: unanswered?.question ?? question,
          count: (unanswered?.count ?? 0) + 1,
        });
      }
    });
  }

  const sourceItems = await db
    .select({
      url: byuhChunks.url,
      title: sql<string>`max(${byuhChunks.title})`,
      chunkCount: sql<number>`count(*)::int`,
      embeddedChunks: sql<number>`count(${byuhChunks.embedding})::int`,
    })
    .from(byuhChunks)
    .groupBy(byuhChunks.url)
    .orderBy(desc(sql<number>`count(*)`));

  const chunkSummary = sourceItems.reduce(
    (summary, item) => ({
      chunks: summary.chunks + Number(item.chunkCount ?? 0),
      embeddedChunks: summary.embeddedChunks + Number(item.embeddedChunks ?? 0),
    }),
    { chunks: 0, embeddedChunks: 0 },
  );

  const daily = new Map<string, { date: string; conversations: number; messages: number }>();
  const dailyRows = rangeDays === 0 ? currentConversations : currentConversations.concat([]);

  for (const conversation of dailyRows) {
    const createdAt = conversation.createdAt;
    if (!createdAt) continue;

    const key = createdAt.toISOString().slice(0, 10);
    const bucket = daily.get(key) ?? { date: key, conversations: 0, messages: 0 };
    bucket.conversations += 1;
    daily.set(key, bucket);
  }

  for (const message of currentMessages) {
    const createdAt = message.createdAt;
    if (!createdAt) continue;

    const key = createdAt.toISOString().slice(0, 10);
    const bucket = daily.get(key) ?? { date: key, conversations: 0, messages: 0 };
    bucket.messages += 1;
    daily.set(key, bucket);
  }

  const recentConversations = currentConversations.slice(0, 12).map((conversation) => {
    const rows = groupedCurrentMessages.get(conversation.id) ?? [];
    const firstUserMessage = rows.find((message) => message.role === 'user');
    const lastMessage = rows.at(-1);
    const fallbackCount = rows.filter(
      (message) => message.role === 'assistant' && FALLBACK_PATTERN.test(message.content),
    ).length;

    return {
      id: conversation.id,
      title: summarize(firstUserMessage?.content).slice(0, 56),
      leadContact: conversation.leadContact,
      targetLanguage: conversation.targetLanguage,
      createdAt: conversation.createdAt?.toISOString() ?? null,
      endedAt: conversation.endedAt?.toISOString() ?? null,
      preview: summarize(lastMessage?.content),
      messageCount: rows.length,
      userMessageCount: rows.filter((message) => message.role === 'user').length,
      assistantMessageCount: rows.filter((message) => message.role === 'assistant').length,
      fallbackCount,
      averageResponseMs: getAverage(getResponseTimes(rows)),
      reviewStatus: getReviewStatus(rows),
    };
  });

  const needsReview = recentConversations.filter((conversation) => conversation.reviewStatus === 'Needs review').length;

  return NextResponse.json({
    generatedAt: now.toISOString(),
    rangeDays,
    summary: {
      ...currentMetrics,
      needsReview,
      activeConversations: currentConversations.filter((conversation) => !conversation.endedAt).length,
      endedConversations: currentConversations.filter((conversation) => conversation.endedAt).length,
      capturedLeads: currentConversations.filter((conversation) => conversation.leadContact).length,
    },
    progress: {
      conversations: createDelta(currentMetrics.totalConversations, previousMetrics.totalConversations),
      messages: createDelta(currentMetrics.totalMessages, previousMetrics.totalMessages),
      successRate: createDelta(currentMetrics.successRate, previousMetrics.successRate),
      fallbackRate: createDelta(currentMetrics.fallbackRate, previousMetrics.fallbackRate),
      averageResponseMs: createDelta(currentMetrics.averageResponseMs, previousMetrics.averageResponseMs),
      fallbackAnswers: createDelta(currentMetrics.fallbackCount, previousMetrics.fallbackCount),
    },
    daily: Array.from(daily.values()).sort((left, right) => left.date.localeCompare(right.date)).slice(-30),
    topQuestions: Array.from(questionCounts.values())
      .sort((left, right) => right.count - left.count)
      .slice(0, 8),
    unansweredQuestions: Array.from(unansweredCounts.values())
      .sort((left, right) => right.count - left.count)
      .slice(0, 8),
    dataSources: {
      urls: sourceItems.length,
      chunks: chunkSummary.chunks,
      embeddedChunks: chunkSummary.embeddedChunks,
      sourceItems: sourceItems.slice(0, 12),
    },
    recentConversations,
  });
}
