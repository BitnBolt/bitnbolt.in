import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { requestHost, safePrintNext, setPrintCookie } from '@/lib/print3d-auth';
import User from '@/models/User';

export async function GET(request: NextRequest) {
  const next = safePrintNext(request.nextUrl.searchParams.get('next'));
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    const signIn = new URL('/auth/signin', request.nextUrl.origin);
    signIn.searchParams.set('callbackUrl', `${request.nextUrl.pathname}${request.nextUrl.search}`);
    return NextResponse.redirect(signIn);
  }
  await connectDB();
  const user = await User.findOne({ email: session.user.email.toLowerCase() });
  if (!user) return NextResponse.redirect(new URL('/auth/signin', request.nextUrl.origin));
  return setPrintCookie(NextResponse.redirect(next), String(user._id), user.email, requestHost(request));
}
