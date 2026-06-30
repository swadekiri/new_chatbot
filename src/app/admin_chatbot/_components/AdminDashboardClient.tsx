'use client';

import {
  Activity,
  ArrowRight,
  BarChart3,
  Bot,
  CheckCircle2,
  Database,
  ExternalLink,
  FileQuestion,
  Gauge,
  Languages,
  MessageSquareText,
  RefreshCw,
  SearchCheck,
  ShieldCheck,
  Settings2,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { type FormEvent, useEffect, useMemo, useState } from 'react';

type Delta = {
  current: number;
  previous: number;
  absolute: number;
  percent: number;
};

type AnalyticsData = {
  generatedAt: string;
  rangeDays: number;
  summary: {
    totalConversations: number;
    totalMessages: number;
    userMessages: number;
    assistantMessages: number;
    fallbackCount: number;
    successRate: number;
    fallbackRate: number;
    averageResponseMs: number;
    needsReview: number;
    activeConversations: number;
    endedConversations: number;
    capturedLeads: number;
  };
  progress: {
    conversations: Delta;
    messages: Delta;
    successRate: Delta;
    fallbackRate: Delta;
    averageResponseMs: Delta;
    fallbackAnswers: Delta;
  };
  daily: Array<{ date: string; conversations: number; messages: number }>;
  topQuestions: Array<{ question: string; count: number }>;
  unansweredQuestions: Array<{ question: string; count: number }>;
  dataSources: {
    urls: number;
    chunks: number;
    embeddedChunks: number;
    sourceItems: Array<{
      url: string;
      title: string | null;
      chunkCount: number;
      embeddedChunks: number;
    }>;
  };
  recentConversations: Array<{
    id: string;
    title: string;
    leadContact: string | null;
    targetLanguage: string | null;
    createdAt: string | null;
    endedAt: string | null;
    preview: string;
    messageCount: number;
    userMessageCount: number;
    assistantMessageCount: number;
    fallbackCount: number;
    averageResponseMs: number;
    reviewStatus: 'Needs review' | 'Long thread' | 'Answered';
  }>;
};

type AdminAccessUser = {
  id: number | null;
  identifier: string;
  displayName: string;
  role: string;
  createdBy: string | null;
  createdAt: string | null;
  source: 'env' | 'database';
  protected: boolean;
};

const rangeOptions = [
  { label: 'All time', value: 0 },
  { label: 'Today', value: 1 },
  { label: '7 days', value: 7 },
  { label: '30 days', value: 30 },
];

const improvementOptions = [
  {
    key: 'answers',
    label: 'Improve answers',
    icon: FileQuestion,
    title: 'Review unanswered questions',
    body: 'Start with repeated questions and fallback answers. These are the fastest wins for making the bot feel smarter.',
  },
  {
    key: 'sources',
    label: 'Improve sources',
    icon: Database,
    title: 'Refresh source coverage',
    body: 'Check which pages have chunks and embeddings, then re-ingest weak or missing Facilities content.',
  },
  {
    key: 'leads',
    label: 'Improve lead capture',
    icon: Users,
    title: 'Tighten student handoff data',
    body: 'Compare captured leads with active conversations so staff can follow up when the chat needs help.',
  },
  {
    key: 'testing',
    label: 'Test the bot',
    icon: Bot,
    title: 'Open the admin chatbot',
    body: 'Use the full chatbot view to test fixes, translated responses, attachments, and consent flow.',
  },
] as const;

function formatNumber(value?: number) {
  return new Intl.NumberFormat('en-US').format(value ?? 0);
}

function formatPercent(value?: number) {
  return `${formatNumber(value)}%`;
}

function formatResponseTime(value?: number) {
  const ms = value ?? 0;
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(ms < 10000 ? 1 : 0)} sec`;
}

function formatDate(value: string | null) {
  if (!value) return 'Unknown';
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function getDeltaLabel(delta?: Delta, suffix = '') {
  if (!delta) return 'No comparison yet';
  if (delta.absolute === 0) return 'Same as previous period';

  const direction = delta.absolute > 0 ? 'up' : 'down';
  return `${direction} ${formatNumber(Math.abs(delta.absolute))}${suffix} vs previous`;
}

function getDeltaClass(delta?: Delta, lowerIsBetter = false) {
  if (!delta || delta.absolute === 0) return 'text-slate-500';
  const good = lowerIsBetter ? delta.absolute < 0 : delta.absolute > 0;
  return good ? 'text-emerald-700' : 'text-amber-700';
}

function MetricCard({
  delta,
  description,
  icon: Icon,
  label,
  lowerIsBetter = false,
  value,
}: {
  delta?: Delta;
  description: string;
  icon: typeof BarChart3;
  label: string;
  lowerIsBetter?: boolean;
  value: string;
}) {
  return (
    <article className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-slate-600">{label}</p>
          <p className="mt-2 text-3xl font-semibold text-slate-950">{value}</p>
        </div>
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-crimson/10 text-crimson">
          <Icon className="size-5" />
        </span>
      </div>
      <p className="mt-3 text-sm leading-5 text-slate-600">{description}</p>
      <p className={`mt-4 text-xs font-semibold ${getDeltaClass(delta, lowerIsBetter)}`}>
        {getDeltaLabel(delta, label.includes('rate') ? ' pts' : '')}
      </p>
    </article>
  );
}

function ListPanel({
  emptyLabel,
  items,
  title,
}: {
  emptyLabel: string;
  items: Array<{ label: string; value: string }>;
  title: string;
}) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-base font-semibold text-slate-950">{title}</h2>
      <div className="mt-4 space-y-3">
        {items.length ? (
          items.map((item) => (
            <div
              key={`${item.label}-${item.value}`}
              className="flex items-start justify-between gap-4 rounded-lg bg-slate-50 px-4 py-3"
            >
              <p className="min-w-0 text-sm leading-5 text-slate-700">{item.label}</p>
              <span className="shrink-0 text-sm font-semibold text-crimson">{item.value}</span>
            </div>
          ))
        ) : (
          <p className="rounded-lg border border-dashed border-slate-200 px-4 py-5 text-sm text-slate-500">
            {emptyLabel}
          </p>
        )}
      </div>
    </section>
  );
}

export default function AdminDashboardPage() {
  const [rangeDays, setRangeDays] = useState(7);
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedImprovement, setSelectedImprovement] =
    useState<(typeof improvementOptions)[number]['key']>('answers');
  const [admins, setAdmins] = useState<AdminAccessUser[]>([]);
  const [adminIdentifier, setAdminIdentifier] = useState('');
  const [adminMessage, setAdminMessage] = useState<string | null>(null);
  const [adminLoading, setAdminLoading] = useState(true);
  const [adminSubmitting, setAdminSubmitting] = useState(false);

  const selectedOption = useMemo(
    () => improvementOptions.find((option) => option.key === selectedImprovement) ?? improvementOptions[0],
    [selectedImprovement],
  );

  useEffect(() => {
    let ignore = false;

    async function loadAnalytics() {
      setLoading(true);
      setError(null);

      try {
        const response = await fetch(`/api/admin/analytics?rangeDays=${rangeDays}`, {
          cache: 'no-store',
        });

        if (!response.ok) {
          throw new Error('Unable to load dashboard analytics.');
        }

        const data = (await response.json()) as AnalyticsData;
        if (!ignore) setAnalytics(data);
      } catch (err) {
        if (!ignore) setError(err instanceof Error ? err.message : 'Unable to load dashboard analytics.');
      } finally {
        if (!ignore) setLoading(false);
      }
    }

    void loadAnalytics();

    return () => {
      ignore = true;
    };
  }, [rangeDays]);

  async function loadAdmins() {
    setAdminLoading(true);
    setAdminMessage(null);

    try {
      const response = await fetch('/api/admin/users', { cache: 'no-store' });
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error ?? 'Unable to load admin users.');
      }

      setAdmins(data.admins ?? []);
    } catch (err) {
      setAdminMessage(err instanceof Error ? err.message : 'Unable to load admin users.');
    } finally {
      setAdminLoading(false);
    }
  }

  useEffect(() => {
    void Promise.resolve().then(loadAdmins);
  }, []);

  async function addAdmin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAdminSubmitting(true);
    setAdminMessage(null);

    try {
      const response = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: adminIdentifier }),
      });
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error ?? 'Unable to add admin.');
      }

      setAdminIdentifier('');
      setAdminMessage('Admin access added. Ask the user to sign out and back in if they are already signed in.');
      await loadAdmins();
    } catch (err) {
      setAdminMessage(err instanceof Error ? err.message : 'Unable to add admin.');
    } finally {
      setAdminSubmitting(false);
    }
  }

  async function removeAdmin(identifier: string) {
    setAdminMessage(null);

    try {
      const response = await fetch(`/api/admin/users?identifier=${encodeURIComponent(identifier)}`, {
        method: 'DELETE',
      });
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error ?? 'Unable to remove admin.');
      }

      setAdminMessage('Admin access removed.');
      await loadAdmins();
    } catch (err) {
      setAdminMessage(err instanceof Error ? err.message : 'Unable to remove admin.');
    }
  }

  const maxDailyMessages = Math.max(1, ...(analytics?.daily.map((day) => day.messages) ?? [1]));
  const embeddedPercent =
    analytics && analytics.dataSources.chunks > 0
      ? Math.round((analytics.dataSources.embeddedChunks / analytics.dataSources.chunks) * 100)
      : 0;

  return (
    <main className="min-h-screen bg-slate-100 text-slate-950">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-5 px-4 py-6 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-gold">BYU-Hawaii Bot</p>
            <h1 className="mt-2 text-3xl font-semibold">Admin Dashboard</h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
              Analytics, source health, conversation review, and improvement choices for the
              Facilities Receiving chatbot.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">
              <Gauge className="size-4 text-crimson" />
              <select
                value={rangeDays}
                onChange={(event) => setRangeDays(Number(event.target.value))}
                className="bg-transparent font-semibold outline-none"
              >
                {rangeOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
            <Link
              href="/admin_chatbot/chat"
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-crimson px-4 text-sm font-semibold text-white transition hover:bg-burgundy"
            >
              <Bot className="size-4" />
              Open chatbot
            </Link>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {error ? (
          <div className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
            {error}
          </div>
        ) : null}

        <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            delta={analytics?.progress.conversations}
            description="Student conversations started in this range."
            icon={MessageSquareText}
            label="Student chats"
            value={loading ? '...' : formatNumber(analytics?.summary.totalConversations)}
          />
          <MetricCard
            delta={analytics?.progress.successRate}
            description="Assistant replies without fallback language."
            icon={CheckCircle2}
            label="Success rate"
            value={loading ? '...' : formatPercent(analytics?.summary.successRate)}
          />
          <MetricCard
            delta={analytics?.progress.fallbackRate}
            description="Answers that likely need a staff review."
            icon={SearchCheck}
            label="Fallback rate"
            lowerIsBetter
            value={loading ? '...' : formatPercent(analytics?.summary.fallbackRate)}
          />
          <MetricCard
            delta={analytics?.progress.averageResponseMs}
            description="Average time from student message to bot reply."
            icon={Activity}
            label="Response time"
            lowerIsBetter
            value={loading ? '...' : formatResponseTime(analytics?.summary.averageResponseMs)}
          />
        </section>

        <section className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
          <div className="space-y-6">
            <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-base font-semibold text-slate-950">Activity trend</h2>
                  <p className="mt-1 text-sm text-slate-600">Daily conversations and messages.</p>
                </div>
                <span className="inline-flex w-fit items-center gap-2 rounded-lg bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
                  <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
                  {analytics ? `Updated ${formatDate(analytics.generatedAt)}` : 'Loading'}
                </span>
              </div>

              <div className="mt-5 flex h-56 items-end gap-2 rounded-lg bg-slate-50 p-4">
                {(analytics?.daily.length ? analytics.daily : [{ date: 'No data', conversations: 0, messages: 0 }]).map(
                  (day) => (
                    <div key={day.date} className="flex min-w-0 flex-1 flex-col items-center gap-2">
                      <div className="flex h-40 w-full items-end justify-center rounded bg-white px-1">
                        <div
                          className="w-full rounded-t bg-crimson"
                          style={{ height: `${Math.max(4, (day.messages / maxDailyMessages) * 100)}%` }}
                          title={`${day.messages} messages`}
                        />
                      </div>
                      <span className="w-full truncate text-center text-[11px] font-medium text-slate-500">
                        {day.date.slice(5)}
                      </span>
                    </div>
                  ),
                )}
              </div>
            </section>

            <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-base font-semibold text-slate-950">Choose what to improve</h2>
                  <p className="mt-1 text-sm text-slate-600">Pick an area and the dashboard will point you at the next useful work.</p>
                </div>
                <Settings2 className="size-5 text-crimson" />
              </div>

              <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {improvementOptions.map((option) => {
                  const Icon = option.icon;
                  const selected = option.key === selectedImprovement;

                  return (
                    <button
                      key={option.key}
                      type="button"
                      onClick={() => setSelectedImprovement(option.key)}
                      className={[
                        'flex min-h-24 flex-col items-start justify-between rounded-lg border p-4 text-left transition',
                        selected
                          ? 'border-crimson bg-crimson text-white shadow-md shadow-crimson/15'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-crimson/40 hover:bg-white',
                      ].join(' ')}
                    >
                      <Icon className="size-5" />
                      <span className="text-sm font-semibold">{option.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-4">
                <p className="text-sm font-semibold text-slate-950">{selectedOption.title}</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">{selectedOption.body}</p>
                {selectedOption.key === 'testing' ? (
                  <Link
                    href="/admin_chatbot/chat"
                    className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-crimson"
                  >
                    Open test chat <ArrowRight className="size-4" />
                  </Link>
                ) : null}
              </div>
            </section>
          </div>

          <aside className="space-y-6">
            <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-base font-semibold text-slate-950">Source health</h2>
              <div className="mt-4 grid grid-cols-3 gap-3">
                <div className="rounded-lg bg-slate-50 p-3">
                  <p className="text-xs font-semibold text-slate-500">URLs</p>
                  <p className="mt-1 text-xl font-semibold">{formatNumber(analytics?.dataSources.urls)}</p>
                </div>
                <div className="rounded-lg bg-slate-50 p-3">
                  <p className="text-xs font-semibold text-slate-500">Chunks</p>
                  <p className="mt-1 text-xl font-semibold">{formatNumber(analytics?.dataSources.chunks)}</p>
                </div>
                <div className="rounded-lg bg-slate-50 p-3">
                  <p className="text-xs font-semibold text-slate-500">Embedded</p>
                  <p className="mt-1 text-xl font-semibold">{embeddedPercent}%</p>
                </div>
              </div>
              <div className="mt-4 space-y-2">
                {(analytics?.dataSources.sourceItems ?? []).slice(0, 5).map((source) => (
                  <a
                    key={source.url}
                    href={source.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-start justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2 text-sm transition hover:bg-slate-100"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-semibold text-slate-700">{source.title || source.url}</span>
                      <span className="block truncate text-xs text-slate-500">{source.url}</span>
                    </span>
                    <ExternalLink className="mt-0.5 size-4 shrink-0 text-crimson" />
                  </a>
                ))}
              </div>
            </section>

            <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-base font-semibold text-slate-950">Conversation health</h2>
              <div className="mt-4 space-y-3">
                <div className="flex items-center justify-between rounded-lg bg-slate-50 px-4 py-3 text-sm">
                  <span className="text-slate-600">Captured leads</span>
                  <span className="font-semibold">{formatNumber(analytics?.summary.capturedLeads)}</span>
                </div>
                <div className="flex items-center justify-between rounded-lg bg-slate-50 px-4 py-3 text-sm">
                  <span className="text-slate-600">Active chats</span>
                  <span className="font-semibold">{formatNumber(analytics?.summary.activeConversations)}</span>
                </div>
                <div className="flex items-center justify-between rounded-lg bg-slate-50 px-4 py-3 text-sm">
                  <span className="text-slate-600">Needs review</span>
                  <span className="font-semibold text-crimson">{formatNumber(analytics?.summary.needsReview)}</span>
                </div>
              </div>
            </section>
          </aside>
        </section>

        <section className="mt-6 grid gap-6 lg:grid-cols-2">
          <ListPanel
            emptyLabel="No repeated student questions found in this range yet."
            items={(analytics?.topQuestions ?? []).map((item) => ({
              label: item.question,
              value: `${item.count}x`,
            }))}
            title="Top student questions"
          />
          <ListPanel
            emptyLabel="No fallback questions found. Nice and quiet."
            items={(analytics?.unansweredQuestions ?? []).map((item) => ({
              label: item.question,
              value: `${item.count} miss${item.count === 1 ? '' : 'es'}`,
            }))}
            title="Questions to review"
          />
        </section>

        <section className="mt-6 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-950">Recent conversations</h2>
              <p className="mt-1 text-sm text-slate-600">A review queue for staff follow-up and answer tuning.</p>
            </div>
            <Languages className="size-5 text-crimson" />
          </div>

          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="py-3 pr-4 font-semibold">Conversation</th>
                  <th className="px-4 py-3 font-semibold">Contact</th>
                  <th className="px-4 py-3 font-semibold">Messages</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Response</th>
                  <th className="py-3 pl-4 font-semibold">Started</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(analytics?.recentConversations ?? []).map((conversation) => (
                  <tr key={conversation.id} className="align-top">
                    <td className="py-4 pr-4">
                      <p className="font-semibold text-slate-900">{conversation.title}</p>
                      <p className="mt-1 line-clamp-2 max-w-md text-slate-500">{conversation.preview}</p>
                    </td>
                    <td className="px-4 py-4 text-slate-600">{conversation.leadContact ?? 'Not captured'}</td>
                    <td className="px-4 py-4 text-slate-600">{formatNumber(conversation.messageCount)}</td>
                    <td className="px-4 py-4">
                      <span
                        className={[
                          'inline-flex rounded-full px-2.5 py-1 text-xs font-semibold',
                          conversation.reviewStatus === 'Needs review'
                            ? 'bg-amber-50 text-amber-700'
                            : conversation.reviewStatus === 'Long thread'
                              ? 'bg-blue-50 text-blue-700'
                              : 'bg-emerald-50 text-emerald-700',
                        ].join(' ')}
                      >
                        {conversation.reviewStatus}
                      </span>
                    </td>
                    <td className="px-4 py-4 text-slate-600">{formatResponseTime(conversation.averageResponseMs)}</td>
                    <td className="py-4 pl-4 text-slate-600">{formatDate(conversation.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="mt-6 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <ShieldCheck className="size-5 text-crimson" />
                <h2 className="text-base font-semibold text-slate-950">Admin access</h2>
              </div>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
                Env admins are the permanent owners from `ADMIN_USERS`. Dashboard admins are stored
                in Neon and can be changed here.
              </p>
            </div>
            <span className="w-fit rounded-lg bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
              {adminLoading ? 'Loading admins' : `${admins.length} admin${admins.length === 1 ? '' : 's'}`}
            </span>
          </div>

          <form onSubmit={addAdmin} className="mt-5 flex flex-col gap-3 sm:flex-row">
            <label className="min-w-0 flex-1">
              <span className="sr-only">Admin BYUH email or user ID</span>
              <input
                value={adminIdentifier}
                onChange={(event) => setAdminIdentifier(event.target.value)}
                placeholder="BYUH email or user ID"
                className="h-11 w-full rounded-lg border border-slate-200 px-3 text-sm outline-none transition focus:border-crimson focus:ring-2 focus:ring-crimson/10"
              />
            </label>
            <button
              type="submit"
              disabled={adminSubmitting || !adminIdentifier.trim()}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-crimson px-4 text-sm font-semibold text-white transition hover:bg-burgundy disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              <UserPlus className="size-4" />
              {adminSubmitting ? 'Adding...' : 'Add admin'}
            </button>
          </form>

          {adminMessage ? (
            <p className="mt-3 rounded-lg bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-700">
              {adminMessage}
            </p>
          ) : null}

          <div className="mt-5 grid gap-3 md:grid-cols-2">
            {admins.map((admin) => (
              <div
                key={admin.identifier}
                className="flex items-start justify-between gap-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-950">{admin.identifier}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    {admin.protected ? 'Env owner' : 'Neon dashboard admin'} · {admin.role}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={admin.protected}
                  onClick={() => removeAdmin(admin.identifier)}
                  title={admin.protected ? 'Remove env admins from ADMIN_USERS' : 'Remove admin'}
                  className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-slate-500 transition hover:bg-white hover:text-crimson disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
