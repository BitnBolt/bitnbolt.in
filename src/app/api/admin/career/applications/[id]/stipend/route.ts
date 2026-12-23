import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';
import CareerApplication from '@/models/CareerApplication';
import CareerPayment from '@/models/CareerPayment';
import { extractAdminToken, verifyAdminToken } from '@/lib/admin-jwt';
import { canManagePayments } from '@/lib/admin-rbac';
import { actorFromToken, auditAsync } from '@/lib/admin-audit';
import { emailCareerStipendPaid, mailAsync } from '@/lib/transactional-email';

const METHODS = ['bank_transfer', 'upi', 'other'];

/** Record a stipend already sent to an intern. This does not move money. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const token = extractAdminToken(request);
    const decoded = token ? verifyAdminToken(token) : null;
    if (!decoded) {
      return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
    }
    if (!canManagePayments(decoded)) {
      return NextResponse.json(
        { success: false, message: 'Missing manage_payments permission' },
        { status: 403 }
      );
    }

    await connectDB();
    const { id } = await params;
    const application = mongoose.Types.ObjectId.isValid(id)
      ? await CareerApplication.findById(id)
      : null;
    if (!application) {
      return NextResponse.json(
        { success: false, message: 'Application not found' },
        { status: 404 }
      );
    }
    if (
      application.compensationType !== 'stipend' ||
      !['active', 'completed'].includes(application.status)
    ) {
      return NextResponse.json(
        {
          success: false,
          message: 'Stipends can only be recorded for active or completed stipend internships',
        },
        { status: 400 }
      );
    }

    const body = await request.json();
    const amount = Math.round(Number(body.amount) * 100) / 100;
    const reference = String(body.reference ?? '').trim();
    const notes = String(body.notes ?? '').trim();
    const method = METHODS.includes(body.method) ? body.method : 'bank_transfer';
    const paidAt = body.paidAt ? new Date(body.paidAt) : new Date();

    if (!Number.isFinite(amount) || amount < 1) {
      return NextResponse.json(
        { success: false, message: 'Amount must be at least ₹1' },
        { status: 400 }
      );
    }
    if (!reference) {
      return NextResponse.json(
        { success: false, message: 'UTR / reference is required' },
        { status: 400 }
      );
    }
    if (Number.isNaN(paidAt.getTime())) {
      return NextResponse.json({ success: false, message: 'Invalid date' }, { status: 400 });
    }
    if (await CareerPayment.exists({ applicationId: application._id, kind: 'stipend', reference })) {
      return NextResponse.json(
        { success: false, message: 'A stipend with this reference is already recorded' },
        { status: 409 }
      );
    }

    const actor = actorFromToken(decoded);
    const payment = await CareerPayment.create({
      applicationId: application._id,
      kind: 'stipend',
      amount,
      status: 'paid',
      method,
      reference,
      notes: notes || undefined,
      paidAt,
      recordedBy: String(actor._id),
      recordedByName: actor.admin_name || actor.email || 'admin',
    });

    auditAsync({
      admin: actor,
      action: 'career.stipend.record',
      resourceType: 'career_application',
      resourceId: String(application._id),
      summary: `Recorded stipend ₹${amount} to ${application.fullName}`,
      meta: { amount, method, reference, paidAt },
      request,
    });
    mailAsync(() =>
      emailCareerStipendPaid({
        to: application.email,
        name: application.fullName,
        jobTitle: application.jobTitle,
        amount,
        reference,
      })
    );

    return NextResponse.json({ success: true, data: { payment } }, { status: 201 });
  } catch (error) {
    console.error('Record career stipend error:', error);
    return NextResponse.json(
      { success: false, message: 'Internal server error' },
      { status: 500 }
    );
  }
}
