'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import { PAGE_TOP } from '@/lib/layout';

type Message = {
  _id?: string;
  senderRole: string;
  senderName?: string;
  body: string;
  createdAt: string;
};

type Ticket = {
  ticketId: string;
  orderId: string;
  subject: string;
  status: string;
  reason: string;
  messages: Message[];
  vendor?: { shopName?: string; seller_name?: string } | null;
  resolution?: { outcome?: string; note?: string } | null;
};

const OPEN = new Set(['open', 'awaiting_vendor', 'awaiting_buyer', 'under_review']);

export default function SupportTicketPage() {
  const { status } = useSession();
  const router = useRouter();
  const params = useParams();
  const ticketId = String(params.ticketId);
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [reply, setReply] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (status === 'unauthenticated') router.push('/auth/signin');
  }, [status, router]);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch(`/api/support/${encodeURIComponent(ticketId)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to load ticket');
      setTicket(data.ticket);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load ticket');
    } finally {
      setLoading(false);
    }
  }, [ticketId]);

  useEffect(() => {
    if (status === 'authenticated') load();
  }, [status, load]);

  const sendReply = async (e: FormEvent) => {
    e.preventDefault();
    if (!reply.trim()) return;
    try {
      setSending(true);
      setError(null);
      const res = await fetch(`/api/support/${encodeURIComponent(ticketId)}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: reply.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to send');
      setTicket(data.ticket);
      setReply('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send');
    } finally {
      setSending(false);
    }
  };

  return (
    <main className="min-h-screen bg-gray-100">
      <Header forceWhite />
      <section className={`${PAGE_TOP} pb-10 px-4`}>
        <div className="max-w-3xl mx-auto space-y-4">
          <Link href="/support" className="text-sm text-blue-600 hover:underline">
            ← All tickets
          </Link>

          {loading ? (
            <div className="bg-white rounded-xl p-8 text-center text-gray-500">Loading…</div>
          ) : !ticket ? (
            <div className="bg-white rounded-xl p-8 text-center text-gray-500">
              {error || 'Ticket not found'}
            </div>
          ) : (
            <>
              <div className="bg-white rounded-xl border border-gray-100 p-5 space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h1 className="text-xl font-bold text-gray-900">{ticket.subject}</h1>
                    <p className="text-xs text-gray-500 mt-1">
                      {ticket.ticketId} · Order{' '}
                      <Link href={`/orders/${ticket.orderId}`} className="text-blue-600 hover:underline">
                        {ticket.orderId}
                      </Link>
                      {ticket.vendor?.shopName || ticket.vendor?.seller_name
                        ? ` · ${ticket.vendor.shopName || ticket.vendor.seller_name}`
                        : ''}
                    </p>
                  </div>
                  <span className="text-xs px-2 py-1 rounded-full bg-gray-100 capitalize">
                    {ticket.status.replace(/_/g, ' ')}
                  </span>
                </div>
                <p className="text-sm text-gray-600 capitalize">Reason: {ticket.reason.replace(/_/g, ' ')}</p>
                {ticket.resolution && (
                  <p className="text-sm text-emerald-700">
                    Resolved: {ticket.resolution.outcome?.replace(/_/g, ' ')}
                    {ticket.resolution.note ? ` — ${ticket.resolution.note}` : ''}
                  </p>
                )}
              </div>

              {error && (
                <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">
                  {error}
                </div>
              )}

              <div className="bg-white rounded-xl border border-gray-100 p-5 space-y-4">
                <h2 className="font-semibold text-gray-900">Conversation</h2>
                <div className="space-y-3">
                  {(ticket.messages || []).map((msg, idx) => (
                    <div
                      key={msg._id || idx}
                      className={`rounded-lg p-3 text-sm ${
                        msg.senderRole === 'buyer'
                          ? 'bg-blue-50 ml-4'
                          : msg.senderRole === 'admin'
                            ? 'bg-amber-50'
                            : 'bg-gray-50 mr-4'
                      }`}
                    >
                      <div className="flex justify-between gap-2 text-xs text-gray-500 mb-1">
                        <span className="font-medium capitalize">
                          {msg.senderName || msg.senderRole}
                        </span>
                        <span>{new Date(msg.createdAt).toLocaleString()}</span>
                      </div>
                      <p className="text-gray-800 whitespace-pre-wrap">{msg.body}</p>
                    </div>
                  ))}
                </div>

                {OPEN.has(ticket.status) ? (
                  <form onSubmit={sendReply} className="space-y-2 pt-2 border-t border-gray-100">
                    <textarea
                      value={reply}
                      onChange={(e) => setReply(e.target.value)}
                      rows={3}
                      placeholder="Write a reply…"
                      className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm"
                    />
                    <button
                      type="submit"
                      disabled={sending || !reply.trim()}
                      className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm disabled:opacity-60"
                    >
                      {sending ? 'Sending…' : 'Send reply'}
                    </button>
                  </form>
                ) : (
                  <p className="text-sm text-gray-500">This ticket is closed.</p>
                )}
              </div>
            </>
          )}
        </div>
      </section>
      <Footer />
    </main>
  );
}
