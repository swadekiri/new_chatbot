import { config } from 'dotenv';
config({ path: '.env' });

import { embeddingModel, EMBED_PROVIDER_OPTIONS } from '../lib/ai';
import { embed } from 'ai';
import pLimit from 'p-limit';
import { Pool } from 'pg';
import { chunkText } from '../lib/chunker';
import { scrapeWebsite } from '../lib/scraper';

const limit = pLimit(5);

async function ingest() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL! });

  console.log('Starting ingestion pipeline...');
  const pages = await scrapeWebsite();

  for (const page of pages) {
    const chunks = chunkText(page.content);
    console.log(`Processing ${page.url} -> ${chunks.length} chunks`);

    // Delete existing chunks for this URL (idempotent)
    await pool.query('DELETE FROM byuh_chunks WHERE url = $1', [page.url]);

    // Embed all chunks concurrently (max 5 at a time)
    await Promise.all(
      chunks.map((chunk, index) =>
        limit(async () => {
          const { embedding } = await embed({
            model: embeddingModel(),
            value: chunk,
            providerOptions: EMBED_PROVIDER_OPTIONS,
          });

          const vectorStr = '[' + embedding.join(',') + ']';
          await pool.query(
            `INSERT INTO byuh_chunks (url, title, content, chunk_index, embedding)
             VALUES ($1, $2, $3, $4, $5::vector)`,
            [page.url, page.title, chunk, index, vectorStr]
          );
        })
      )
    );
  }

  await pool.end();
  console.log('Ingestion complete!');
}

ingest().catch((err) => {
  console.error('Ingestion failed:', err);
  process.exit(1);
});
