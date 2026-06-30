import { signOut } from '@/auth';
import { AlertTriangle, Home, LogOut, ShieldX } from 'lucide-react';
import Link from 'next/link';

export default function AccessDeniedPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 px-6 py-10">
      <section className="w-full max-w-2xl overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl shadow-slate-900/10">
        <div className="border-b border-slate-200 bg-navy px-6 py-5 text-white">
          <p className="text-sm font-semibold uppercase tracking-wide text-gold">BYU-Hawaii</p>
          <h1 className="mt-2 text-2xl font-semibold">Admin Access Required</h1>
        </div>

        <div className="p-6 sm:p-8">
          <div className="flex items-start gap-4">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-crimson/10 text-crimson">
              <ShieldX className="size-6" />
            </span>
            <div>
              <h2 className="text-lg font-semibold text-slate-950">This dashboard is restricted.</h2>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                You are not signed in as an approved BYUH chatbot admin, or your account has not
                been added to the admin access list. Direct links to this page are blocked for
                non-admin users.
              </p>
            </div>
          </div>

          <div className="mt-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
            <div className="flex gap-3">
              <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-700" />
              <p className="text-sm leading-6 text-amber-900">
                If you were just added as an admin, sign out and sign back in so your access token
                can refresh.
              </p>
            </div>
          </div>

          <div className="mt-7 flex flex-col gap-3 sm:flex-row">
            <form
              action={async () => {
                'use server';
                await signOut({ redirectTo: '/admin_chatbot' });
              }}
              className="sm:flex-1"
            >
              <button
                type="submit"
                className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-crimson px-4 text-sm font-semibold text-white transition hover:bg-burgundy"
              >
                <LogOut className="size-4" />
                Sign out and try again
              </button>
            </form>
            <Link
              href="/"
              className="inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-slate-200 px-4 text-sm font-semibold text-slate-700 transition hover:border-crimson/40 hover:text-crimson sm:flex-1"
            >
              <Home className="size-4" />
              Go to chatbot
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
