import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Admin from '@/models/Admin';
import { extractAdminToken, verifyAdminToken } from '@/lib/admin-jwt';
import { canManageSettings } from '@/lib/admin-rbac';
import { getPlatformSettings, updatePlatformSettings } from '@/lib/platform-settings';
import { auditAsync } from '@/lib/admin-audit';

async function requireSettingsAdmin(request: NextRequest) {
  const token = extractAdminToken(request);
  if (!token) {
    return { error: NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 }) };
  }
  const payload = verifyAdminToken(token);
  if (!payload) {
    return { error: NextResponse.json({ success: false, message: 'Invalid token' }, { status: 401 }) };
  }
  if (!canManageSettings(payload)) {
    return {
      error: NextResponse.json(
        { success: false, message: 'Forbidden: manage_settings permission required' },
        { status: 403 }
      ),
    };
  }
  await connectDB();
  const admin = await Admin.findById(payload.adminId);
  if (!admin || !admin.isActive) {
    return { error: NextResponse.json({ success: false, message: 'Admin not found' }, { status: 404 }) };
  }
  return { admin };
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireSettingsAdmin(request);
    if ('error' in auth && auth.error) return auth.error;

    const settings = await getPlatformSettings({ bypassCache: true });
    return NextResponse.json({
      success: true,
      settings,
      envHints: {
        cashfreeConfigured: Boolean(
          process.env.CASHFREE_CLIENT_ID && process.env.CASHFREE_CLIENT_SECRET
        ),
        cashfreeEnvVar: process.env.CASHFREE_ENV || '(unset → sandbox)',
        appUrl: process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || null,
        webhookPath: '/api/payment/webhook/cashfree',
        shiprocketConfigured: Boolean(
          process.env.SHIPROCKET_EMAIL && process.env.SHIPROCKET_PASSWORD
        ),
        delhiveryConfigured: Boolean(process.env.DELHIVERY_API_TOKEN),
        shiprocketWebhookPath: '/api/shipping/webhooks/carrier-tracking',
        delhiveryWebhookPath: '/api/shipping/webhooks/delhivery',
        shippingPollPath: '/api/cron/shipping-poll',
        codEnabledEnv: process.env.COD_ENABLED ?? '(unset → use admin setting)',
      },
    });
  } catch (error) {
    console.error('Admin settings GET error:', error);
    return NextResponse.json({ success: false, message: 'Failed to load settings' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const auth = await requireSettingsAdmin(request);
    if ('error' in auth && auth.error) return auth.error;
    const { admin } = auth as {
      admin: { _id: { toString(): string }; admin_name?: string; email?: string };
    };

    const body = await request.json();
    if (
      body.onlinePaymentEnabled === false &&
      body.codEnabled === false
    ) {
      return NextResponse.json(
        { success: false, message: 'At least one payment method must stay enabled' },
        { status: 400 }
      );
    }

    const settings = await updatePlatformSettings(
      {
        maintenanceMode: body.maintenanceMode,
        maintenanceMessage: body.maintenanceMessage,
        cashfreeMode: body.cashfreeMode,
        onlinePaymentEnabled: body.onlinePaymentEnabled,
        codEnabled: body.codEnabled,
        guestCheckoutEnabled: body.guestCheckoutEnabled,
        vendorSignupEnabled: body.vendorSignupEnabled,
      },
      {
        adminId: String(admin._id),
        adminName: admin.admin_name || admin.email || 'admin',
      }
    );

    auditAsync({
      admin,
      action: 'settings.update',
      resourceType: 'settings',
      resourceId: 'default',
      summary: `Updated platform settings (maintenance=${settings.maintenanceMode}, cashfree=${settings.cashfreeMode})`,
      meta: {
        maintenanceMode: settings.maintenanceMode,
        cashfreeMode: settings.cashfreeMode,
        onlinePaymentEnabled: settings.onlinePaymentEnabled,
        codEnabled: settings.codEnabled,
        guestCheckoutEnabled: settings.guestCheckoutEnabled,
        vendorSignupEnabled: settings.vendorSignupEnabled,
      },
      request,
    });

    return NextResponse.json({
      success: true,
      message: 'Settings saved',
      settings,
    });
  } catch (error) {
    console.error('Admin settings PUT error:', error);
    return NextResponse.json({ success: false, message: 'Failed to save settings' }, { status: 500 });
  }
}
