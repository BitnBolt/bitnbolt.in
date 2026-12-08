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
  verifiedPurchase?: boolean;
};

type ViewerState = {
  authenticated: boolean;
  hasReviewed: boolean;
  canReview: boolean;
};

function Stars({
  value,
  onChange,
  size = 'md',
}: {
  value: number;
  onChange?: (n: number) => void;
  size?: 'sm' | 'md';
}) {
  const cls = size === 'sm' ? 'w-4 h-4' : 'w-6 h-6';
  return (
    <div className="flex items-center gap-0.5" role={onChange ? 'radiogroup' : undefined}>
      {[1, 2, 3, 4, 5].map((n) => {
        const filled = n <= value;
        const star = (
          <svg
            className={`${cls} ${filled ? 'text-amber-400' : 'text-gray-300'}`}
            fill="currentColor"
            viewBox="0 0 20 20"
            aria-hidden
          >
            <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
          </svg>
        );
        if (!onChange) return <span key={n}>{star}</span>;
        return (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={n === value}
            aria-label={`${n} star${n === 1 ? '' : 's'}`}
            onClick={() => onChange(n)}
            className="rounded p-0.5 hover:scale-105 transition-transform"
          >
            {star}
          </button>
        );
      })}
    </div>
  );
}

export default function ProductReviews({
  productId,
  initialAverage = 0,
  initialCount = 0,
}: {
  productId: string;
  initialAverage?: number;
  initialCount?: number;
}) {
  const { status } = useSession();
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [average, setAverage] = useState(initialAverage);
  const [count, setCount] = useState(initialCount);
  const [viewer, setViewer] = useState<ViewerState>({
    authenticated: false,
    hasReviewed: false,
    canReview: false,
  });

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        setLoading(true);
        setError(null);
        const res = await fetch(`/api/products/${productId}/reviews`);
        if (!res.ok) throw new Error('Failed to load reviews');
        const data = await res.json();
        if (cancelled) return;
        setReviews(data.reviews || []);
        if (data.summary) {
          setAverage(Number(data.summary.average) || 0);
          setCount(Number(data.summary.count) || 0);
        }
        if (data.viewer) {
          setViewer({
            authenticated: Boolean(data.viewer.authenticated),
            hasReviewed: Boolean(data.viewer.hasReviewed),
            canReview: Boolean(data.viewer.canReview),
          });
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load reviews');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    if (productId) void load();
    return () => {
      cancelled = true;
    };
  }, [productId, status]);

  const submitReview = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!viewer.canReview) return;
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
      setViewer((v) => ({ ...v, canReview: false, hasReviewed: true }));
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
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 mb-4 sm:mb-6">
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-[#0B1C2D]">Customer reviews</h2>
            <p className="text-sm text-gray-500 mt-1">
              {average.toFixed(1)} average · {count} rating{count === 1 ? '' : 's'}
            </p>
          </div>
          <Stars value={Math.round(average)} size="sm" />
        </div>

        {viewer.canReview ? (
          <form
            onSubmit={submitReview}
            className="mb-6 border border-gray-100 rounded-xl p-4 space-y-3 bg-gray-50"
          >
            <div className="flex flex-wrap items-center gap-3">
              <label className="text-sm font-medium text-gray-700">Your rating</label>
              <Stars value={rating} onChange={setRating} />
            </div>
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Share your experience with this product"
              className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm min-h-[90px]"
              maxLength={500}
              required
              minLength={3}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-gray-500">Verified buyers only · max 500 characters</p>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 bg-[#0B1C2D] text-white rounded-lg text-sm font-medium disabled:opacity-50"
              >
                {submitting ? 'Submitting…' : 'Submit review'}
              </button>
            </div>
          </form>
        ) : status === 'authenticated' && viewer.hasReviewed ? (
          <p className="mb-6 text-sm text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-lg px-3 py-2">
            You’ve already reviewed this product. Thank you!
          </p>
        ) : status === 'authenticated' ? (
          <p className="mb-6 text-sm text-gray-600 bg-gray-50 border border-gray-100 rounded-lg px-3 py-2">
            Reviews are limited to customers with a delivered order for this product.
          </p>
        ) : (
          <p className="mb-6 text-sm text-gray-600">
            <Link href="/auth/signin" className="text-blue-600 underline">
              Sign in
            </Link>{' '}
            after a delivered purchase to leave a review.
          </p>
        )}

        {error && <div className="mb-4 text-sm text-red-600">{error}</div>}
        {message && <div className="mb-4 text-sm text-green-700">{message}</div>}

        {loading ? (
          <p className="text-sm text-gray-500">Loading reviews…</p>
        ) : reviews.length === 0 ? (
          <p className="text-sm text-gray-500">No reviews yet. Be the first verified buyer to review.</p>
        ) : (
          <div className="space-y-4">
            {reviews.map((review) => (
              <div key={review._id} className="border-b border-gray-100 pb-4 last:border-0">
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <span className="font-medium text-sm text-gray-900">{review.userName}</span>
                  <Stars value={review.rating} size="sm" />
                  {review.verifiedPurchase !== false && (
                    <span className="text-[10px] uppercase tracking-wide text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                      Verified
                    </span>
                  )}
                  <span className="text-xs text-gray-400">
                    {new Date(review.createdAt).toLocaleDateString('en-IN')}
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
