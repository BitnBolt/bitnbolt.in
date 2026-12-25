import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { connectDB } from '@/lib/db';
import User from '@/models/User';
import { ensureCareerProfile, publicCareerUser, requestHost, setCareerCookie, signCareerToken } from '@/lib/career-auth';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!email || !password) {
      return NextResponse.json({ success: false, message: 'Email and password are required.' }, { status: 400 });
    }
    await connectDB();
    const user = await User.findOne({ email });
    if (!user) {
      return NextResponse.json({ success: false, message: 'Invalid email or password.' }, { status: 401 });
    }
    if (!user.password) {
      return NextResponse.json(
        { success: false, message: 'This BitnBolt account uses Google. Continue with Google.' },
        { status: 401 }
      );
    }
    const ok = await bcrypt.compare(password, user.password);
    if (!ok) {
      return NextResponse.json({ success: false, message: 'Invalid email or password.' }, { status: 401 });
    }
    const profile = await ensureCareerProfile(user);
    const response = NextResponse.json({ success: true, data: publicCareerUser(user, profile.toObject()) });
    return setCareerCookie(response, signCareerToken(String(user._id), user.email), requestHost(request));
  } catch {
    return NextResponse.json({ success: false, message: 'Could not sign in.' }, { status: 500 });
  }
}
