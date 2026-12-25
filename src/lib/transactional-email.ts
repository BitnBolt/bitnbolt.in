import { sendEmail } from '@/lib/email';
import { getAppBaseUrl } from '@/lib/cashfree';

function customerBase() {
  return getAppBaseUrl();
}

function vendorBase() {
  return (process.env.NEXT_PUBLIC_VENDOR_URL || 'https://vendor.bitnbolt.in').replace(/\/$/, '');
}

function adminBase() {
  return (process.env.NEXT_PUBLIC_ADMIN_URL || 'https://admin.bitnbolt.in').replace(/\/$/, '');
}

function escapeHtml(input: string) {
  return String(input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function layout(opts: {
  title: string;
  preview?: string;
  bodyHtml: string;
  ctaLabel?: string;
  ctaUrl?: string;
}) {
  const cta =
    opts.ctaLabel && opts.ctaUrl
      ? `<div style="text-align:center;margin:28px 0;">
          <a href="${escapeHtml(opts.ctaUrl)}" style="background:#0B1C2D;color:#fff;padding:12px 22px;text-decoration:none;border-radius:8px;display:inline-block;font-weight:600;">
            ${escapeHtml(opts.ctaLabel)}
          </a>
        </div>`
      : '';

  return `<!DOCTYPE html>
<html>
<body style="margin:0;padding:0;background:#f3f4f6;font-family:Arial,Helvetica,sans-serif;color:#111827;">
  ${opts.preview ? `<div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(opts.preview)}</div>` : ''}
  <div style="max-width:600px;margin:24px auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb;">
    <div style="background:#0B1C2D;color:#fff;padding:18px 24px;">
      <div style="font-size:18px;font-weight:700;letter-spacing:0.02em;">BitnBolt</div>
      <div style="font-size:13px;opacity:0.85;margin-top:4px;">${escapeHtml(opts.title)}</div>
    </div>
    <div style="padding:24px;">
      ${opts.bodyHtml}
      ${cta}
      <p style="font-size:12px;color:#6b7280;margin-top:28px;border-top:1px solid #eee;padding-top:16px;">
        This is an automated message from BitnBolt. If you did not expect this email, you can ignore it.
      </p>
    </div>
  </div>
</body>
</html>`;
}

/** Fire-and-forget; never throws to callers. */
export function mailAsync(task: () => Promise<unknown>) {
  void Promise.resolve()
    .then(task)
    .catch((err) => console.error('Transactional email failed:', err));
}

async function send(opts: {
  to: string;
  name?: string;
  subject: string;
  title: string;
  preview?: string;
  bodyHtml: string;
  ctaLabel?: string;
  ctaUrl?: string;
  tags: string[];
}) {
  if (!opts.to || !process.env.BREVO_API_KEY) {
    if (!process.env.BREVO_API_KEY) {
      console.warn('BREVO_API_KEY missing — skipping email:', opts.subject);
    }
    return { success: false, skipped: true };
  }

  return sendEmail({
    to: [{ email: opts.to, name: opts.name }],
    subject: opts.subject,
    htmlContent: layout({
      title: opts.title,
      preview: opts.preview,
      bodyHtml: opts.bodyHtml,
      ctaLabel: opts.ctaLabel,
      ctaUrl: opts.ctaUrl,
    }),
    tags: opts.tags,
  });
}

function money(amount?: number) {
  if (amount == null || Number.isNaN(Number(amount))) return '—';
  return `₹${Number(amount).toLocaleString('en-IN')}`;
}

// ——— Customer ———

export async function emailCustomerWelcome(to: string, name?: string) {
  return send({
    to,
    name,
    subject: 'Welcome to BitnBolt',
    title: 'Welcome',
    preview: 'Your BitnBolt account is ready',
    bodyHtml: `
      <p>Hello ${escapeHtml(name || 'there')},</p>
      <p>Thanks for joining BitnBolt. You can shop electronics, track orders, and manage your profile from your account.</p>
    `,
    ctaLabel: 'Go to shop',
    ctaUrl: `${customerBase()}/product`,
    tags: ['customer', 'welcome'],
  });
}

export async function emailCustomerOrderPlaced(opts: {
  to: string;
  name?: string;
  orderId: string;
  totalAmount: number;
  paymentMethod: string;
  isGuest?: boolean;
}) {
  return send({
    to: opts.to,
    name: opts.name,
    subject: `Order placed · ${opts.orderId}`,
    title: 'Order confirmation',
    preview: `We received order ${opts.orderId}`,
    bodyHtml: `
      <p>Hello ${escapeHtml(opts.name || 'there')},</p>
      <p>Your order <strong>${escapeHtml(opts.orderId)}</strong> has been placed.</p>
      <ul>
        <li>Total: <strong>${money(opts.totalAmount)}</strong></li>
        <li>Payment: <strong>${escapeHtml(opts.paymentMethod.toUpperCase())}</strong></li>
      </ul>
      ${
        opts.paymentMethod === 'online'
          ? '<p>We will confirm the order as soon as payment succeeds.</p>'
          : '<p>Pay cash on delivery when your package arrives.</p>'
      }
    `,
    ctaLabel: 'View order',
    ctaUrl: `${customerBase()}/orders/${encodeURIComponent(opts.orderId)}`,
    tags: ['customer', 'order-placed'],
  });
}

export async function emailCustomerPaymentUpdate(opts: {
  to: string;
  name?: string;
  orderId: string;
  status: 'paid' | 'failed';
  totalAmount?: number;
}) {
  const ok = opts.status === 'paid';
  return send({
    to: opts.to,
    name: opts.name,
    subject: ok
      ? `Payment received · ${opts.orderId}`
      : `Payment failed · ${opts.orderId}`,
    title: ok ? 'Payment successful' : 'Payment failed',
    bodyHtml: `
      <p>Hello ${escapeHtml(opts.name || 'there')},</p>
      <p>${
        ok
          ? `Payment for order <strong>${escapeHtml(opts.orderId)}</strong> was successful${
              opts.totalAmount != null ? ` (${money(opts.totalAmount)})` : ''
            }. Your order is confirmed.`
          : `Payment for order <strong>${escapeHtml(opts.orderId)}</strong> failed or was cancelled. The order was not completed.`
      }</p>
    `,
    ctaLabel: ok ? 'View order' : 'Try again',
    ctaUrl: ok
      ? `${customerBase()}/orders/${encodeURIComponent(opts.orderId)}`
      : `${customerBase()}/checkout`,
    tags: ['customer', ok ? 'payment-success' : 'payment-failed'],
  });
}

export async function emailCustomerShipmentUpdate(opts: {
  to: string;
  name?: string;
  orderId: string;
  status: string;
  awb?: string;
  courierName?: string;
  trackUrl?: string;
}) {
  return send({
    to: opts.to,
    name: opts.name,
    subject: `Shipment update · ${opts.orderId}`,
    title: 'Shipment update',
    bodyHtml: `
      <p>Hello ${escapeHtml(opts.name || 'there')},</p>
      <p>Order <strong>${escapeHtml(opts.orderId)}</strong> shipment status: <strong>${escapeHtml(opts.status)}</strong>.</p>
      <ul>
        ${opts.courierName ? `<li>Courier: ${escapeHtml(opts.courierName)}</li>` : ''}
        ${opts.awb ? `<li>AWB: <code>${escapeHtml(opts.awb)}</code></li>` : ''}
      </ul>
    `,
    ctaLabel: opts.awb ? 'Track package' : 'View order',
    ctaUrl: opts.trackUrl
      ? opts.trackUrl
      : opts.awb
        ? `${customerBase()}/track/${encodeURIComponent(opts.awb)}`
        : `${customerBase()}/orders/${encodeURIComponent(opts.orderId)}`,
    tags: ['customer', 'shipment'],
  });
}

export async function emailCustomerOrderStatus(opts: {
  to: string;
  name?: string;
  orderId: string;
  status: string;
  comment?: string;
}) {
  return send({
    to: opts.to,
    name: opts.name,
    subject: `Order ${opts.status} · ${opts.orderId}`,
    title: `Order ${opts.status}`,
    bodyHtml: `
      <p>Hello ${escapeHtml(opts.name || 'there')},</p>
      <p>Your order <strong>${escapeHtml(opts.orderId)}</strong> is now <strong>${escapeHtml(opts.status)}</strong>.</p>
      ${opts.comment ? `<p>${escapeHtml(opts.comment)}</p>` : ''}
    `,
    ctaLabel: 'View order',
    ctaUrl: `${customerBase()}/orders/${encodeURIComponent(opts.orderId)}`,
    tags: ['customer', 'order-status'],
  });
}

export async function emailCustomerSupportUpdate(opts: {
  to: string;
  name?: string;
  ticketId: string;
  subject: string;
  kind: 'created' | 'reply' | 'resolved';
}) {
  const labels = {
    created: 'Support ticket created',
    reply: 'New reply on your ticket',
    resolved: 'Support ticket resolved',
  };
  return send({
    to: opts.to,
    name: opts.name,
    subject: `${labels[opts.kind]} · ${opts.ticketId}`,
    title: labels[opts.kind],
    bodyHtml: `
      <p>Hello ${escapeHtml(opts.name || 'there')},</p>
      <p>Ticket <strong>${escapeHtml(opts.ticketId)}</strong> — ${escapeHtml(opts.subject)}</p>
    `,
    ctaLabel: 'Open ticket',
    ctaUrl: `${customerBase()}/support/${encodeURIComponent(opts.ticketId)}`,
    tags: ['customer', 'support'],
  });
}

// ——— Career ———

export async function emailCareerInternshipConfirmed(opts: {
  to: string;
  name?: string;
  jobTitle: string;
  amount: number;
  orderId: string;
  url: string;
}) {
  return send({
    to: opts.to,
    name: opts.name,
    subject: `Internship confirmed · ${opts.jobTitle}`,
    title: 'Internship confirmed',
    preview: 'Your payment is received and your internship is confirmed',
    bodyHtml: `
      <p>Hello ${escapeHtml(opts.name || 'there')},</p>
      <p>We have received your payment, and your internship <strong>${escapeHtml(opts.jobTitle)}</strong> with BitnBolt is confirmed.</p>
      <ul>
        <li>Amount paid: <strong>${money(opts.amount)}</strong></li>
        <li>Payment reference: ${escapeHtml(opts.orderId)}</li>
      </ul>
      <p>Our team will contact you with the next steps. Your certificate will be issued after you complete the internship.</p>
      <p>Keep this email: the link below is private to you and is where your certificate will appear.</p>
    `,
    ctaLabel: 'View my internship',
    ctaUrl: opts.url,
    tags: ['career', 'internship-confirmed'],
  });
}

export async function emailCareerCertificateFeeDue(opts: {
  to: string;
  name?: string;
  jobTitle: string;
  amount: number;
  url: string;
}) {
  return send({
    to: opts.to,
    name: opts.name,
    subject: `Internship completed · ${opts.jobTitle}`,
    title: 'Internship completed',
    bodyHtml: `
      <p>Hello ${escapeHtml(opts.name || 'there')},</p>
      <p>Congratulations on completing <strong>${escapeHtml(opts.jobTitle)}</strong> with BitnBolt.</p>
      <p>Your certificate will be issued as soon as the certificate fee of <strong>${money(opts.amount)}</strong> is paid.</p>
      <p>This link is private to you. Please do not share it.</p>
    `,
    ctaLabel: 'Pay and get certificate',
    ctaUrl: opts.url,
    tags: ['career', 'certificate-fee'],
  });
}

export async function emailCareerCertificateReady(opts: {
  to: string;
  name?: string;
  jobTitle: string;
  certificateNumber: string;
  url: string;
}) {
  return send({
    to: opts.to,
    name: opts.name,
    subject: `Your BitnBolt certificate · ${opts.certificateNumber}`,
    title: 'Certificate ready',
    bodyHtml: `
      <p>Hello ${escapeHtml(opts.name || 'there')},</p>
      <p>Your certificate for <strong>${escapeHtml(opts.jobTitle)}</strong> is ready.</p>
      <p>Certificate number: <strong>${escapeHtml(opts.certificateNumber)}</strong></p>
    `,
    ctaLabel: 'View certificate',
    ctaUrl: opts.url,
    tags: ['career', 'certificate-ready'],
  });
}

export async function emailCareerStipendPaid(opts: {
  to: string;
  name?: string;
  jobTitle: string;
  amount: number;
  reference: string;
}) {
  return send({
    to: opts.to,
    name: opts.name,
    subject: `Stipend paid · ${money(opts.amount)}`,
    title: 'Stipend paid',
    bodyHtml: `
      <p>Hello ${escapeHtml(opts.name || 'there')},</p>
      <p>We have sent your stipend of <strong>${money(opts.amount)}</strong> for <strong>${escapeHtml(opts.jobTitle)}</strong>.</p>
      <p>Reference: ${escapeHtml(opts.reference)}</p>
    `,
    tags: ['career', 'stipend'],
  });
}

// ——— Vendor ———

export async function emailVendorApproved(opts: {
  to: string;
  name?: string;
  shopName?: string;
  approved: boolean;
  reason?: string;
}) {
  return send({
    to: opts.to,
    name: opts.name,
    subject: opts.approved ? 'Your BitnBolt seller account is approved' : 'Seller application update',
    title: opts.approved ? 'Seller approved' : 'Seller not approved',
    bodyHtml: `
      <p>Hello ${escapeHtml(opts.name || opts.shopName || 'seller')},</p>
      <p>${
        opts.approved
          ? 'Your seller account has been approved. You can start listing products and fulfilling orders.'
          : `Your seller application was not approved.${opts.reason ? ` Reason: ${escapeHtml(opts.reason)}` : ''}`
      }</p>
    `,
    ctaLabel: opts.approved ? 'Open seller portal' : undefined,
    ctaUrl: opts.approved ? `${vendorBase()}/` : undefined,
    tags: ['vendor', opts.approved ? 'approved' : 'rejected'],
  });
}

export async function emailVendorSuspended(opts: {
  to: string;
  name?: string;
  shopName?: string;
  suspended: boolean;
  reason?: string;
}) {
  return send({
    to: opts.to,
    name: opts.name,
    subject: opts.suspended ? 'Seller account suspended' : 'Seller account reactivated',
    title: opts.suspended ? 'Account suspended' : 'Account activated',
    bodyHtml: `
      <p>Hello ${escapeHtml(opts.name || opts.shopName || 'seller')},</p>
      <p>${
        opts.suspended
          ? `Your seller account has been suspended.${opts.reason ? ` Reason: ${escapeHtml(opts.reason)}` : ''}`
          : 'Your seller account has been reactivated. You can sell again on BitnBolt.'
      }</p>
    `,
    ctaLabel: 'Open seller portal',
    ctaUrl: `${vendorBase()}/`,
    tags: ['vendor', opts.suspended ? 'suspended' : 'activated'],
  });
}

export async function emailVendorNewOrder(opts: {
  to: string;
  name?: string;
  orderId: string;
  itemCount: number;
  amount?: number;
}) {
  return send({
    to: opts.to,
    name: opts.name,
    subject: `New order · ${opts.orderId}`,
    title: 'New order to fulfill',
    bodyHtml: `
      <p>Hello ${escapeHtml(opts.name || 'seller')},</p>
      <p>You have a new order <strong>${escapeHtml(opts.orderId)}</strong> with ${opts.itemCount} item(s)${
        opts.amount != null ? ` · ${money(opts.amount)}` : ''
      }.</p>
      <p>Please confirm and ship from the seller portal.</p>
    `,
    ctaLabel: 'Open order',
    ctaUrl: `${vendorBase()}/orders/${encodeURIComponent(opts.orderId)}`,
    tags: ['vendor', 'new-order'],
  });
}

export async function emailVendorPayout(opts: {
  to: string;
  name?: string;
  amount: number;
  reference?: string;
  note?: string;
}) {
  return send({
    to: opts.to,
    name: opts.name,
    subject: `Payout recorded · ${money(opts.amount)}`,
    title: 'Payout update',
    bodyHtml: `
      <p>Hello ${escapeHtml(opts.name || 'seller')},</p>
      <p>A payout of <strong>${money(opts.amount)}</strong> has been recorded for your account.</p>
      ${opts.reference ? `<p>Reference: ${escapeHtml(opts.reference)}</p>` : ''}
      ${opts.note ? `<p>${escapeHtml(opts.note)}</p>` : ''}
    `,
    ctaLabel: 'View payments',
    ctaUrl: `${vendorBase()}/payments`,
    tags: ['vendor', 'payout'],
  });
}

export async function emailVendorSupportUpdate(opts: {
  to: string;
  name?: string;
  ticketId: string;
  subject: string;
  kind: 'created' | 'reply' | 'resolved';
}) {
  const labels = {
    created: 'New support ticket',
    reply: 'Customer replied on a ticket',
    resolved: 'Support ticket resolved',
  };
  return send({
    to: opts.to,
    name: opts.name,
    subject: `${labels[opts.kind]} · ${opts.ticketId}`,
    title: labels[opts.kind],
    bodyHtml: `
      <p>Hello ${escapeHtml(opts.name || 'seller')},</p>
      <p>Ticket <strong>${escapeHtml(opts.ticketId)}</strong> — ${escapeHtml(opts.subject)}</p>
    `,
    ctaLabel: 'Open ticket',
    ctaUrl: `${vendorBase()}/support/${encodeURIComponent(opts.ticketId)}`,
    tags: ['vendor', 'support'],
  });
}

// ——— Admin ———

export async function emailAdminInvite(opts: {
  to: string;
  name?: string;
  temporaryPassword: string;
  role?: string;
}) {
  return send({
    to: opts.to,
    name: opts.name,
    subject: 'Your BitnBolt admin account',
    title: 'Admin invitation',
    bodyHtml: `
      <p>Hello ${escapeHtml(opts.name || 'admin')},</p>
      <p>An admin account has been created for you${opts.role ? ` (role: ${escapeHtml(opts.role)})` : ''}.</p>
      <p>Temporary password:</p>
      <div style="background:#f3f4f6;padding:12px 16px;border-radius:8px;font-family:monospace;font-size:16px;letter-spacing:1px;">
        ${escapeHtml(opts.temporaryPassword)}
      </div>
      <p style="margin-top:16px;">Please sign in and change this password immediately.</p>
    `,
    ctaLabel: 'Sign in to admin',
    ctaUrl: `${adminBase()}/auth/signin`,
    tags: ['admin', 'invite'],
  });
}

export async function emailAdminSupportAlert(opts: {
  to: string;
  name?: string;
  ticketId: string;
  subject: string;
  kind: 'created' | 'reply';
}) {
  return send({
    to: opts.to,
    name: opts.name,
    subject: `Support ${opts.kind} · ${opts.ticketId}`,
    title: opts.kind === 'created' ? 'New support ticket' : 'Support ticket reply',
    bodyHtml: `
      <p>Hello ${escapeHtml(opts.name || 'admin')},</p>
      <p>Ticket <strong>${escapeHtml(opts.ticketId)}</strong> — ${escapeHtml(opts.subject)}</p>
    `,
    ctaLabel: 'Open in admin',
    ctaUrl: `${adminBase()}/support/${encodeURIComponent(opts.ticketId)}`,
    tags: ['admin', 'support'],
  });
}

export async function emailAdminOpsAlert(opts: {
  to: string;
  name?: string;
  title: string;
  body: string;
  ctaUrl?: string;
}) {
  return send({
    to: opts.to,
    name: opts.name,
    subject: opts.title,
    title: opts.title,
    bodyHtml: `<p>Hello ${escapeHtml(opts.name || 'admin')},</p><p>${escapeHtml(opts.body)}</p>`,
    ctaLabel: opts.ctaUrl ? 'Open admin' : undefined,
    ctaUrl: opts.ctaUrl,
    tags: ['admin', 'ops'],
  });
}

export async function emailSimulatorPurchase(opts: {
  to: string;
  name?: string;
  modules: string[];
  amount: number;
  orderId: string;
}) {
  return send({
    to: opts.to,
    name: opts.name,
    subject: 'Simulator modules unlocked',
    title: 'Payment received',
    preview: 'Your IoT Kit Simulator modules are ready',
    bodyHtml: `
      <p>Hello ${escapeHtml(opts.name || 'there')},</p>
      <p>We received <strong>${money(opts.amount)}</strong> for the BitnBolt IoT Kit Simulator.</p>
      <p>Unlocked: <strong>${escapeHtml(opts.modules.join(', '))}</strong></p>
      <p>Payment reference: ${escapeHtml(opts.orderId)}</p>
      <p>Open the simulator and sign in with this BitnBolt account to use them.</p>
    `,
    ctaLabel: 'Download the simulator',
    ctaUrl: `${customerBase()}/simulator`,
    tags: ['simulator', 'purchase'],
  });
}

/** Resolve customer email from order userId populate or shipping. */
export function pickCustomerEmail(order: {
  shippingAddress?: { fullName?: string };
  userId?: { email?: string; name?: string } | string;
}): { email?: string; name?: string } {
  if (order.userId && typeof order.userId === 'object' && order.userId.email) {
    return { email: order.userId.email, name: order.userId.name || order.shippingAddress?.fullName };
  }
  return { name: order.shippingAddress?.fullName };
}
