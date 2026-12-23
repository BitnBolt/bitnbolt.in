import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import CareerApplication from '@/models/CareerApplication';
import { extractAdminToken, verifyAdminToken } from '@/lib/admin-jwt';
import { canManageCareers } from '@/lib/career-admin';
import CareerPayment from '@/models/CareerPayment';
import { parseTerms } from '@/lib/career-compensation';
import {
  careerCertificateUrl,
  issueCertificateIfEligible,
  newCareerAccessToken,
} from '@/lib/career-payments';
import { actorFromToken, auditAsync } from '@/lib/admin-audit';
import { emailCareerCertificateFeeDue, mailAsync } from '@/lib/transactional-email';

const ALLOWED_STATUSES = [
  'payment_pending',
  'submitted',
  'under_review',
  'interview',
  'offered',
  'active',
  'completed',
  'rejected',
  'withdrawn',
] as const;

async function requireCareerAdmin(request: NextRequest) {
  const token = extractAdminToken(request);
  if (!token) return { error: NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 }) };
  const decoded = verifyAdminToken(token);
  if (!decoded) return { error: NextResponse.json({ success: false, message: 'Invalid token' }, { status: 401 }) };
  if (!canManageCareers(decoded)) {
    return {
      error: NextResponse.json(
        { success: false, message: 'Missing manage_careers permission' },
        { status: 403 }
      ),
    };
  }
  return { decoded };
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await connectDB();
    const auth = await requireCareerAdmin(request);
    if (auth.error) return auth.error;

    const { id } = await params;
    const application = await CareerApplication.findById(id)
      .populate('jobId', 'title slug type category location isOpen isPublished')
      .lean();

    if (!application) {
      return NextResponse.json(
        { success: false, message: 'Application not found' },
        { status: 404 }
      );
    }

    const payments = await CareerPayment.find({ applicationId: id })
      .select('-cashfreePaymentSessionId')
      .sort({ createdAt: -1 })
      .lean();
    const accessToken = (application as { accessToken?: string }).accessToken;

    return NextResponse.json({
      success: true,
      data: {
        application,
        payments,
        certificateUrl: accessToken ? careerCertificateUrl(accessToken) : null,
      },
    });
  } catch (error) {
    console.error('Admin career application get error:', error);
    return NextResponse.json(
      { success: false, message: 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await connectDB();
    const auth = await requireCareerAdmin(request);
    if (auth.error) return auth.error;

    const { id } = await params;
    const application = await CareerApplication.findById(id);
    if (!application) {
      return NextResponse.json(
        { success: false, message: 'Application not found' },
        { status: 404 }
      );
    }

    const body = await request.json();
    const previousStatus = application.status;
    const issued = Boolean(application.certificate?.number);

    if (issued && body.status !== undefined && body.status !== 'completed') {
      return NextResponse.json(
        { success: false, message: 'The certificate is already issued, so the status is locked' },
        { status: 400 }
      );
    }

    if (body.compensationType !== undefined && !issued && !application.certificateFeePaidAt) {
      const parsed = parseTerms(body);
      if (parsed.error !== undefined) {
        return NextResponse.json({ success: false, message: parsed.error }, { status: 400 });
      }
      application.compensationType = parsed.terms.compensationType;
      application.stipend = parsed.terms.stipend;
      application.certificateFee = parsed.terms.certificateFee;
    }

    if (!issued) {
      for (const key of ['internshipStart', 'internshipEnd'] as const) {
        if (body[key] === undefined) continue;
        const date = body[key] ? new Date(body[key]) : undefined;
        if (date && Number.isNaN(date.getTime())) {
          return NextResponse.json({ success: false, message: 'Invalid date' }, { status: 400 });
        }
        application[key] = date;
      }
    }

    if (body.status !== undefined) {
      if (!ALLOWED_STATUSES.includes(body.status)) {
        return NextResponse.json(
          { success: false, message: 'Invalid status' },
          { status: 400 }
        );
      }
      // An admin form opened before the payment arrived must not undo the confirmation
      if (body.status !== 'payment_pending') application.status = body.status;
    }

    if (body.adminNotes !== undefined) {
      application.adminNotes = String(body.adminNotes);
    }

    if (application.status === 'completed' && !issued) {
      const { internshipStart, internshipEnd } = application;
      if (!internshipStart || !internshipEnd || internshipEnd < internshipStart) {
        return NextResponse.json(
          { success: false, message: 'Set valid start and end dates before marking complete' },
          { status: 400 }
        );
      }
      if (!application.accessToken) application.accessToken = newCareerAccessToken();
    }

    await application.save();

    if (application.status === 'completed') {
      await issueCertificateIfEligible(application._id);
      const feeDue =
        application.compensationType === 'paid_certificate' && !application.certificateFeePaidAt;
      if (feeDue && (previousStatus !== 'completed' || body.resendPaymentLink === true)) {
        const url = careerCertificateUrl(application.accessToken as string);
        mailAsync(() =>
          emailCareerCertificateFeeDue({
            to: application.email,
            name: application.fullName,
            jobTitle: application.jobTitle,
            amount: application.certificateFee as number,
            url,
          })
        );
      }
    }

    if (previousStatus !== application.status) {
      auditAsync({
        admin: actorFromToken(auth.decoded),
        action: 'career.application.status',
        resourceType: 'career_application',
        resourceId: String(application._id),
        summary: `${application.fullName}: ${previousStatus} → ${application.status}`,
        request,
      });
    }

    return NextResponse.json({
      success: true,
      message: 'Application updated',
      data: { application },
    });
  } catch (error) {
    console.error('Admin career application update error:', error);
    return NextResponse.json(
      { success: false, message: 'Internal server error' },
      { status: 500 }
    );
  }
}
