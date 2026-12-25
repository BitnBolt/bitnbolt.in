import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import User from '@/models/User';
import SimulatorOrder from '@/models/SimulatorOrder';
import { requireSimulatorAdmin } from '@/lib/simulator-admin';
import { customerStatus, getOrCreateCustomer } from '@/lib/simulator-access';
import { expandModules, isSimulatorModule } from '@/lib/simulator-catalog';
import { auditAsync } from '@/lib/admin-audit';

async function loadUser(userId: string) {
  if (!mongoose.Types.ObjectId.isValid(userId)) return null;
  return User.findById(userId).select('name email');
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ userId: string }> }
) {
  const auth = await requireSimulatorAdmin(request, 'view');
  if (auth.error) return auth.error;
  const { userId } = await params;
  const user = await loadUser(userId);
  if (!user) return NextResponse.json({ success: false, message: 'User not found' }, { status: 404 });
  const customer = await getOrCreateCustomer(userId);
  const orders = await SimulatorOrder.find({ userId }).sort({ createdAt: -1 }).limit(50).lean();
  return NextResponse.json({
    success: true,
    data: {
      userId,
      name: user.name,
      email: user.email,
      modules: expandModules(customer.modules),
      owned: customer.modules,
      status: customerStatus(customer),
      blocked: customer.blocked,
      deviceId: customer.deviceId || '',
      deviceName: customer.deviceName || '',
      firstActivatedAt: customer.firstActivatedAt,
      lastOpenedAt: customer.lastOpenedAt,
      orders,
    },
  });
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ userId: string }> }
) {
  const auth = await requireSimulatorAdmin(request, 'customers');
  if (auth.error || !auth.admin) return auth.error!;
  const { userId } = await params;
  const user = await loadUser(userId);
  if (!user) return NextResponse.json({ success: false, message: 'User not found' }, { status: 404 });

  const body = await request.json().catch(() => ({}));
  const action = String(body.action || '');
  const customer = await getOrCreateCustomer(userId);

  if (action === 'grant' || action === 'revoke') {
    const moduleId = String(body.module || '');
    if (!isSimulatorModule(moduleId)) {
      return NextResponse.json({ success: false, message: 'Unknown module' }, { status: 400 });
    }
    if (action === 'grant') {
      const next = new Set(customer.modules);
      next.add(moduleId);
      customer.modules = moduleId === 'full' ? ['full'] : [...next];
      if (!customer.firstActivatedAt) customer.firstActivatedAt = new Date();
    } else if (moduleId === 'full' || customer.modules.includes('full')) {
      customer.modules = customer.modules.filter((id: string) => id !== 'full' && id !== moduleId);
      if (moduleId === 'full') customer.modules = [];
    } else {
      customer.modules = customer.modules.filter((id: string) => id !== moduleId);
    }
  } else if (action === 'reset-device') {
    customer.deviceId = undefined;
    customer.deviceName = undefined;
    customer.tokenHash = undefined;
  } else if (action === 'block') {
    customer.blocked = true;
    customer.tokenHash = undefined;
  } else if (action === 'unblock') {
    customer.blocked = false;
  } else {
    return NextResponse.json({ success: false, message: 'Unknown action' }, { status: 400 });
  }

  await customer.save();
  auditAsync({
    admin: auth.admin,
    action: `simulator.${action}`,
    resourceType: 'simulator_customer',
    resourceId: userId,
    summary: `${action} for ${user.email}${body.module ? ` (${body.module})` : ''}`,
    meta: { action, module: body.module || null },
    request,
  });

  return NextResponse.json({ success: true, data: { modules: expandModules(customer.modules), blocked: customer.blocked } });
}
