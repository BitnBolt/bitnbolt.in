import { NextResponse } from 'next/server';
import { catalogPayload } from '@/lib/simulator-access';

export async function GET() {
  try {
    return NextResponse.json({ success: true, data: await catalogPayload() });
  } catch (error) {
    console.error('GET /api/simulator/catalog', error);
    return NextResponse.json({ success: false, message: 'Could not load modules' }, { status: 500 });
  }
}
