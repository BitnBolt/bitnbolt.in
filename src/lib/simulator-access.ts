import crypto from 'crypto';
import { connectDB } from '@/lib/db';
import User from '@/models/User';
import SimulatorCustomer, { ISimulatorCustomer } from '@/models/SimulatorCustomer';
import SimulatorSettings from '@/models/SimulatorSettings';
import {
  PLACEHOLDER_PRICES,
  SIMULATOR_MODULES,
  expandModules,
  type SimulatorModuleId,
} from '@/lib/simulator-catalog';

export const SIMULATOR_ORDER_PREFIX = 'SIM_MOD_';
export const OFFLINE_GRACE_MS = 72 * 60 * 60 * 1000;
export const DEVICE_CONFLICT_MESSAGE =
  'This BitnBolt account is already active on another PC. Contact BitnBolt to reset the device.';

export function hashSecret(value: string) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function newSecret(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}

function signingKey() {
  const seed = crypto
    .createHash('sha256')
    .update(process.env.SIMULATOR_SIGNING_KEY || process.env.NEXTAUTH_SECRET || 'bitnbolt-simulator-dev')
    .digest();
  return crypto.createPrivateKey({
    key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]),
    format: 'der',
    type: 'pkcs8',
  });
}

export function simulatorPublicKeyPem() {
  return crypto.createPublicKey(signingKey()).export({ type: 'spki', format: 'pem' }).toString();
}

export function signEntitlement(payload: Record<string, unknown>) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto.sign(null, Buffer.from(body), signingKey()).toString('base64url');
  return { body, signature };
}

export async function getSimulatorPrices() {
  await connectDB();
  const doc = await SimulatorSettings.findOne({ key: 'default' }).lean<{ prices?: Record<string, number> }>();
  const saved = (doc?.prices || {}) as Record<string, number>;
  const prices = { ...PLACEHOLDER_PRICES };
  for (const mod of SIMULATOR_MODULES) {
    const value = Number(saved[mod.id]);
    if (Number.isFinite(value) && value >= 1) prices[mod.id] = Math.round(value);
  }
  const configured = SIMULATOR_MODULES.every((mod) => Number(saved[mod.id]) >= 1);
  return { prices, placeholder: !configured };
}

export async function catalogPayload() {
  const { prices, placeholder } = await getSimulatorPrices();
  return {
    placeholder,
    modules: SIMULATOR_MODULES.map((mod) => ({
      ...mod,
      price: prices[mod.id],
      currency: 'INR',
    })),
  };
}

export async function getOrCreateCustomer(userId: string) {
  await connectDB();
  let customer = await SimulatorCustomer.findOne({ userId });
  if (!customer) customer = await SimulatorCustomer.create({ userId, modules: [] });
  return customer;
}

export function customerStatus(customer: ISimulatorCustomer) {
  if (customer.blocked) return 'blocked';
  if (expandModules(customer.modules).length) return 'active';
  if (customer.firstActivatedAt) return 'expired';
  return 'inactive';
}

export async function entitlementFor(customer: ISimulatorCustomer, user: { name?: string; email?: string }) {
  const modules = customer.blocked ? [] : expandModules(customer.modules);
  const checkedAt = new Date();
  customer.lastCheckAt = checkedAt;
  customer.lastOpenedAt = checkedAt;
  if (modules.length && !customer.firstActivatedAt) customer.firstActivatedAt = checkedAt;
  await customer.save();

  const payload = {
    userId: String(customer.userId),
    modules,
    blocked: customer.blocked,
    deviceId: customer.deviceId || '',
    checkedAt: checkedAt.toISOString(),
    offlineUntil: new Date(checkedAt.getTime() + OFFLINE_GRACE_MS).toISOString(),
  };

  return {
    name: user.name || '',
    email: user.email || '',
    userId: String(customer.userId),
    modules,
    owned: customer.modules,
    blocked: customer.blocked,
    status: customerStatus(customer),
    deviceId: customer.deviceId || '',
    deviceName: customer.deviceName || '',
    offlineUntil: payload.offlineUntil,
    graceHours: OFFLINE_GRACE_MS / 3600000,
    publicKey: simulatorPublicKeyPem(),
    signed: signEntitlement(payload),
  };
}

export async function grantModules(userId: string, modules: SimulatorModuleId[]) {
  const customer = await getOrCreateCustomer(userId);
  const next = new Set(customer.modules);
  for (const id of modules) next.add(id);
  if (next.has('full')) {
    customer.modules = ['full'];
  } else {
    customer.modules = [...next];
  }
  if (!customer.firstActivatedAt && customer.modules.length) customer.firstActivatedAt = new Date();
  await customer.save();
  return customer;
}

export function bearerToken(request: Request) {
  const header = request.headers.get('authorization') || '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
}

export async function customerFromRequest(request: Request) {
  const token = bearerToken(request);
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  await connectDB();
  const customer = await SimulatorCustomer.findOne({ tokenHash: hashSecret(token) });
  if (!customer) return null;
  const user = await User.findById(customer.userId).select('name email phoneNumber');
  if (!user) return null;
  return { customer, user, token };
}

export function requestDeviceId(request: Request) {
  return (request.headers.get('x-simulator-device') || '').trim();
}

export function deviceAllowed(customer: ISimulatorCustomer, deviceId: string) {
  if (!deviceId || deviceId.length < 8 || deviceId.length > 128) return false;
  if (!customer.deviceId) return true;
  return customer.deviceId === deviceId;
}
