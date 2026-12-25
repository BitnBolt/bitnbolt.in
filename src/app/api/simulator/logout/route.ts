import { NextRequest, NextResponse } from 'next/server';
import { customerFromRequest } from '@/lib/simulator-access';

export async function POST(request: NextRequest) {
  try {
    const auth = await customerFromRequest(request);
    if (auth) {
      auth.customer.tokenHash = undefined;
      await auth.customer.save();
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('POST /api/simulator/logout', error);
    return NextResponse.json({ success: false, message: 'Could not log out' }, { status: 500 });
  }
}
