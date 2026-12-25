import { NextRequest, NextResponse } from 'next/server';
import User from '@/models/User';
import SimulatorCustomer from '@/models/SimulatorCustomer';
import SimulatorOrder from '@/models/SimulatorOrder';
import { requireSimulatorAdmin } from '@/lib/simulator-admin';
import { customerStatus } from '@/lib/simulator-access';
import { expandModules } from '@/lib/simulator-catalog';

export async function GET(request: NextRequest) {
  const auth = await requireSimulatorAdmin(request, 'view');
  if (auth.error) return auth.error;

  const { searchParams } = new URL(request.url);
  const search = (searchParams.get('search') || '').trim();
  const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10));
  const limit = 20;

  let userIds: unknown[] | undefined;
  if (search) {
    const users = await User.find({
      $or: [
        { name: { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } },
      ],
    })
      .select('_id')
      .limit(200)
      .lean();
    userIds = users.map((u) => u._id);
  }

  const filter = userIds ? { userId: { $in: userIds } } : {};
  const [rows, total] = await Promise.all([
    SimulatorCustomer.find(filter)
      .sort({ lastOpenedAt: -1, updatedAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    SimulatorCustomer.countDocuments(filter),
  ]);

  const users = await User.find({ _id: { $in: rows.map((r) => r.userId) } })
    .select('name email')
    .lean();
  const userMap = new Map(users.map((u) => [String(u._id), u]));
  const paid = await SimulatorOrder.aggregate([
    { $match: { userId: { $in: rows.map((r) => r.userId) }, status: 'paid' } },
    { $group: { _id: '$userId', amount: { $sum: '$amount' }, count: { $sum: 1 } } },
  ]);
  const paidMap = new Map(paid.map((p) => [String(p._id), p]));

  return NextResponse.json({
    success: true,
    data: {
      customers: rows.map((row) => {
        const user = userMap.get(String(row.userId));
        const money = paidMap.get(String(row.userId));
        return {
          userId: String(row.userId),
          name: user?.name || '',
          email: user?.email || '',
          modules: expandModules(row.modules),
          status: customerStatus(row),
          amountPaid: money?.amount || 0,
          payments: money?.count || 0,
          firstActivatedAt: row.firstActivatedAt,
          lastOpenedAt: row.lastOpenedAt,
          deviceName: row.deviceName || '',
          deviceId: row.deviceId || '',
          blocked: row.blocked,
        };
      }),
      pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) },
    },
  });
}
