import crypto from 'crypto';
import CareerApplication, { ICareerApplication } from '@/models/CareerApplication';
import CareerPayment, { ICareerPayment } from '@/models/CareerPayment';
import { getAppBaseUrl, getCashfreeClient, getCashfreeMode } from '@/lib/cashfree';
import {
  emailCareerCertificateReady,
  emailCareerInternshipConfirmed,
  mailAsync,
} from '@/lib/transactional-email';
import { notifyAsync } from '@/lib/telegram-notify';

export const CAREER_ORDER_PREFIX = 'CAREER_CERT_';

/** Error whose message is safe to show to the applicant. */
export class CareerPaymentError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function newCareerAccessToken() {
  return crypto.randomBytes(32).toString('hex');
}

export function careerCertificateUrl(token: string) {
  const base = (process.env.NEXT_PUBLIC_CAREER_URL || 'https://career.bitnbolt.in').replace(
    /\/$/,
    ''
  );
  return `${base}/certificate?token=${encodeURIComponent(token)}`;
}

export async function findApplicationByToken(token: unknown): Promise<ICareerApplication | null> {
  // The format check also stops query-operator objects from reaching MongoDB
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return null;
  return CareerApplication.findOne({ accessToken: token });
}

const CLOSED_STATUSES = ['rejected', 'withdrawn'];

/** What the holder of the private link may see. */
export function publicCertificateView(app: ICareerApplication) {
  return {
    fullName: app.fullName,
    jobTitle: app.jobTitle,
    completed: app.status === 'completed',
    confirmed: app.status === 'active' || app.status === 'completed',
    canPay:
      app.compensationType === 'paid_certificate' &&
      !app.certificateFeePaidAt &&
      !CLOSED_STATUSES.includes(app.status),
    compensationType: app.compensationType || 'unpaid',
    certificateFee: app.compensationType === 'paid_certificate' ? app.certificateFee : undefined,
    feePaidAt: app.certificateFeePaidAt,
    internshipStart: app.internshipStart,
    internshipEnd: app.internshipEnd,
    certificate: app.certificate?.number
      ? { number: app.certificate.number, issuedAt: app.certificate.issuedAt }
      : null,
  };
}

/**
 * Issue the certificate once the internship is completed and any fee is paid.
 * Safe to call repeatedly: only one caller can issue it.
 */
