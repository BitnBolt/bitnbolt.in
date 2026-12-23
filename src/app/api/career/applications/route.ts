import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import CareerJob from '@/models/CareerJob';
import CareerApplication from '@/models/CareerApplication';
import { resolveJobTerms } from '@/lib/career-compensation';
import { newCareerAccessToken } from '@/lib/career-payments';
import { notifyAsync, reportSystemErrorAsync } from '@/lib/telegram-notify';

/** Public: submit application from career.bitnbolt.in */
export async function POST(request: NextRequest) {
  try {
    await connectDB();
    const body = await request.json();

    if (!body.jobId) {
      return NextResponse.json({ success: false, message: 'Job ID is required' }, { status: 400 });
    }
    if (!body.fullName?.trim() || !body.email?.trim() || !body.phone?.trim()) {
      return NextResponse.json(
        { success: false, message: 'Full name, email, and phone are required' },
        { status: 400 }
      );
    }

    const job = await CareerJob.findById(body.jobId);
    if (!job || !job.isPublished || !job.isOpen) {
      return NextResponse.json(
        { success: false, message: 'This role is not open for applications' },
        { status: 400 }
      );
    }

    const terms = resolveJobTerms(job);
    // The applicant must have seen the exact fee they are agreeing to
    if (
      terms.compensationType === 'paid_certificate' &&
      Number(body.acceptedCertificateFee) !== terms.certificateFee
    ) {
      return NextResponse.json(
        {
          success: false,
          message: 'Please refresh the page and accept the current certificate fee to apply',
        },
        { status: 409 }
      );
    }

    const email = String(body.email).trim().toLowerCase();
    const existing = await CareerApplication.findOne({
      jobId: job._id,
      email,
      // Unpaid attempts do not block a new one
      status: { $nin: ['withdrawn', 'rejected', 'payment_pending'] },
    });
    if (existing) {
      return NextResponse.json(
        { success: false, message: 'You have already applied to this role' },
        { status: 409 }
      );
    }

    const needsPayment = terms.compensationType === 'paid_certificate';

    const application = await CareerApplication.create({
      jobId: job._id,
      jobTitle: job.title,
      jobSlug: job.slug,
      fullName: String(body.fullName).trim(),
      email,
      phone: String(body.phone).trim(),
      college: body.college?.trim(),
      degree: body.degree?.trim(),
      graduationYear: body.graduationYear?.trim(),
      linkedin: body.linkedin?.trim(),
      github: body.github?.trim(),
      portfolio: body.portfolio?.trim(),
      preferredTrack: body.preferredTrack?.trim() || job.category,
      coverLetter: body.coverLetter?.trim(),
      resumeUrl: body.resumeUrl?.trim(),
      resumeFileName: body.resumeFileName?.trim(),
      source: body.source?.trim() || 'career.bitnbolt.in',
      status: needsPayment ? 'payment_pending' : 'submitted',
      ...(needsPayment ? { accessToken: newCareerAccessToken() } : {}),
      ...terms,
    });

    const isCap = job.type === 'cap';
    notifyAsync({
      domain: isCap ? 'cap' : 'career_applications',
      event: 'application.submitted',
      title: isCap ? 'New CAP application' : 'New internship application',
      body: `${application.fullName} (${application.email}) applied for ${job.title}${needsPayment ? ' · awaiting payment' : ''}`,
      severity: 'info',
      meta: {
        applicationId: String(application._id),
        jobId: String(job._id),
        phone: application.phone,
      },
    });

    return NextResponse.json({
      success: true,
      message: 'Application submitted',
      data: {
        applicationId: application._id,
        // Lets the applicant go straight to checkout
        paymentToken: needsPayment ? application.accessToken : undefined,
      },
    });
  } catch (error) {
    console.error('POST /api/career/applications error:', error);
    reportSystemErrorAsync({
      event: 'api.career.applications',
      title: 'Career application API failed',
      body: error instanceof Error ? error.message : 'Unknown error',
    });
    return NextResponse.json(
      { success: false, message: 'Failed to submit application' },
      { status: 500 }
    );
  }
}
