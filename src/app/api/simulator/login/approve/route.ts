import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import SimulatorLogin from '@/models/SimulatorLogin';
import {
  DEVICE_CONFLICT_MESSAGE,
  deviceAllowed,
  getOrCreateCustomer,
  hashSecret,
  newSecret,
} from '@/lib/simulator-access';

/** Called by the signed-in browser after BitnBolt login. */
export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ success: false, message: 'Sign in first' }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const loginId = String(body.loginId || '');
    if (!/^[a-f0-9]{32}$/.test(loginId)) {
      return NextResponse.json({ success: false, message: 'This login link is not valid' }, { status: 400 });
    }

    await connectDB();
    const login = await SimulatorLogin.findOne({ loginId });
    if (!login || login.expiresAt.getTime() < Date.now()) {
      return NextResponse.json({ success: false, message: 'This login link has expired. Start again in the app.' }, { status: 400 });
    }
    if (login.status !== 'pending') {
      return NextResponse.json({ success: true, data: { status: login.status } });
    }

    const customer = await getOrCreateCustomer(session.user.id);
    if (customer.blocked) {
      login.status = 'denied';
      login.denyReason = 'This account is blocked from the simulator. Contact BitnBolt.';
      await login.save();
      return NextResponse.json({ success: false, message: login.denyReason }, { status: 403 });
    }
    if (!deviceAllowed(customer, login.deviceId)) {
      login.status = 'denied';
      login.denyReason = DEVICE_CONFLICT_MESSAGE;
      await login.save();
      return NextResponse.json({ success: false, message: DEVICE_CONFLICT_MESSAGE }, { status: 409 });
    }

    const desktopToken = newSecret();
    customer.deviceId = login.deviceId;
    customer.deviceName = login.deviceName || customer.deviceName;
    customer.tokenHash = hashSecret(desktopToken);
    customer.lastOpenedAt = new Date();
    await customer.save();

    login.status = 'approved';
    login.userId = customer.userId;
    login.desktopToken = desktopToken;
    await login.save();

    return NextResponse.json({
      success: true,
      data: { status: 'approved', name: session.user.name || '', email: session.user.email || '' },
    });
  } catch (error) {
    console.error('POST /api/simulator/login/approve', error);
    return NextResponse.json({ success: false, message: 'Could not finish login' }, { status: 500 });
  }
}