export async function issueCertificateIfEligible(applicationId: unknown) {
  const number = `BNB-${new Date().getFullYear()}-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
  const issued: ICareerApplication | null = await CareerApplication.findOneAndUpdate(
    {
      _id: applicationId,
      status: 'completed',
      'certificate.number': { $exists: false },
      $or: [
        { compensationType: { $ne: 'paid_certificate' } },
        { certificateFeePaidAt: { $exists: true } },
      ],
    },
    { $set: { certificate: { number, issuedAt: new Date() }, updatedAt: new Date() } },
    { new: true }
  );

  if (issued?.accessToken) {
    const url = careerCertificateUrl(issued.accessToken);
    mailAsync(() =>
      emailCareerCertificateReady({
        to: issued.email,
        name: issued.fullName,
        jobTitle: issued.jobTitle,
        certificateNumber: number,
        url,
      })
    );
  }
  return issued;
}

/** Ask Cashfree for the real order state and record it. Used by verify and by the webhook. */
export async function settleCertificatePayment(
  cashfreeOrderId: string
): Promise<'paid' | 'pending' | 'not_found'> {
  const payment: ICareerPayment | null = await CareerPayment.findOne({
    cashfreeOrderId,
    kind: 'certificate_fee',
  });
  if (!payment) return 'not_found';

  if (payment.status !== 'paid') {
    const cashfree = await getCashfreeClient();
    const { data: cfOrder } = await cashfree.PGFetchOrder(cashfreeOrderId);
    if (cfOrder.order_status !== 'PAID') return 'pending';

    if (
      cfOrder.order_currency !== payment.currency ||
      Math.abs(Number(cfOrder.order_amount) - payment.amount) > 0.001
    ) {
      throw new Error(`Career payment amount mismatch for ${cashfreeOrderId}`);
    }

    let paymentId: string | undefined;
    try {
      const { data } = await cashfree.PGOrderFetchPayments(cashfreeOrderId);
      const success = (data || []).find((p) => String(p.payment_status) === 'SUCCESS');
      if (success?.cf_payment_id != null) paymentId = String(success.cf_payment_id);
    } catch (error) {
      console.error('Career payment: could not fetch payment id:', error);
    }

    const paidAt = new Date();
    const claimed = await CareerPayment.findOneAndUpdate(
      { _id: payment._id, status: { $ne: 'paid' } },
      {
        $set: {
          status: 'paid',
          paidAt,
          method: 'cashfree',
          ...(paymentId ? { cashfreePaymentId: paymentId, reference: paymentId } : {}),
        },
      }
    );
    if (claimed) {
      notifyAsync({
        domain: 'payments',
        event: 'career.certificate_fee.paid',
        title: 'Certificate fee received',
        body: `₹${payment.amount} · ${cashfreeOrderId}`,
        severity: 'info',
        meta: { applicationId: String(payment.applicationId), paymentId: paymentId || null },
      });
    }
  }

  // Runs on every call so a crash between these steps heals on the next webhook or verify
  await CareerApplication.updateOne(
    { _id: payment.applicationId, certificateFeePaidAt: { $exists: false } },
    { $set: { certificateFeePaidAt: payment.paidAt || new Date() } }
  );

  // Paying confirms the internship. Only one caller can make this change, so one email is sent.
  const confirmed: ICareerApplication | null = await CareerApplication.findOneAndUpdate(
    { _id: payment.applicationId, status: 'payment_pending' },
    { $set: { status: 'active', updatedAt: new Date() } },
    { new: true }
  );
  if (confirmed) {
    mailAsync(() =>
      emailCareerInternshipConfirmed({
        to: confirmed.email,
        name: confirmed.fullName,
        jobTitle: confirmed.jobTitle,
        amount: payment.amount,
        orderId: cashfreeOrderId,
        url: careerCertificateUrl(confirmed.accessToken as string),
      })
    );
  }

  await issueCertificateIfEligible(payment.applicationId);
  return 'paid';
}

function httpStatus(error: unknown) {
  return (error as { response?: { status?: number } })?.response?.status;
}

/** Start a certificate fee checkout, or resume one that is still open. */
export async function startCertificatePayment(app: ICareerApplication) {
  if (CLOSED_STATUSES.includes(app.status)) {
    throw new CareerPaymentError('This application is closed');
  }
  if (app.compensationType !== 'paid_certificate' || !app.certificateFee) {
    throw new CareerPaymentError('No payment is needed for this certificate');
  }
  if (app.certificateFeePaidAt) return { alreadyPaid: true as const };

  if (
    app.status === 'payment_pending' &&
    (await CareerApplication.exists({
      _id: { $ne: app._id },
      jobId: app.jobId,
      email: app.email,
      status: { $nin: [...CLOSED_STATUSES, 'payment_pending'] },
    }))
  ) {
    throw new CareerPaymentError('You already have a confirmed application for this role', 409);
  }

  const phone = app.phone.replace(/\D/g, '').slice(-10);
  if (phone.length !== 10) {
    throw new CareerPaymentError(
      'The phone number on your application is not valid. Please contact careers@bitnbolt.com.'
    );
  }

  const amount = app.certificateFee;
  const mode = await getCashfreeMode();
  const cashfree = await getCashfreeClient();

  const open: ICareerPayment[] = await CareerPayment.find({
    applicationId: app._id,
    kind: 'certificate_fee',
    status: 'created',
  }).sort({ createdAt: -1 });

  for (const payment of open) {
    const orderId = payment.cashfreeOrderId as string;
    // Another request is still creating this order
    if (
      !payment.cashfreePaymentSessionId &&
      Date.now() - new Date(payment.createdAt).getTime() < 60_000
    ) {
      throw new CareerPaymentError('Payment is being prepared. Try again in a minute.', 409);
    }

    let orderStatus: string | undefined;
    try {
      orderStatus = (await cashfree.PGFetchOrder(orderId)).data.order_status;
    } catch (error) {
      if (httpStatus(error) !== 404) throw error;
    }

    if (orderStatus === 'PAID') {
      await settleCertificatePayment(orderId);
      return { alreadyPaid: true as const };
    }
    if (orderStatus === 'ACTIVE') {
      if (payment.amount === amount && payment.cashfreePaymentSessionId) {
        return {
          alreadyPaid: false as const,
          paymentSessionId: payment.cashfreePaymentSessionId,
          mode,
        };
      }
      // The fee changed: close the old order so it cannot be paid as well
      await cashfree.PGTerminateOrder(orderId, { order_status: 'TERMINATED' });
    }
    payment.status = 'failed';
    await payment.save();
  }

  const attempt = (await CareerPayment.countDocuments({
    applicationId: app._id,
    kind: 'certificate_fee',
  })) + 1;
  const orderId = `${CAREER_ORDER_PREFIX}${String(app._id)}_${attempt}`;

  let payment: ICareerPayment;
  try {
    // The unique order id lets only one of two simultaneous clicks through
    payment = await CareerPayment.create({
      applicationId: app._id,
      kind: 'certificate_fee',
      amount,
      cashfreeOrderId: orderId,
    });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) {
      throw new CareerPaymentError('Payment is being prepared. Try again in a minute.', 409);
    }
    throw error;
  }

  try {
    const { data } = await cashfree.PGCreateOrder({
      order_id: orderId,
      order_amount: amount,
      order_currency: 'INR',
      customer_details: {
        customer_id: String(app._id),
        customer_phone: phone,
        customer_name: app.fullName,
        customer_email: app.email,
      },
      order_meta: {
        return_url: `${careerCertificateUrl(app.accessToken as string)}&payment=return`,
        notify_url: `${getAppBaseUrl()}/api/payment/webhook/cashfree`,
      },
      order_note: 'BitnBolt internship fee',
    });
    if (!data.payment_session_id) throw new Error('Cashfree returned no payment session');
    payment.cashfreePaymentSessionId = data.payment_session_id;
    await payment.save();
    return {
      alreadyPaid: false as const,
      paymentSessionId: data.payment_session_id,
      mode,
    };
  } catch (error) {
    payment.status = 'failed';
    await payment.save();
    throw error;
  }
}
