'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useSession } from 'next-auth/react';

type Order = {
  orderId: string;
  status: string;
  amount: number;
  modules: string[];
  dev?: boolean;
  mode?: string;
  paymentSessionId?: string;
};

function loadCashfree() {
  return new Promise<void>((resolve, reject) => {
    if ((window as unknown as { Cashfree?: unknown }).Cashfree) return resolve();
    const script = document.createElement('script');
    script.src = 'https://sdk.cashfree.com/js/v3/cashfree.js';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Payment page failed to load'));
    document.body.appendChild(script);
  });
}

export function SimulatorPay() {
  const params = useSearchParams();
  const orderId = params.get('order') || '';
  const { status } = useSession();
  const [order, setOrder] = useState<Order | null>(null);
  const [message, setMessage] = useState('Loading payment…');
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    const res = await fetch(`/api/simulator/orders/${encodeURIComponent(orderId)}`, { cache: 'no-store' });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.message || 'Order not found');
    setOrder(data.data);
    return data.data as Order;
  };

  useEffect(() => {
    if (!orderId) {
      setMessage('Missing order.');
      return;
    }
    if (status === 'loading') return;
    if (status === 'unauthenticated') {
      const callback = `/simulator/pay?order=${encodeURIComponent(orderId)}`;
      window.location.href = `/auth/signin?callbackUrl=${encodeURIComponent(callback)}`;
      return;
    }
    refresh()
      .then((data) => {
        setMessage(
          data.status === 'paid'
            ? 'Payment received. Return to the simulator — your modules will unlock.'
            : 'Review the modules and pay to unlock them.'
        );
      })
      .catch((error) => setMessage(error instanceof Error ? error.message : 'Could not load the order'));
  }, [orderId, status]);

  const pay = async () => {
    if (!order) return;
    setBusy(true);
    try {
      await loadCashfree();
      const Cashfree = (window as unknown as {
        Cashfree: (opts: { mode: string }) => {
          checkout: (opts: { paymentSessionId: string; redirectTarget: string }) => Promise<unknown>;
        };
      }).Cashfree;
      await Cashfree({ mode: order.mode || 'sandbox' }).checkout({
        paymentSessionId: order.paymentSessionId || '',
        redirectTarget: '_modal',
      });
      const fresh = await refresh();
      setMessage(
        fresh.status === 'paid'
          ? 'Payment received. Return to the simulator — your modules will unlock.'
          : 'Payment is not confirmed yet. If money was deducted, wait a minute and refresh.'
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Payment failed');
    } finally {
      setBusy(false);
    }
  };

  const devConfirm = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/simulator/orders/${encodeURIComponent(orderId)}/dev-confirm`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Dev confirmation failed');
      await refresh();
      setMessage('Development confirmation recorded. Return to the simulator.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Dev confirmation failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-[70vh] max-w-lg items-center px-4">
      <div className="w-full rounded-2xl border border-gray-200 bg-white p-8 shadow-sm">
        <p className="text-sm font-semibold uppercase tracking-wide text-blue-600">BitnBolt</p>
        <h1 className="mt-2 text-2xl font-bold text-gray-900">Simulator modules</h1>
        {order && (
          <div className="mt-4 space-y-2 text-sm text-gray-700">
            <p>Modules: {order.modules.join(', ')}</p>
            <p className="text-lg font-semibold">₹{order.amount.toLocaleString('en-IN')}</p>
          </div>
        )}
        <p className="mt-4 text-sm text-gray-600">{message}</p>
        {order?.status !== 'paid' && order?.paymentSessionId && (
          <button
            type="button"
            onClick={pay}
            disabled={busy}
            className="mt-6 w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
          >
            {busy ? 'Please wait…' : 'Pay with Cashfree'}
          </button>
        )}
        {order?.dev && order.status !== 'paid' && (
          <button
            type="button"
            onClick={devConfirm}
            disabled={busy}
            className="mt-3 w-full rounded-lg border border-amber-400 bg-amber-50 px-4 py-2.5 text-sm font-semibold text-amber-900"
          >
            Dev only: confirm without Cashfree
          </button>
        )}
      </div>
    </main>
  );
}
