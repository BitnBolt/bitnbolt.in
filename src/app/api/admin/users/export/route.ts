import { NextRequest, NextResponse } from 'next/server';
import type { Filter, Document } from 'mongodb';
import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';
import Admin from '@/models/Admin';
import { extractTokenFromHeader, verifyAdminToken } from '@/lib/admin-jwt';
import { canManageUsers } from '@/lib/admin-rbac';
import { csvResponse, toCsv } from '@/lib/csv';

export async function GET(request: NextRequest) {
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

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');
    const query = searchParams.get('query');
    const limit = Math.min(parseInt(searchParams.get('limit') || '5000', 10), 10000);

    const filter: Filter<Document> = {};
    if (status === 'verified') filter.emailVerified = true;
    else if (status === 'unverified') filter.emailVerified = false;

    if (query) {
      filter.$or = [
        { name: { $regex: query, $options: 'i' } },
        { email: { $regex: query, $options: 'i' } },
        { phoneNumber: { $regex: query, $options: 'i' } },
      ];
    }

    const users = await mongoose.connection
      .collection('users')
      .find(filter)
      .sort({ createdAt: -1 })
      .limit(limit)
      .project({
        name: 1,
        email: 1,
        phoneNumber: 1,
        emailVerified: 1,
        provider: 1,
        createdAt: 1,
      })
      .toArray();

    const csv = toCsv(
      ['id', 'name', 'email', 'phoneNumber', 'emailVerified', 'provider', 'createdAt'],
      users.map((user) => [
        String(user._id),
        user.name || '',
        user.email || '',
        user.phoneNumber || '',
        user.emailVerified ? 'yes' : 'no',
        user.provider || '',
        user.createdAt ? new Date(user.createdAt as string | Date).toISOString() : '',
      ])
    );

    return csvResponse(csv, `users-${new Date().toISOString().slice(0, 10)}.csv`);
  } catch (error) {
    console.error('Admin users export error:', error);
    return NextResponse.json({ success: false, message: 'Failed to export users' }, { status: 500 });
  }
}
