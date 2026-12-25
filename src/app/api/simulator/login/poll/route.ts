import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import SimulatorLogin from '@/models/SimulatorLogin';
import { hashSecret } from '@/lib/simulator-access';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const loginId = String(body.loginId || '');
    const pollSecret = String(body.pollSecret || '');
    if (!/^[a-f0-9]{32}$/.test(loginId) || !/^[a-f0-9]{48}$/.test(pollSecret)) {
      return NextResponse.json({ success: false, message: 'Invalid login' }, { status: 400 });
    }

    await connectDB();
    const login = await SimulatorLogin.findOne({ loginId, pollHash: hashSecret(pollSecret) });
    if (!login || login.expiresAt.getTime() < Date.now()) {
      return NextResponse.json({ success: false, message: 'Login expired' }, { status: 400 });
    }
    if (login.status === 'pending') {
      return NextResponse.json({ success: true, data: { status: 'pending' } });
    }
    if (login.status === 'denied') {
      return NextResponse.json({
        success: true,
        data: { status: 'denied', message: login.denyReason || 'Login was not approved' },
      });
    }

    const token = login.desktopToken;
    login.desktopToken = undefined;
    await login.save();
    if (!token) {
      return NextResponse.json({ success: true, data: { status: 'pending' } });
    }
    return NextResponse.json({ success: true, data: { status: 'approved', token } });
  } catch (error) {
    console.error('POST /api/simulator/login/poll', error);
    return NextResponse.json({ success: false, message: 'Could not check login' }, { status: 500 });
  }
}
