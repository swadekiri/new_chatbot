import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import Okta from 'next-auth/providers/okta';
import { isLocalAdminCredentialsEnabled, isOktaConfigured } from '@/lib/admin-env';

// Okta group whose members are allowed into the admin chatbot. BYUH IT must
// add a "groups" claim to the app's ID/access token for this to populate.
const ADMIN_GROUP = process.env.OKTA_ADMIN_GROUP ?? 'chatbot-admins';

function normalizeIdentifier(value: string) {
  return value.trim().toLowerCase();
}

function getEnvAdmins() {
  return (process.env.ADMIN_USERS ?? '')
    .split(',')
    .map(normalizeIdentifier)
    .filter(Boolean);
}

function getProviders() {
  if (isOktaConfigured()) {
    return [
      Okta({
        clientId: process.env.OKTA_CLIENT_ID!,
        clientSecret: process.env.OKTA_CLIENT_SECRET,
        issuer: process.env.OKTA_ISSUER!,
        // Ask Okta for the groups claim alongside identity scopes.
        authorization: { params: { scope: 'openid email profile groups' } },
      }),
    ];
  }

  if (!isLocalAdminCredentialsEnabled()) return [];

  return [
    Credentials({
      name: 'BYUH admin',
      credentials: {
        identifier: {
          label: 'BYUH email or user ID',
          type: 'text',
          placeholder: '2080400 or name@byuh.edu',
        },
      },
      authorize(credentials) {
        const identifier =
          typeof credentials.identifier === 'string' ? normalizeIdentifier(credentials.identifier) : '';

        if (!identifier || !getEnvAdmins().includes(identifier)) return null;

        return {
          id: identifier,
          email: identifier.includes('@') ? identifier : undefined,
          name: identifier,
        };
      },
    }),
  ];
}

function extractGroups(claim: unknown): string[] {
  if (Array.isArray(claim)) return claim.filter((g): g is string => typeof g === 'string');
  if (typeof claim === 'string') return [claim];
  return [];
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  // Dev fallback so the app boots before BYUH IT issues real credentials.
  // In production AUTH_SECRET must be set (generate: openssl rand -base64 32).
  secret: process.env.AUTH_SECRET || 'dev-insecure-secret-change-me',
  trustHost: true,
  // Only register Okta once BYUH IT issues credentials. Until then the provider
  // list is empty (no login wired up) and the dev bypass in middleware.ts keeps
  // /admin_chatbot open locally — this avoids Okta "InvalidEndpoints" errors.
  providers: getProviders(),
  callbacks: {
    // The groups claim arrives on the OIDC profile at sign-in. Persist the
    // admin decision onto the JWT so middleware can check it without a DB hit.
    async jwt({ token, profile, user }) {
      if (user) {
        const adminIdentifiers = getEnvAdmins();
        const userIdentifiers = [user.email, user.name, user.id]
          .filter((identifier): identifier is string => Boolean(identifier))
          .map(normalizeIdentifier);

        token.isAdmin = userIdentifiers.some((identifier) => adminIdentifiers.includes(identifier));
      }

      if (profile) {
        const groups = extractGroups((profile as Record<string, unknown>).groups);
        const adminIdentifiers = getEnvAdmins();
        const profileRecord = profile as Record<string, unknown>;
        const email = typeof profileRecord.email === 'string' ? normalizeIdentifier(profileRecord.email) : '';
        const preferredUsername =
          typeof profileRecord.preferred_username === 'string'
            ? normalizeIdentifier(profileRecord.preferred_username)
            : '';
        const subject = typeof profileRecord.sub === 'string' ? normalizeIdentifier(profileRecord.sub) : '';

        token.isAdmin =
          groups.includes(ADMIN_GROUP) ||
          [email, preferredUsername, subject].some(
            (identifier) => identifier && adminIdentifiers.includes(identifier),
          );
        token.groups = groups;
      }
      return token;
    },
    async session({ session, token }) {
      session.user.isAdmin = Boolean(token.isAdmin);
      session.user.groups = Array.isArray(token.groups) ? (token.groups as string[]) : [];
      return session;
    },
  },
});
