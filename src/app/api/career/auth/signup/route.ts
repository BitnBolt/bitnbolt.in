import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { connectDB } from '@/lib/db';
import User from '@/models/User';
import { ensureCareerProfile, publicCareerUser, requestHost, setCareerCookie, signCareerToken } from '@/lib/career-auth';
import { mailAsync, emailCustomerWelcome } from '@/lib/transactional-email';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const firstName = String(body.firstName || '').trim();
    const lastName = String(body.lastName || '').trim();
    const name = `${firstName} ${lastName}`.trim();
    if (!email || !password || !name) {
      return NextResponse.json({ success: false, message: 'Name, email and password are required.' }, { status: 400 });
    }
    if (password.length < 8) {
      return NextResponse.json({ success: false, message: 'Password must be at least 8 characters.' }, { status: 400 });
    }
    await connectDB();
    const existing = await User.findOne({ email });
    if (existing) {
      return NextResponse.json(
        { success: false, message: 'A BitnBolt account already uses this email. Sign in with that account.' },
        { status: 409 }
      );
    }
    const user = await User.create({
      name,
      email,
      password: await bcrypt.hash(password, 12),
      role: 'user',
      provider: 'credentials',
    });
    mailAsync(() => emailCustomerWelcome(email, name));
    const profile = await ensureCareerProfile(user);
    profile.firstName = firstName;
    profile.lastName = lastName;
    await profile.save();
    const response = NextResponse.json({ success: true, data: publicCareerUser(user, profile.toObject()) });
    return setCareerCookie(response, signCareerToken(String(user._id), user.email), requestHost(request));
  } catch {
    return NextResponse.json({ success: false, message: 'Could not create the account.' }, { status: 500 });
  }
}
