import { NextResponse } from 'next/server';
import { getPlatformSettings, toPublicSettings } from '@/lib/platform-settings';

export async function GET() {
  try {
    const settings = await getPlatformSettings();
    return NextResponse.json({
      success: true,
      settings: toPublicSettings(settings),
    });
  } catch (error) {
    console.error('Public settings error:', error);
    return NextResponse.json({
      success: true,
      settings: {
        maintenanceMode: false,
        maintenanceMessage: '',
        onlinePaymentEnabled: true,
        codEnabled: true,
        guestCheckoutEnabled: true,
        vendorSignupEnabled: true,
        cashfreeMode: process.env.CASHFREE_ENV === 'production' ? 'production' : 'sandbox',
      },
    });
  }
}
