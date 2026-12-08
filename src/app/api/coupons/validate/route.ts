import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Coupon, { computeCouponDiscount } from '@/models/Coupon';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
    const itemsTotal = Number(body.itemsTotal) || 0;

    if (!code) {
      return NextResponse.json({ message: 'Coupon code is required' }, { status: 400 });
    }

    await connectDB();
    const coupon = await Coupon.findOne({ code });
    if (!coupon || !coupon.isActive) {
      return NextResponse.json({ message: 'Invalid coupon code' }, { status: 404 });
    }
    if (coupon.expiresAt && coupon.expiresAt.getTime() < Date.now()) {
      return NextResponse.json({ message: 'This coupon has expired' }, { status: 400 });
    }
    if (coupon.usageLimit != null && coupon.usedCount >= coupon.usageLimit) {
      return NextResponse.json({ message: 'This coupon has reached its usage limit' }, { status: 400 });
    }
    if (itemsTotal < coupon.minOrderAmount) {
      return NextResponse.json(
        { message: `Minimum order amount is ₹${coupon.minOrderAmount}` },
        { status: 400 }
      );
    }

    const discountAmount = computeCouponDiscount(coupon, itemsTotal);

    return NextResponse.json({
      success: true,
      coupon: {
        code: coupon.code,
        type: coupon.type,
        value: coupon.value,
        discountAmount,
      },
    });
  } catch (error) {
    console.error('Coupon validate error:', error);
    return NextResponse.json({ message: 'Failed to validate coupon' }, { status: 500 });
  }
}
