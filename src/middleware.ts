import { auth } from '@/auth';
import { NextResponse } from 'next/server';

// Gate the admin chatbot behind Okta. Unauthenticated users are sent to the
// Okta login; authenticated users who are not in the admin group get a 403
// "access denied" page. The public/client chatbot ("/") is untouched.
export default auth((req) => {
  const { nextUrl } = req;
  // The denied page lives under /admin_chatbot but must stay reachable, else
  // non-admins would redirect-loop on it.
  if (nextUrl.pathname === '/admin_chatbot/denied') return NextResponse.next();
  const isAdminRoute = nextUrl.pathname.startsWith('/admin_chatbot');
  if (!isAdminRoute) return NextResponse.next();

  // Dev bypass: when Okta isn't configured yet, leave the admin route open so
  // it can be tested locally. Refuses to engage in production as a safety net.
  const oktaConfigured = Boolean(process.env.OKTA_CLIENT_ID && process.env.OKTA_ISSUER);
  if (!oktaConfigured && process.env.NODE_ENV !== 'production') {
    return NextResponse.next();
  }

  const user = req.auth?.user;

  if (!req.auth) {
    const signInUrl = new URL('/api/auth/signin', nextUrl.origin);
    signInUrl.searchParams.set('callbackUrl', nextUrl.pathname);
    return NextResponse.redirect(signInUrl);
  }

  if (!user?.isAdmin) {
    return NextResponse.redirect(new URL('/admin_chatbot/denied', nextUrl.origin));
  }

  return NextResponse.next();
});

export const config = {
  matcher: ['/admin_chatbot/:path*'],
};
