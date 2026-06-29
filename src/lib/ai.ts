import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { config } from 'dotenv';

config({ path: '.env' });

// Single Google Gemini provider for all AI usage (chat + embeddings).
// The key lives in GEMINI_API_KEY; we also accept GOOGLE_GENERATIVE_AI_API_KEY
// (the AI SDK's default name) as a fallback.
export const google = createGoogleGenerativeAI({
  apiKey: process.env.GEMINI_API_KEY ?? process.env.GOOGLE_GENERATIVE_AI_API_KEY,
});

// Chat / text-generation model. Override with BYUH_CHAT_MODEL.
export const CHAT_MODEL = process.env.BYUH_CHAT_MODEL ?? 'gemini-2.5-flash';

// Embedding model. Gemini's gemini-embedding-001 defaults to 3072 dims but
// supports truncation; we pin to 1536 so the existing vector(1536) column and
// already-stored vectors stay compatible. Override with BYUH_EMBED_MODEL.
const EMBED_MODEL = process.env.BYUH_EMBED_MODEL ?? 'gemini-embedding-001';
export const EMBED_DIMENSIONS = 1536;

export function chatModel() {
  return google(CHAT_MODEL);
}

export function embeddingModel() {
  return google.textEmbedding(EMBED_MODEL);
}

// Pass to embed()/embedMany() as `providerOptions` so Gemini truncates the
// vector to EMBED_DIMENSIONS (matches the byuh_chunks vector(1536) column).
export const EMBED_PROVIDER_OPTIONS = {
  google: { outputDimensionality: EMBED_DIMENSIONS },
} as const;
