'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import { PAGE_TOP } from '@/lib/layout';

const ERROR_MESSAGES: Record<string, string> = {
  Configuration: 'There is a problem with the server authentication configuration.',
  AccessDenied: 'Access was denied. You may not have permission to sign in.',
  Verification: 'The sign-in link is no longer valid. It may have been used already or expired.',
  OAuthSignin: 'Could not start sign-in with the provider. Please try again.',
  OAuthCallback: 'Could not complete sign-in with the provider. Please try again.',
  OAuthCreateAccount: 'Could not create an account from the provider profile.',
  EmailCreateAccount: 'Could not create an account with that email.',
  Callback: 'Authentication callback failed. Please try signing in again.',
  OAuthAccountNotLinked:
    'This email is already linked to another sign-in method. Sign in with your original method.',
  EmailSignin: 'Could not send the sign-in email. Please try again.',
  CredentialsSignin: 'Invalid email or password.',
  SessionRequired: 'Please sign in to continue.',
  Default: 'Something went wrong during sign-in. Please try again.',
};

function AuthErrorInner() {
  const searchParams = useSearchParams();
  const code = searchParams.get('error') || 'Default';
  const message = ERROR_MESSAGES[code] || ERROR_MESSAGES.Default;

  return (
    <main className="min-h-screen bg-gray-100">
      <Header forceWhite />
      <section className={`${PAGE_TOP} pb-12 px-4`}>
        <div className="max-w-lg mx-auto bg-white rounded-2xl shadow border border-gray-100 p-6 sm:p-8 text-center">
          <h1 className="text-2xl font-bold text-gray-900 mb-2">Sign-in error</h1>
          <p className="text-sm text-gray-600 mb-6">{message}</p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Link
              href="/auth/signin"
              className="px-5 py-2.5 rounded-lg bg-[#0B1C2D] text-white text-sm font-medium hover:bg-[#152a3f]"
            >
              Back to sign in
            </Link>
            <Link
              href="/"
              className="px-5 py-2.5 rounded-lg border border-gray-200 text-sm font-medium text-gray-800 hover:bg-gray-50"
            >
              Go home
            </Link>
          </div>
        </div>
      </section>
      <Footer />
    </main>
  );
}

export default function AuthErrorPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen flex items-center justify-center bg-gray-100">
          <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-gray-800" />
        </main>
      }
    >
      <AuthErrorInner />
    </Suspense>
  );
}
