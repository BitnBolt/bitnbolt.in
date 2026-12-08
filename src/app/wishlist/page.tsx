'use client';

import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import Link from 'next/link';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import { PAGE_TOP } from '@/lib/layout';
import AuthPageShell from '@/components/skeletons/AuthPageShell';

type WishlistItem = {
  _id: string;
  name: string;
  slug: string;
  images?: string[];
  finalPrice: number;
  stock?: number;
};

export default function WishlistPage() {
  const { status } = useSession();
  const router = useRouter();
  const [items, setItems] = useState<WishlistItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push('/auth/signin?callbackUrl=/wishlist');
    }
  }, [status, router]);

  useEffect(() => {
    if (status !== 'authenticated') return;
    let cancelled = false;
    async function load() {
      try {
        setLoading(true);
        const res = await fetch('/api/wishlist');
        if (!res.ok) throw new Error('Failed to load wishlist');
        const data = await res.json();
        if (!cancelled) setItems(data.items || []);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load wishlist');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [status]);

  const removeItem = async (productId: string) => {
    const res = await fetch('/api/wishlist', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ productId }),
    });
    if (res.ok) {
      setItems((prev) => prev.filter((item) => item._id !== productId));
    }
  };

  if (status === 'loading' || status === 'unauthenticated') {
    return (
      <AuthPageShell>
        <div className="max-w-4xl mx-auto px-4 py-20 text-center text-gray-500">Loading…</div>
      </AuthPageShell>
    );
  }

  return (
    <main className="min-h-screen bg-gray-100">
      <Header forceWhite />
      <section className={`${PAGE_TOP} pb-10 px-4`}>
        <div className="max-w-4xl mx-auto">
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 mb-2">Wishlist</h1>
          <p className="text-sm text-gray-500 mb-6">Products you saved for later.</p>

          {error && (
            <div className="mb-4 bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">
              {error}
            </div>
          )}

          {loading ? (
            <div className="text-gray-500">Loading wishlist…</div>
          ) : items.length === 0 ? (
            <div className="bg-white rounded-xl border border-gray-100 p-8 text-center">
              <p className="text-gray-600 mb-4">Your wishlist is empty.</p>
              <Link href="/product" className="text-blue-600 underline text-sm">
                Browse products
              </Link>
            </div>
          ) : (
            <div className="space-y-3">
              {items.map((item) => (
                <div
                  key={item._id}
                  className="bg-white rounded-xl border border-gray-100 p-4 flex items-center gap-4"
                >
                  <Image
                    src={item.images?.[0] || '/next.svg'}
                    alt={item.name}
                    width={72}
                    height={72}
                    className="rounded object-cover w-16 h-16"
                  />
                  <div className="flex-1 min-w-0">
                    <Link
                      href={`/product/${item.slug || item._id}`}
                      className="font-medium text-gray-900 hover:underline line-clamp-2"
                    >
                      {item.name}
                    </Link>
                    <p className="text-sm text-blue-600 font-semibold mt-1">
                      ₹{Number(item.finalPrice).toFixed(2)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeItem(item._id)}
                    className="text-sm text-red-600 hover:underline"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
      <Footer />
    </main>
  );
}
