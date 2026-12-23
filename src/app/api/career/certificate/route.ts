import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import { findApplicationByToken, publicCertificateView } from '@/lib/career-payments';

/** Certificate and fee status for the holder of the private emailed link. */
export async function GET(request: NextRequest) {
  try {
    await connectDB();
    const app = await findApplicationByToken(request.nextUrl.searchParams.get('token'));
    if (!app) {
      return NextResponse.json(
        { success: false, message: 'This link is not valid' },
        { status: 404 }
      );
    }
    return NextResponse.json(
      { success: true, data: publicCertificateView(app) },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('GET /api/career/certificate error:', error);
    return NextResponse.json(
      { success: false, message: 'Failed to load certificate' },
      { status: 500 }
    );
  }
}
