import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';
import Admin from '@/models/Admin';
import Order from '@/models/Order';
import { extractTokenFromHeader, verifyAdminToken } from '@/lib/admin-jwt';
import { canManageUsers } from '@/lib/admin-rbac';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const token = extractTokenFromHeader(request.headers.get('authorization'));
    if (!token) {
      return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
    }

    const payload = verifyAdminToken(token);
    if (!payload) {
      return NextResponse.json({ success: false, message: 'Invalid or expired token' }, { status: 401 });
    }

    if (!canManageUsers(payload)) {
      return NextResponse.json(
        { success: false, message: 'Forbidden: manage_users permission required' },
        { status: 403 }
      );
    }

    await connectDB();
    const admin = await Admin.findById(payload.adminId);
    if (!admin || !admin.isActive) {
      return NextResponse.json({ success: false, message: 'Admin not found' }, { status: 404 });
    }

    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ success: false, message: 'Invalid user id' }, { status: 400 });
    }

    const userObjectId = new mongoose.Types.ObjectId(id);
    const user = await mongoose.connection.collection('users').findOne(
      { _id: userObjectId },
      {
        projection: {
          password: 0,
          resetPasswordOTP: 0,
          resetPasswordOTPExpiry: 0,
          verificationToken: 0,
          verificationTokenExpiry: 0,
          cart: 0,
          wishlist: 0,
        },
      }
    );

    if (!user) {
      return NextResponse.json({ success: false, message: 'User not found' }, { status: 404 });
    }

    const [orders, orderStats] = await Promise.all([
      Order.find({ userId: userObjectId })
        .sort({ createdAt: -1 })
        .limit(20)
        .select('orderId status paymentDetails orderSummary createdAt shippingAddress')
        .lean(),
      Order.aggregate([
        { $match: { userId: userObjectId } },
        {
          $group: {
            _id: null,
            orderCount: { $sum: 1 },
            totalSpent: { $sum: '$orderSummary.totalAmount' },
            paidSpent: {
              $sum: {
                $cond: [{ $eq: ['$paymentDetails.status', 'paid'] }, '$orderSummary.totalAmount', 0],
              },
            },
          },
        },
      ]),
    ]);

    const stats = orderStats[0] || { orderCount: 0, totalSpent: 0, paidSpent: 0 };

    return NextResponse.json({
      success: true,
      user: {
        _id: String(user._id),
        name: user.name,
        email: user.email,
        phoneNumber: user.phoneNumber,
        emailVerified: Boolean(user.emailVerified),
        provider: user.provider,
        role: user.role,
        deliveryAddress: user.deliveryAddress || null,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      },
      stats: {
        orderCount: stats.orderCount || 0,
        totalSpent: stats.totalSpent || 0,
        paidSpent: stats.paidSpent || 0,
      },
      recentOrders: orders.map((order) => ({
        orderId: order.orderId,
        status: order.status,
        paymentMethod: order.paymentDetails?.method,
        paymentStatus: order.paymentDetails?.status,
        totalAmount: order.orderSummary?.totalAmount || 0,
        city: order.shippingAddress?.city,
        createdAt: order.createdAt,
      })),
    });
  } catch (error) {
    console.error('GET /api/admin/users/[id] error:', error);
    return NextResponse.json({ success: false, message: 'Failed to load user' }, { status: 500 });
  }
}
