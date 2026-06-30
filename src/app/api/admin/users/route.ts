import { auth } from '@/auth';
import { db } from '@/db';
import { adminUsers } from '@/db/schema';
import {
  getSeedAdminIdentifiers,
  getSessionAdminIdentifiers,
  isAdminSession,
  normalizeAdminIdentifier,
} from '@/lib/admin-access';
import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';

function isValidIdentifier(value: string) {
  if (!value) return false;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return true;
  return /^[a-z0-9._-]{4,80}$/.test(value);
}

type AdminAccessResponse = {
  id: number | null;
  identifier: string;
  displayName: string;
  role: string;
  createdBy: string | null;
  createdAt: Date | null;
  source: 'env' | 'database';
  protected: boolean;
};

export async function GET() {
  const session = await auth();

  if (!(await isAdminSession(session))) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const seedIdentifiers = getSeedAdminIdentifiers();
  const rows = await db
    .select({
      id: adminUsers.id,
      identifier: adminUsers.identifier,
      displayName: adminUsers.displayName,
      role: adminUsers.role,
      createdBy: adminUsers.createdBy,
      createdAt: adminUsers.createdAt,
    })
    .from(adminUsers);

  const byIdentifier = new Map<string, AdminAccessResponse>(
    rows.map((row): [string, AdminAccessResponse] => [
      row.identifier,
      {
        ...row,
        source: seedIdentifiers.includes(row.identifier) ? 'env' : 'database',
        protected: seedIdentifiers.includes(row.identifier),
      },
    ]),
  );

  for (const identifier of seedIdentifiers) {
    if (!byIdentifier.has(identifier)) {
      byIdentifier.set(identifier, {
        id: null,
        identifier,
        displayName: identifier,
        role: 'owner',
        createdBy: 'env:ADMIN_USERS',
        createdAt: null,
        source: 'env',
        protected: true,
      });
    }
  }

  return NextResponse.json({
    admins: Array.from(byIdentifier.values()).sort((left, right) =>
      left.identifier.localeCompare(right.identifier),
    ),
  });
}

export async function POST(req: Request) {
  const session = await auth();

  if (!(await isAdminSession(session))) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const identifier = normalizeAdminIdentifier(String(body.identifier ?? ''));
  const displayName = String(body.displayName ?? identifier).trim().slice(0, 120);

  if (!isValidIdentifier(identifier)) {
    return NextResponse.json(
      { error: 'Enter a BYUH email address or user ID with at least 4 characters.' },
      { status: 400 },
    );
  }

  const [created] = await db
    .insert(adminUsers)
    .values({
      identifier,
      displayName,
      role: 'admin',
      createdBy: getSessionAdminIdentifiers(session)[0] ?? 'admin-dashboard',
    })
    .onConflictDoUpdate({
      target: adminUsers.identifier,
      set: {
        displayName,
        role: 'admin',
        createdBy: getSessionAdminIdentifiers(session)[0] ?? 'admin-dashboard',
      },
    })
    .returning();

  return NextResponse.json({ admin: created });
}

export async function DELETE(req: Request) {
  const session = await auth();

  if (!(await isAdminSession(session))) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const identifier = normalizeAdminIdentifier(searchParams.get('identifier') ?? '');

  if (!identifier) {
    return NextResponse.json({ error: 'Missing admin identifier.' }, { status: 400 });
  }

  if (getSeedAdminIdentifiers().includes(identifier)) {
    return NextResponse.json(
      { error: 'Env-seeded admins must be removed from ADMIN_USERS.' },
      { status: 400 },
    );
  }

  await db.delete(adminUsers).where(eq(adminUsers.identifier, identifier));

  return NextResponse.json({ success: true });
}
