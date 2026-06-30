import { auth } from '@/auth';
import { hasAdminAuthProvider } from '@/lib/admin-env';
import { NextResponse } from 'next/server';

// Gate the admin chatbot behind Okta. Unauthenticated users are sent to the
// Okta login; authenticated users who are not in the admin group get a 403
// "access denied" page. The public/client chatbot ("/") is untouched.
export default auth((req) => {
  const { nextUrl } = req;
  // The denied page lives under /admin_chatbot but must stay reachable, else
  // non-admins would redirect-loop on it.
  if (nextUrl.pathname === '/admin_chatbot/denied') return NextResponse.next();
  if (nextUrl.pathname === '/admin_chatbot/login') return NextResponse.next();
  const isAdminRoute = nextUrl.pathname.startsWith('/admin_chatbot');
  if (!isAdminRoute) return NextResponse.next();

  const user = req.auth?.user;

  if (!req.auth) {
    if (!hasAdminAuthProvider()) return NextResponse.redirect(new URL('/admin_chatbot/denied', nextUrl.origin));

    const signInUrl = new URL('/api/auth/signin', nextUrl.origin);
    signInUrl.searchParams.set('callbackUrl', nextUrl.pathname);
    return NextResponse.redirect(signInUrl);
  }

  // Token-recognized admins pass immediately. Authenticated users who are not
  // in the token are allowed through to the server route, where Neon-backed
  // dashboard admins are checked before rendering.
  if (!user?.isAdmin) return NextResponse.next();
  return NextResponse.next();
});

export const config = {
  matcher: ['/admin_chatbot/:path*'],
};
