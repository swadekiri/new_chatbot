import type { Session } from 'next-auth';
import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { adminUsers } from '@/db/schema';
import {
  getSeedAdminIdentifiers,
  normalizeAdminIdentifier,
} from '@/lib/admin-env';

export { getSeedAdminIdentifiers, normalizeAdminIdentifier };

export function getSessionAdminIdentifiers(session: Session | null) {
  const identifiers = new Set<string>();
  const email = session?.user?.email;
  const name = session?.user?.name;

  if (email) identifiers.add(normalizeAdminIdentifier(email));
  if (name) identifiers.add(normalizeAdminIdentifier(name));

  return Array.from(identifiers);
}

export function isSeedAdminIdentifier(identifier: string) {
  return getSeedAdminIdentifiers().includes(normalizeAdminIdentifier(identifier));
}

export function isSeedAdminSession(session: Session | null) {
  return getSessionAdminIdentifiers(session).some(isSeedAdminIdentifier);
}

export async function isDatabaseAdminIdentifier(identifier: string) {
  const normalized = normalizeAdminIdentifier(identifier);
  if (!normalized) return false;

  const [admin] = await db
    .select({ id: adminUsers.id })
    .from(adminUsers)
    .where(eq(adminUsers.identifier, normalized))
    .limit(1);

  return Boolean(admin);
}

export async function isAdminSession(session: Session | null) {
  if (!session?.user) return false;
  if (session.user.isAdmin || isSeedAdminSession(session)) return true;

  const identifiers = getSessionAdminIdentifiers(session);

  for (const identifier of identifiers) {
    if (await isDatabaseAdminIdentifier(identifier)) return true;
  }

  return false;
}

export async function requireAdminSession(session: Session | null) {
  if (await isAdminSession(session)) return;
  throw new Error('Admin access required');
}
