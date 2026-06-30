import { Pool } from 'pg';
import { config } from 'dotenv';
config({ path: '.env' });

async function migrate() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL! });
  const client = await pool.connect();
  try {
    await client.query('CREATE EXTENSION IF NOT EXISTS vector;');
    console.log('pgvector extension ready');

    await client.query(`
      CREATE TABLE IF NOT EXISTS byuh_chunks (
        id SERIAL PRIMARY KEY,
        url TEXT NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        content TEXT NOT NULL,
        chunk_index INTEGER NOT NULL,
        embedding vector(1536),
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS byuh_chunks_embedding_idx
      ON byuh_chunks
      USING ivfflat (embedding vector_cosine_ops)
      WITH (lists = 100);
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS sessions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS conversations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        session_id UUID NOT NULL REFERENCES sessions(id),
        title TEXT NOT NULL DEFAULT 'New conversation',
        lead_contact TEXT,
        target_language TEXT,
        consent_version TEXT,
        consent_accepted_at TIMESTAMPTZ,
        ended_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    await client.query(`
      ALTER TABLE conversations
      ADD COLUMN IF NOT EXISTS lead_contact TEXT,
      ADD COLUMN IF NOT EXISTS target_language TEXT,
      ADD COLUMN IF NOT EXISTS consent_version TEXT,
      ADD COLUMN IF NOT EXISTS consent_accepted_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS ended_at TIMESTAMPTZ;
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS chat_messages (
        id SERIAL PRIMARY KEY,
        conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS chat_messages_conversation_idx
      ON chat_messages (conversation_id, created_at);
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS admin_users (
        id SERIAL PRIMARY KEY,
        identifier TEXT NOT NULL UNIQUE,
        display_name TEXT NOT NULL DEFAULT '',
        role TEXT NOT NULL DEFAULT 'admin',
        created_by TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    const seedAdmins = (process.env.ADMIN_USERS ?? '')
      .split(',')
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean);

    for (const identifier of seedAdmins) {
      await client.query(
        `
          INSERT INTO admin_users (identifier, display_name, role, created_by)
          VALUES ($1, $2, 'owner', 'env:ADMIN_USERS')
          ON CONFLICT (identifier) DO UPDATE
          SET role = CASE WHEN admin_users.role = 'owner' THEN admin_users.role ELSE 'owner' END
        `,
        [identifier, identifier],
      );
    }

    console.log('All migrations complete!');
  } finally {
    client.release();
    await pool.end();
  }
}

migrate().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
