import { NextRequest, NextResponse } from 'next/server';
import { clearCareerCookie, requestHost } from '@/lib/career-auth';

export async function POST(request: NextRequest) {
  return clearCareerCookie(NextResponse.json({ success: true }), requestHost(request));
}
