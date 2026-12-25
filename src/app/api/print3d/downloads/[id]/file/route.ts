import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import { requirePrintUser } from '@/lib/print3d-auth';
import PrintDownload from '@/models/PrintDownload';

const MAX_BYTES = 12 * 1024 * 1024;

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  await connectDB();
  const user = await requirePrintUser(request);
  if (!user) return NextResponse.json({ success: false, message: 'Please login with BitnBolt.' }, { status: 401 });
  const { id } = await context.params;
  const download = await PrintDownload.findOne({ _id: id, userId: user._id, status: 'paid' });
  if (!download?.fileData) return NextResponse.json({ success: false, message: 'File is not saved yet.' }, { status: 404 });
  return new NextResponse(download.fileData, {
    headers: {
      'Content-Type': download.fileType || 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${(download.fileNameStored || 'design').replace(/"/g, '')}"`,
    },
  });
}

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  await connectDB();
  const user = await requirePrintUser(request);
  if (!user) return NextResponse.json({ success: false, message: 'Please login with BitnBolt.' }, { status: 401 });
  const { id } = await context.params;
  const download = await PrintDownload.findOne({ _id: id, userId: user._id, status: 'paid' });
  if (!download) return NextResponse.json({ success: false, message: 'Pay before saving this file.' }, { status: 402 });
  const form = await request.formData();
  const file = form.get('file');
  if (!(file instanceof File)) return NextResponse.json({ success: false, message: 'File is required.' }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ success: false, message: 'File is larger than 12 MB.' }, { status: 400 });
  download.fileNameStored = file.name.slice(0, 180);
  download.fileType = file.type || 'application/octet-stream';
  download.fileData = Buffer.from(await file.arrayBuffer());
  await download.save();
  return NextResponse.json({ success: true });
}
