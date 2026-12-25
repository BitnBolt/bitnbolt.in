import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import SimulatorLogin from '@/models/SimulatorLogin';
import { getAppBaseUrl } from '@/lib/cashfree';
import { hashSecret, newSecret } from '@/lib/simulator-access';

function siteBase(request: NextRequest) {
  const host = request.headers.get('host');
  if (host?.startsWith('localhost') || host?.startsWith('127.0.0.1')) return `http://${host}`;
  return getAppBaseUrl();
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const deviceId = String(body.deviceId || '').trim();
    const deviceName = String(body.deviceName || '').trim().slice(0, 80);
    if (deviceId.length < 8 || deviceId.length > 128) {
      return NextResponse.json({ success: false, message: 'Invalid device' }, { status: 400 });
    }

    await connectDB();
    const loginId = newSecret(16);
    const pollSecret = newSecret(24);
    await SimulatorLogin.create({
      loginId,
      pollHash: hashSecret(pollSecret),
      deviceId,
      deviceName,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    });

    return NextResponse.json({
      success: true,
      data: {
        loginId,
        pollSecret,
        url: `${siteBase(request)}/simulator/connect?login=${loginId}`,
      },
    });
  } catch (error) {
    console.error('POST /api/simulator/login/start', error);
    return NextResponse.json({ success: false, message: 'Could not start login' }, { status: 500 });
  }
}
