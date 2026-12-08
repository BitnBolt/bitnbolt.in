import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import type { Session } from 'next-auth';
import mongoose from 'mongoose';
import { authOptions } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import Order from '@/models/Order';
import Product from '@/models/Products';
import Review from '@/models/Review';

async function resolveProduct(idOrSlug: string) {
  if (mongoose.Types.ObjectId.isValid(idOrSlug)) {
    const byId = await Product.findById(idOrSlug).select('_id name rating');
    if (byId) return byId;
  }
  return Product.findOne({ slug: idOrSlug }).select('_id name rating');
}

async function hasDeliveredPurchase(userId: string, productId: mongoose.Types.ObjectId) {
  return Boolean(
    await Order.exists({
      userId,
      status: 'delivered',
      'items.productId': productId,
    })
  );
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    await connectDB();

    const product = await resolveProduct(id);
    if (!product) {
      return NextResponse.json({ message: 'Product not found' }, { status: 404 });
    }

    const session = (await getServerSession(authOptions)) as Session | null;
    const userId = session?.user?.id;

    const [reviews, existingReview, canReview] = await Promise.all([
      Review.find({ productId: product._id })
        .sort({ createdAt: -1 })
        .limit(50)
        .populate('userId', 'name')
        .lean(),
      userId
        ? Review.findOne({ productId: product._id, userId }).select('_id').lean()
        : Promise.resolve(null),
      userId ? hasDeliveredPurchase(userId, product._id) : Promise.resolve(false),
    ]);

    return NextResponse.json({
      success: true,
      summary: {
        average: product.rating?.average ?? 0,
        count: product.rating?.count ?? reviews.length,
      },
      viewer: {
        authenticated: Boolean(userId),
        hasReviewed: Boolean(existingReview),
        canReview: Boolean(userId && canReview && !existingReview),
      },
      reviews: reviews.map((review) => ({
        _id: review._id,
        rating: review.rating,
        comment: review.comment,
        createdAt: review.createdAt,
        userName:
          review.userId && typeof review.userId === 'object'
            ? (review.userId as { name?: string }).name || 'Customer'
            : 'Customer',
        verifiedPurchase: true,
      })),
    });
  } catch (error) {
    console.error('GET product reviews error:', error);
    return NextResponse.json({ message: 'Failed to load reviews' }, { status: 500 });
  }
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = (await getServerSession(authOptions)) as Session | null;
    if (!session?.user?.id) {
      return NextResponse.json({ message: 'Sign in to leave a review' }, { status: 401 });
    }

    const { id } = await params;
    const body = await req.json();
    const rating = Number(body.rating);
    const comment = typeof body.comment === 'string' ? body.comment.trim() : '';

    if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
      return NextResponse.json({ message: 'Rating must be between 1 and 5' }, { status: 400 });
    }
    if (!comment || comment.length < 3) {
      return NextResponse.json({ message: 'Please write a short review comment' }, { status: 400 });
    }

    await connectDB();
    const product = await resolveProduct(id);
    if (!product) {
      return NextResponse.json({ message: 'Product not found' }, { status: 404 });
    }

    const purchased = await hasDeliveredPurchase(session.user.id, product._id);
    if (!purchased) {
      return NextResponse.json(
        {
          message: 'Only customers with a delivered order for this product can leave a review',
        },
        { status: 403 }
      );
    }

    try {
      const review = await Review.create({
        productId: product._id,
        userId: session.user.id,
        rating: Math.round(rating),
        comment: comment.slice(0, 500),
      });

      const refreshed = (await Product.findById(product._id)
        .select('rating')
        .lean()) as { rating?: number } | null;

      return NextResponse.json({
        success: true,
        review: {
          _id: review._id,
          rating: review.rating,
          comment: review.comment,
          createdAt: review.createdAt,
          userName: session.user.name || 'You',
          verifiedPurchase: true,
        },
        productRating: refreshed?.rating,
      });
    } catch (err: unknown) {
      if ((err as { code?: number })?.code === 11000) {
        return NextResponse.json(
          { message: 'You have already reviewed this product' },
          { status: 409 }
        );
      }
      throw err;
    }
  } catch (error) {
    console.error('POST product review error:', error);
    return NextResponse.json({ message: 'Failed to submit review' }, { status: 500 });
  }
}
