'use client';

import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import { PAGE_TOP } from '@/lib/layout';

type Ticket = {
  ticketId: string;
  orderId: string;
  subject: string;
  status: string;
  reason: string;
  updatedAt?: string;
  vendor?: { shopName?: string; seller_name?: string } | null;
};

export default function SupportListPage() {
  const { status } = useSession();
  const router = useRouter();
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (status === 'unauthenticated') router.push('/auth/signin');
  }, [status, router]);

  useEffect(() => {
    if (status !== 'authenticated') return;
    (async () => {
      try {
        setLoading(true);
        const res = await fetch('/api/support');
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || 'Failed to load tickets');
        setTickets(data.tickets || []);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load tickets');
      } finally {
        setLoading(false);
      }
    })();
  }, [status]);

  return (
    <main className="min-h-screen bg-gray-100">
      <Header forceWhite />
      <section className={`${PAGE_TOP} pb-10 px-4`}>
        <div className="max-w-3xl mx-auto space-y-4">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Support</h1>
            <p className="text-sm text-gray-500">
              Disputes and help requests for your orders. Open a ticket from an order detail page.
            </p>
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">
              {error}
            </div>
          )}

          {loading ? (
            <div className="bg-white rounded-xl p-8 text-center text-gray-500">Loading…</div>
          ) : tickets.length === 0 ? (
            <div className="bg-white rounded-xl p-8 text-center text-gray-500 space-y-3">
              <p>No support tickets yet.</p>
              <Link href="/orders" className="text-blue-600 hover:underline text-sm">
                Go to your orders
              </Link>
            </div>
          ) : (
            <div className="space-y-3">
              {tickets.map((ticket) => (
                <Link
                  key={ticket.ticketId}
                  href={`/support/${ticket.ticketId}`}
                  className="block bg-white rounded-xl border border-gray-100 p-4 hover:border-blue-200 transition"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold text-gray-900">{ticket.subject}</p>
                      <p className="text-xs text-gray-500 mt-1">
                        {ticket.ticketId} · Order {ticket.orderId}
                        {ticket.vendor?.shopName || ticket.vendor?.seller_name
                          ? ` · ${ticket.vendor.shopName || ticket.vendor.seller_name}`
                          : ''}
                      </p>
                    </div>
                    <span className="text-xs px-2 py-1 rounded-full bg-gray-100 text-gray-700 capitalize shrink-0">
                      {ticket.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </section>
      <Footer />
    </main>
  );
}
