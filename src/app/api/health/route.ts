import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';

export const dynamic = 'force-dynamic';

/** Liveness for staging/CI smoke checks. */
export async function GET() {
  let db: 'ok' | 'error' = 'ok';
  try {
    await connectDB();
    const native = mongoose.connection.db;
    if (!native) throw new Error('No database handle');
    await native.admin().ping();
  } catch (error) {
    console.error('Health DB check failed:', error);
    db = 'error';
  }

  const ok = db === 'ok';
  return NextResponse.json(
    {
      ok,
      service: 'bitnbolt.in',
      db,
      ts: new Date().toISOString(),
    },
    { status: ok ? 200 : 503 }
  );
}
