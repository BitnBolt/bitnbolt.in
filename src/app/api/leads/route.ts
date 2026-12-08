import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Lead, { type LeadType } from '@/models/Lead';
import { notifyAsync, reportSystemErrorAsync } from '@/lib/telegram-notify';

const ALLOWED_TYPES: LeadType[] = ['contact', 'firmware', 'newsletter', 'pcb'];

function isEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const type = String(body.type || '') as LeadType;

    if (!ALLOWED_TYPES.includes(type)) {
      return NextResponse.json({ message: 'Invalid lead type' }, { status: 400 });
    }

    const email = String(body.email || '').trim().toLowerCase();
    if (!email || !isEmail(email)) {
      return NextResponse.json({ message: 'A valid email is required' }, { status: 400 });
    }

    const name = body.name ? String(body.name).trim() : undefined;
    const phone = body.phone ? String(body.phone).trim() : undefined;
    const company = body.company ? String(body.company).trim() : undefined;
    const service = body.service ? String(body.service).trim() : undefined;
    const message = body.message ? String(body.message).trim() : undefined;
    const source = body.source ? String(body.source).trim() : 'website';

    if (type !== 'newsletter') {
      if (!name) {
        return NextResponse.json({ message: 'Name is required' }, { status: 400 });
      }
      if ((type === 'contact' || type === 'firmware' || type === 'pcb') && !message) {
        return NextResponse.json({ message: 'Message is required' }, { status: 400 });
      }
    }

    await connectDB();

    if (type === 'newsletter') {
      const existing = await Lead.findOne({ type: 'newsletter', email }).sort({ createdAt: -1 });
      if (existing) {
        return NextResponse.json({
          success: true,
          message: 'You are already subscribed',
          alreadySubscribed: true,
        });
      }
    }

    const lead = await Lead.create({
      type,
      name,
      email,
      phone,
      company,
      service,
      message,
      source,
      meta: body.meta && typeof body.meta === 'object' ? body.meta : {},
      status: 'new',
    });

    const titleByType: Record<LeadType, string> = {
      contact: 'New contact inquiry',
      firmware: 'New firmware inquiry',
      newsletter: 'New newsletter subscriber',
      pcb: 'New PCB inquiry',
    };

    const bodyLines = [
      name ? `Name: ${name}` : null,
      `Email: ${email}`,
      phone ? `Phone: ${phone}` : null,
      company ? `Company: ${company}` : null,
      service ? `Service: ${service}` : null,
      message ? `Message: ${message}` : null,
      `Source: ${source}`,
    ]
      .filter(Boolean)
      .join('\n');

    notifyAsync({
      domain: 'service_inquiries',
      event: `lead.${type}`,
      title: titleByType[type],
      body: bodyLines,
      severity: 'info',
      meta: { leadId: String(lead._id), type, email },
    });

    return NextResponse.json({
      success: true,
      message:
        type === 'newsletter'
          ? 'Subscribed successfully'
          : 'Thanks — we received your message and will get back soon',
      leadId: lead._id,
    });
  } catch (error) {
    console.error('POST /api/leads error', error);
    reportSystemErrorAsync({
      event: 'api.leads',
      title: 'Lead submission failed',
      body: error instanceof Error ? error.message : 'Unknown error',
    });
    return NextResponse.json({ message: 'Failed to submit. Please try again.' }, { status: 500 });
  }
}
