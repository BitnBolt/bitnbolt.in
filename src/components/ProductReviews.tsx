'use client';

import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import Link from 'next/link';

type ReviewItem = {
  _id: string;
  rating: number;
  comment: string;
  createdAt: string;
  userName: string;
};

export default function ProductReviews({
  productId,
  initialAverage = 0,
  initialCount = 0,
}: {
  productId: string;
  initialAverage?: number;
  initialCount?: number;
}) {
  const { data: session, status } = useSession();
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [average, setAverage] = useState(initialAverage);
  const [count, setCount] = useState(initialCount);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        setLoading(true);
        const res = await fetch(`/api/products/${productId}/reviews`);
        if (!res.ok) throw new Error('Failed to load reviews');
        const data = await res.json();
        if (!cancelled) setReviews(data.reviews || []);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load reviews');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    if (productId) load();
    return () => {
      cancelled = true;
    };
  }, [productId]);

  const submitReview = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!session) return;
    try {
      setSubmitting(true);
      setError(null);
      setMessage(null);
      const res = await fetch(`/api/products/${productId}/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rating, comment }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to submit review');
      setReviews((prev) => [data.review, ...prev]);
      if (data.productRating) {
        setAverage(data.productRating.average || average);
        setCount(data.productRating.count || count + 1);
      } else {
        setCount((c) => c + 1);
      }
      setComment('');
      setMessage('Thanks for your review!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit review');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto mt-4 sm:mt-6 lg:mt-8">
      <div className="bg-white rounded-2xl p-4 sm:p-6 md:p-8 shadow-sm border border-gray-100">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2 mb-4 sm:mb-6">
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-[#0B1C2D]">Customer reviews</h2>
            <p className="text-sm text-gray-500">
              {average.toFixed(1)} average · {count} rating{count === 1 ? '' : 's'}
            </p>
          </div>
        </div>

        {status === 'authenticated' ? (
          <form onSubmit={submitReview} className="mb-6 border border-gray-100 rounded-xl p-4 space-y-3 bg-gray-50">
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-sm font-medium text-gray-700">Your rating</label>
              <select
                value={rating}
                onChange={(e) => setRating(Number(e.target.value))}
                className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm"
              >
                {[5, 4, 3, 2, 1].map((value) => (
                  <option key={value} value={value}>
                    {value} star{value === 1 ? '' : 's'}
                  </option>
                ))}
              </select>
            </div>
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Share your experience with this product"
              className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm min-h-[90px]"
              maxLength={500}
              required
            />
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 bg-[#0B1C2D] text-white rounded-lg text-sm font-medium disabled:opacity-50"
            >
              {submitting ? 'Submitting…' : 'Submit review'}
            </button>
          </form>
        ) : (
          <p className="mb-6 text-sm text-gray-600">
            <Link href="/auth/signin" className="text-blue-600 underline">
              Sign in
            </Link>{' '}
            to leave a review.
          </p>
        )}

        {error && <div className="mb-4 text-sm text-red-600">{error}</div>}
        {message && <div className="mb-4 text-sm text-green-700">{message}</div>}

        {loading ? (
          <p className="text-sm text-gray-500">Loading reviews…</p>
        ) : reviews.length === 0 ? (
          <p className="text-sm text-gray-500">No reviews yet. Be the first to review this product.</p>
        ) : (
          <div className="space-y-4">
            {reviews.map((review) => (
              <div key={review._id} className="border-b border-gray-100 pb-4 last:border-0">
                <div className="flex items-center gap-2 mb-1">
                  <span className="font-medium text-sm text-gray-900">{review.userName}</span>
                  <span className="text-xs text-yellow-600">{review.rating}/5</span>
                  <span className="text-xs text-gray-400">
                    {new Date(review.createdAt).toLocaleDateString()}
                  </span>
                </div>
                <p className="text-sm text-gray-600">{review.comment}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
