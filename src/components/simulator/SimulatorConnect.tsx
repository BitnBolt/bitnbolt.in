'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useSession } from 'next-auth/react';

export function SimulatorConnect() {
  const loginId = useSearchParams().get('login') || '';
  const { status } = useSession();
  const [message, setMessage] = useState('Connecting the simulator to your BitnBolt account…');

  useEffect(() => {
    if (!/^[a-f0-9]{32}$/.test(loginId)) {
      setMessage('This login link is not valid. Start again from the simulator.');
      return;
    }
    if (status === 'loading') return;
    if (status === 'unauthenticated') {
      const callback = `/simulator/connect?login=${loginId}`;
      window.location.href = `/auth/signin?callbackUrl=${encodeURIComponent(callback)}`;
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/simulator/login/approve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ loginId }),
        });
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok || !data.success) {
          setMessage(data.message || 'Could not connect the simulator.');
          return;
        }
        setMessage('You are signed in. Return to the BitnBolt IoT Kit Simulator — it will continue automatically.');
      } catch {
        if (!cancelled) setMessage('Could not connect the simulator. Please try again.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loginId, status]);

  return (
    <main className="mx-auto flex min-h-[70vh] max-w-lg items-center px-4">
      <div className="w-full rounded-2xl border border-gray-200 bg-white p-8 text-center shadow-sm">
        <p className="text-sm font-semibold uppercase tracking-wide text-blue-600">BitnBolt</p>
        <h1 className="mt-2 text-2xl font-bold text-gray-900">IoT Kit Simulator</h1>
        <p className="mt-4 text-sm leading-relaxed text-gray-600">{message}</p>
      </div>
    </main>
  );
}
