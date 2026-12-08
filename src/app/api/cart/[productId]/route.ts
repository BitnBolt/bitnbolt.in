import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import type { Session } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import User from '@/models/User';
import Product from '@/models/Products';
import mongoose from 'mongoose';
import { normalizeCartRaw, serializeCartLines, upsertCartLine, cartLineKey } from '@/lib/cart-lines';

export async function DELETE(req: Request, { params }: { params: Promise<{ productId: string }> }) {
  try {
    const session = (await getServerSession(authOptions)) as Session | null;
    if (!session?.user?.id) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }

    await connectDB();

    const { productId: productIdParam } = await params;
    let productId = productIdParam;
    if (!mongoose.Types.ObjectId.isValid(productId)) {
      const pBySlug = await Product.findOne({ slug: productId }).select('_id');
      if (!pBySlug) return NextResponse.json({ message: 'Invalid product' }, { status: 400 });
      productId = String(pBySlug._id);
    }

    const url = new URL(req.url);
    const variantId = url.searchParams.get('variantId') || undefined;

    const user = await User.findById(session.user.id).select('cart');
    if (!user) return NextResponse.json({ message: 'User not found' }, { status: 404 });

    const lines = normalizeCartRaw(user.cart).filter(
      (l) => cartLineKey(l.productId, l.variantId) !== cartLineKey(productId, variantId)
    );
    user.cart = serializeCartLines(lines);
    await user.save();

    return NextResponse.json({ message: 'Removed from cart' });
  } catch (error) {
    console.error('DELETE /api/cart/[productId] error', error);
    return NextResponse.json({ message: 'Failed to remove item' }, { status: 500 });
  }
}

export async function PATCH(req: Request, { params }: { params: Promise<{ productId: string }> }) {
  try {
    const session = (await getServerSession(authOptions)) as Session | null;
    if (!session?.user?.id) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }

    await connectDB();

    const { productId: productIdParam } = await params;
    let productId = productIdParam;
    if (!mongoose.Types.ObjectId.isValid(productId)) {
      const pBySlug = await Product.findOne({ slug: productId }).select('_id');
      if (!pBySlug) return NextResponse.json({ message: 'Invalid product' }, { status: 400 });
      productId = String(pBySlug._id);
    }

    const body = (await req.json().catch(() => ({}))) as { op?: 'inc' | 'dec'; variantId?: string };
    const op = body.op;
    const variantId = body.variantId ? String(body.variantId) : undefined;
    if (!op) return NextResponse.json({ message: 'op is required (inc|dec)' }, { status: 400 });

    const user = await User.findById(session.user.id).select('cart');
    if (!user) return NextResponse.json({ message: 'User not found' }, { status: 404 });

    const lines = normalizeCartRaw(user.cart);
    const existing = lines.find(
      (l) => cartLineKey(l.productId, l.variantId) === cartLineKey(productId, variantId)
    );
    const currentQty = existing?.quantity || 0;
    const nextQty = op === 'inc' ? currentQty + 1 : Math.max(0, currentQty - 1);
    user.cart = serializeCartLines(upsertCartLine(lines, productId, nextQty, variantId));
    await user.save();
    return NextResponse.json({ message: 'Cart updated', quantity: nextQty });
  } catch (error) {
    console.error('PATCH /api/cart/[productId] error', error);
    return NextResponse.json({ message: 'Failed to update item' }, { status: 500 });
  }
}
