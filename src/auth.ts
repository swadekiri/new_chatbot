import NextAuth from 'next-auth';
import Okta from 'next-auth/providers/okta';

// Okta group whose members are allowed into the admin chatbot. BYUH IT must
// add a "groups" claim to the app's ID/access token for this to populate.
const ADMIN_GROUP = process.env.OKTA_ADMIN_GROUP ?? 'chatbot-admins';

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
  providers:
    process.env.OKTA_CLIENT_ID && process.env.OKTA_ISSUER
      ? [
          Okta({
            clientId: process.env.OKTA_CLIENT_ID,
            clientSecret: process.env.OKTA_CLIENT_SECRET,
            issuer: process.env.OKTA_ISSUER,
            // Ask Okta for the groups claim alongside identity scopes.
            authorization: { params: { scope: 'openid email profile groups' } },
          }),
        ]
      : [],
  callbacks: {
    // The groups claim arrives on the OIDC profile at sign-in. Persist the
    // admin decision onto the JWT so middleware can check it without a DB hit.
    async jwt({ token, profile }) {
      if (profile) {
        const groups = extractGroups((profile as Record<string, unknown>).groups);
        token.isAdmin = groups.includes(ADMIN_GROUP);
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
