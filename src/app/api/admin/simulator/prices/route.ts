import { NextRequest, NextResponse } from 'next/server';
import SimulatorSettings from '@/models/SimulatorSettings';
import { requireSimulatorAdmin } from '@/lib/simulator-admin';
import { catalogPayload, getSimulatorPrices } from '@/lib/simulator-access';
import { SIMULATOR_MODULE_IDS, isSimulatorModule } from '@/lib/simulator-catalog';
import { auditAsync } from '@/lib/admin-audit';

export async function GET(request: NextRequest) {
  const auth = await requireSimulatorAdmin(request, 'view');
  if (auth.error) return auth.error;
  return NextResponse.json({ success: true, data: await catalogPayload() });
}

export async function PUT(request: NextRequest) {
  const auth = await requireSimulatorAdmin(request, 'prices');
  if (auth.error || !auth.admin) return auth.error!;
  const body = await request.json().catch(() => ({}));
  const incoming = body.prices && typeof body.prices === 'object' ? body.prices : {};
  const current = (await getSimulatorPrices()).prices;
  const prices: Record<string, number> = { ...current };
  for (const id of SIMULATOR_MODULE_IDS) {
    if (incoming[id] == null) continue;
    const value = Math.round(Number(incoming[id]));
    if (!isSimulatorModule(id) || !Number.isFinite(value) || value < 1) {
      return NextResponse.json({ success: false, message: `Price for ${id} must be at least ₹1` }, { status: 400 });
    }
    prices[id] = value;
  }
  await SimulatorSettings.findOneAndUpdate(
    { key: 'default' },
    { $set: { prices, updatedAt: new Date() } },
    { upsert: true }
  );
  auditAsync({
    admin: auth.admin,
    action: 'simulator.prices',
    resourceType: 'simulator_settings',
    summary: 'Updated simulator module prices',
    meta: { prices },
    request,
  });
  return NextResponse.json({ success: true, data: await catalogPayload() });
}
