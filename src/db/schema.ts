import {
  customType, integer, serial, text,
  timestamp, uuid
} from 'drizzle-orm/pg-core';
import { pgTable } from 'drizzle-orm/pg-core';

// Custom pgvector type (1536 dims = Gemini gemini-embedding-001 truncated to 1536)
const vector = customType<{ data: number[]; driverData: string }>({
  dataType() { return 'vector(1536)'; },
  fromDriver(value: string): number[] {
    return value.slice(1, -1).split(',').map(Number);
  },
  toDriver(value: number[]): string {
    return '[' + value.join(',') + ']';
  },
});

// RAG chunks with embeddings
export const byuhChunks = pgTable('byuh_chunks', {
  id: serial('id').primaryKey(),
  url: text('url').notNull(),
  title: text('title').notNull().default(''),
  content: text('content').notNull(),
  chunkIndex: integer('chunk_index').notNull(),
  embedding: vector('embedding'),
  createdAt: timestamp('created_at').defaultNow(),
});

// Session tracking (anonymous visitors)
export const sessions = pgTable('sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  createdAt: timestamp('created_at').defaultNow(),
});

// Conversation threads
export const conversations = pgTable('conversations', {
  id: uuid('id').primaryKey().defaultRandom(),
  sessionId: uuid('session_id').notNull().references(() => sessions.id),
  title: text('title').notNull().default('New conversation'),
  leadContact: text('lead_contact'),
  targetLanguage: text('target_language'),
  consentVersion: text('consent_version'),
  consentAcceptedAt: timestamp('consent_accepted_at'),
  endedAt: timestamp('ended_at'),
  createdAt: timestamp('created_at').defaultNow(),
});

// Individual chat messages
export const chatMessages = pgTable('chat_messages', {
  id: serial('id').primaryKey(),
  conversationId: uuid('conversation_id').notNull()
    .references(() => conversations.id, { onDelete: 'cascade' }),
  role: text('role').notNull(),
  content: text('content').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

// Admin access list. Seed admins come from ADMIN_USERS in .env; dashboard-added
// admins are stored here in Neon so access survives deploys and restarts.
export const adminUsers = pgTable('admin_users', {
  id: serial('id').primaryKey(),
  identifier: text('identifier').notNull().unique(),
  displayName: text('display_name').notNull().default(''),
  role: text('role').notNull().default('admin'),
  createdBy: text('created_by'),
  createdAt: timestamp('created_at').defaultNow(),
});
