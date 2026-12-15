import { connectDB } from '@/lib/db';
import PlatformSettings, {
  type CashfreeModeSetting,
  type IPlatformSettings,
} from '@/models/PlatformSettings';

export type PlatformSettingsDTO = {
  maintenanceMode: boolean;
  maintenanceMessage: string;
  cashfreeMode: CashfreeModeSetting;
  onlinePaymentEnabled: boolean;
  codEnabled: boolean;
  guestCheckoutEnabled: boolean;
  vendorSignupEnabled: boolean;
  envCashfreeMode: 'sandbox' | 'production';
  effectiveCashfreeMode: 'sandbox' | 'production';
  updatedAt?: string;
  updatedByName?: string;
};

const DEFAULTS: Omit<
  PlatformSettingsDTO,
  'envCashfreeMode' | 'effectiveCashfreeMode' | 'updatedAt' | 'updatedByName'
> = {
  maintenanceMode: false,
  maintenanceMessage: 'BitnBolt is temporarily down for maintenance. Please check back soon.',
  cashfreeMode: 'env',
  onlinePaymentEnabled: true,
  codEnabled: true,
  guestCheckoutEnabled: true,
  vendorSignupEnabled: true,
};

type CacheEntry = { at: number; value: PlatformSettingsDTO };
let cache: CacheEntry | null = null;
const CACHE_MS = 15_000;

export function getEnvCashfreeMode(): 'sandbox' | 'production' {
  return process.env.CASHFREE_ENV === 'production' ? 'production' : 'sandbox';
}

/**
 * Env kill-switch for Cash on Delivery.
 * - COD_ENABLED=false|0|off|no → COD forced off (checkout UI + API)
 * - unset or true → use platform DB setting
 */
export function resolveCodEnabled(dbValue: boolean): boolean {
  const raw = process.env.COD_ENABLED;
  if (raw === undefined || raw.trim() === '') return dbValue;
  return !['0', 'false', 'off', 'no'].includes(raw.trim().toLowerCase());
}

export function resolveEffectiveCashfreeMode(
  setting: CashfreeModeSetting | undefined | null
): 'sandbox' | 'production' {
  if (setting === 'sandbox' || setting === 'production') return setting;
  return getEnvCashfreeMode();
}

function toDTO(doc: IPlatformSettings | null): PlatformSettingsDTO {
  const envCashfreeMode = getEnvCashfreeMode();
  const cashfreeMode = (doc?.cashfreeMode || DEFAULTS.cashfreeMode) as CashfreeModeSetting;
  return {
    maintenanceMode: doc?.maintenanceMode ?? DEFAULTS.maintenanceMode,
    maintenanceMessage: doc?.maintenanceMessage || DEFAULTS.maintenanceMessage,
    cashfreeMode,
    onlinePaymentEnabled: doc?.onlinePaymentEnabled ?? DEFAULTS.onlinePaymentEnabled,
    codEnabled: resolveCodEnabled(doc?.codEnabled ?? DEFAULTS.codEnabled),
    guestCheckoutEnabled: doc?.guestCheckoutEnabled ?? DEFAULTS.guestCheckoutEnabled,
    vendorSignupEnabled: doc?.vendorSignupEnabled ?? DEFAULTS.vendorSignupEnabled,
    envCashfreeMode,
    effectiveCashfreeMode: resolveEffectiveCashfreeMode(cashfreeMode),
    updatedAt: doc?.updatedAt ? new Date(doc.updatedAt).toISOString() : undefined,
    updatedByName: doc?.updatedByName,
  };
}

export function invalidatePlatformSettingsCache() {
  cache = null;
}

export async function getPlatformSettings(options?: { bypassCache?: boolean }): Promise<PlatformSettingsDTO> {
  if (!options?.bypassCache && cache && Date.now() - cache.at < CACHE_MS) {
    return cache.value;
  }

  try {
    await connectDB();
    let doc = await PlatformSettings.findOne({ key: 'default' });
    if (!doc) {
      doc = await PlatformSettings.create({ key: 'default', ...DEFAULTS });
    }
    const value = toDTO(doc);
    cache = { at: Date.now(), value };
    return value;
  } catch (error) {
    console.error('getPlatformSettings error:', error);
    const envCashfreeMode = getEnvCashfreeMode();
    return {
      ...DEFAULTS,
      codEnabled: resolveCodEnabled(DEFAULTS.codEnabled),
      envCashfreeMode,
      effectiveCashfreeMode: envCashfreeMode,
    };
  }
}

export async function updatePlatformSettings(
  patch: Partial<{
    maintenanceMode: boolean;
    maintenanceMessage: string;
    cashfreeMode: CashfreeModeSetting;
    onlinePaymentEnabled: boolean;
    codEnabled: boolean;
    guestCheckoutEnabled: boolean;
    vendorSignupEnabled: boolean;
  }>,
  meta?: { adminId?: string; adminName?: string }
): Promise<PlatformSettingsDTO> {
  await connectDB();

  const update: Record<string, unknown> = {};
  if (typeof patch.maintenanceMode === 'boolean') update.maintenanceMode = patch.maintenanceMode;
  if (typeof patch.maintenanceMessage === 'string') {
    update.maintenanceMessage = patch.maintenanceMessage.trim().slice(0, 500);
  }
  if (patch.cashfreeMode === 'env' || patch.cashfreeMode === 'sandbox' || patch.cashfreeMode === 'production') {
    update.cashfreeMode = patch.cashfreeMode;
  }
  if (typeof patch.onlinePaymentEnabled === 'boolean') {
    update.onlinePaymentEnabled = patch.onlinePaymentEnabled;
  }
  if (typeof patch.codEnabled === 'boolean') update.codEnabled = patch.codEnabled;
  if (typeof patch.guestCheckoutEnabled === 'boolean') {
    update.guestCheckoutEnabled = patch.guestCheckoutEnabled;
  }
  if (typeof patch.vendorSignupEnabled === 'boolean') {
    update.vendorSignupEnabled = patch.vendorSignupEnabled;
  }
  if (meta?.adminId) update.updatedBy = meta.adminId;
  if (meta?.adminName) update.updatedByName = meta.adminName;

  const doc = await PlatformSettings.findOneAndUpdate(
    { key: 'default' },
    { $set: update, $setOnInsert: { key: 'default' } },
    { upsert: true, new: true }
  );

  invalidatePlatformSettingsCache();
  const value = toDTO(doc);
  cache = { at: Date.now(), value };
  return value;
}

export function toPublicSettings(settings: PlatformSettingsDTO) {
  return {
    maintenanceMode: settings.maintenanceMode,
    maintenanceMessage: settings.maintenanceMessage,
    onlinePaymentEnabled: settings.onlinePaymentEnabled,
    codEnabled: settings.codEnabled,
    guestCheckoutEnabled: settings.guestCheckoutEnabled,
    vendorSignupEnabled: settings.vendorSignupEnabled,
    cashfreeMode: settings.effectiveCashfreeMode,
  };
}
