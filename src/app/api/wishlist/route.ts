import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import type { Session } from 'next-auth';
import mongoose from 'mongoose';
import { authOptions } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import User from '@/models/User';
import Product from '@/models/Products';

export async function GET() {
  try {
    const session = (await getServerSession(authOptions)) as Session | null;
    if (!session?.user?.id) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }

    await connectDB();
    const user = await User.findById(session.user.id)
      .populate({
        path: 'wishlist',
        model: Product,
        select: 'name slug images finalPrice stock isPublished isSuspended',
      })
      .lean() as { wishlist?: unknown[] } | null;

    if (!user) {
      return NextResponse.json({ message: 'User not found' }, { status: 404 });
    }

    const items = ((user.wishlist as unknown[]) || []).filter(Boolean);
    return NextResponse.json({ success: true, items });
  } catch (error) {
    console.error('Wishlist GET error:', error);
    return NextResponse.json({ message: 'Failed to load wishlist' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const session = (await getServerSession(authOptions)) as Session | null;
    if (!session?.user?.id) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const productId = String(body.productId || '');
    if (!mongoose.Types.ObjectId.isValid(productId)) {
      return NextResponse.json({ message: 'Invalid product' }, { status: 400 });
    }

    await connectDB();
    const product = await Product.findById(productId).select('_id');
    if (!product) {
      return NextResponse.json({ message: 'Product not found' }, { status: 404 });
    }

    await User.findByIdAndUpdate(session.user.id, {
      $addToSet: { wishlist: product._id },
    });

    return NextResponse.json({ success: true, inWishlist: true });
  } catch (error) {
    console.error('Wishlist POST error:', error);
    return NextResponse.json({ message: 'Failed to update wishlist' }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const session = (await getServerSession(authOptions)) as Session | null;
    if (!session?.user?.id) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const productId = String(body.productId || new URL(req.url).searchParams.get('productId') || '');
    if (!mongoose.Types.ObjectId.isValid(productId)) {
      return NextResponse.json({ message: 'Invalid product' }, { status: 400 });
    }

    await connectDB();
    await User.findByIdAndUpdate(session.user.id, {
      $pull: { wishlist: productId },
    });

    return NextResponse.json({ success: true, inWishlist: false });
  } catch (error) {
    console.error('Wishlist DELETE error:', error);
    return NextResponse.json({ message: 'Failed to update wishlist' }, { status: 500 });
  }
}
