import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Product from '@/models/Products';
import Vendor from '@/models/Vendor';
import { extractTokenFromHeader, verifyVendorToken } from '@/lib/vendor-jwt';

export async function GET(req: Request) {
  try {
    const token = extractTokenFromHeader(req.headers.get('authorization'));
    if (!token) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }

    const payload = verifyVendorToken(token);
    if (!payload) {
      return NextResponse.json({ message: 'Invalid token' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const threshold = Math.max(1, parseInt(searchParams.get('threshold') || '5', 10));

    await connectDB();
    const vendor = await Vendor.findById(payload.vendorId).select('_id');
    if (!vendor) {
      return NextResponse.json({ message: 'Vendor not found' }, { status: 404 });
    }

    const products = await Product.find({
      vendorId: vendor._id,
      stock: { $lte: threshold },
      isSuspended: false,
    })
      .sort({ stock: 1 })
      .limit(20)
      .select('name slug stock isPublished images')
      .lean();

    return NextResponse.json({
      success: true,
      threshold,
      products,
      count: products.length,
    });
  } catch (error) {
    console.error('Vendor low-stock error:', error);
    return NextResponse.json({ message: 'Failed to load low-stock products' }, { status: 500 });
  }
}
