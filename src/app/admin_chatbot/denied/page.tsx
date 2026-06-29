import Link from 'next/link';
import { signOut } from '@/auth';

export default function AccessDeniedPage() {
  return (
    <div className="flex h-full items-center justify-center bg-gray-50 px-6">
      <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-8 text-center shadow-sm">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-red-50 text-2xl font-bold text-[#BA0C2F]">
          !
        </div>
        <h1 className="text-xl font-bold text-[#002E5D]">Access denied</h1>
        <p className="mt-2 text-sm text-gray-600">
          Your BYUH account is signed in, but it is not a member of the admin
          group required to use the admin chatbot. Contact BYUH IT if you believe
          this is a mistake.
        </p>
        <div className="mt-6 flex flex-col gap-3">
          <form
            action={async () => {
              'use server';
              await signOut({ redirectTo: '/admin_chatbot' });
            }}
          >
            <button
              type="submit"
              className="w-full rounded-lg bg-[#BA0C2F] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#9E1B34]"
            >
              Sign out and try another account
            </button>
          </form>
          <Link href="/" className="text-sm font-semibold text-[#946F0A] hover:underline">
            Go to the client chatbot
          </Link>
        </div>
      </div>
    </div>
  );
}
