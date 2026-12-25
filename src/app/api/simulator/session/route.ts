import { NextRequest, NextResponse } from 'next/server';
import {
  DEVICE_CONFLICT_MESSAGE,
  customerFromRequest,
  deviceAllowed,
  entitlementFor,
  requestDeviceId,
} from '@/lib/simulator-access';

async function load(request: NextRequest) {
  const auth = await customerFromRequest(request);
  if (!auth) {
    return NextResponse.json({ success: false, message: 'Please log in again' }, { status: 401 });
  }
  const deviceId = requestDeviceId(request);
  if (!deviceAllowed(auth.customer, deviceId)) {
    return NextResponse.json({ success: false, message: DEVICE_CONFLICT_MESSAGE }, { status: 409 });
  }
  if (!auth.customer.deviceId) {
    auth.customer.deviceId = deviceId;
    await auth.customer.save();
  }
  if (auth.customer.blocked) {
    return NextResponse.json(
      { success: false, message: 'This account is blocked from the simulator. Contact BitnBolt.' },
      { status: 403 }
    );
  }
  return NextResponse.json({
    success: true,
    data: await entitlementFor(auth.customer, auth.user),
  });
}

export async function GET(request: NextRequest) {
  try {
    return await load(request);
  } catch (error) {
    console.error('GET /api/simulator/session', error);
    return NextResponse.json({ success: false, message: 'Could not check access' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  return GET(request);
}
