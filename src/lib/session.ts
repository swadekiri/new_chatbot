import { cookies } from 'next/headers';
import { Pool } from 'pg';
import { config } from 'dotenv';
config({ path: '.env' });

const pool = new Pool({ connectionString: process.env.DATABASE_URL! });
const SESSION_COOKIE = 'byuh_session';
const ONE_YEAR = 60 * 60 * 24 * 365;

export async function getOrCreateSession(): Promise<string> {
  const cookieStore = await cookies();
  const existing = cookieStore.get(SESSION_COOKIE);

  if (existing?.value) {
    const result = await pool.query('SELECT id FROM sessions WHERE id = $1', [existing.value]);
    if (result.rows.length > 0) return result.rows[0].id;
  }

  const result = await pool.query('INSERT INTO sessions DEFAULT VALUES RETURNING id');
  const sessionId = result.rows[0].id;

  cookieStore.set(SESSION_COOKIE, sessionId, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: ONE_YEAR,
    path: '/',
  });

  return sessionId;
}
