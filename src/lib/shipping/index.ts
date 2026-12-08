import {
  addShiprocketPickupLocation,
  cancelShiprocketOrders,
  createShiprocketShipment,
  generateShiprocketAWB,
  getShiprocketDeliveryCost,
  getShiprocketDocuments,
  trackShiprocketShipment,
  updateShiprocketPickupLocation,
} from '@/lib/shiprocket';
import { gramsToKg } from '@/lib/shipping-weight';
import {
  cancelDelhiveryShipment,
  createDelhiveryShipment,
  ensureDelhiveryWarehouse,
  getDelhiveryPackingSlip,
  isDelhiveryConfigured,
  quoteDelhivery,
  trackDelhiveryShipment,
} from './delhivery';
import type { ShippingProvider, ShippingQuote, ShipmentStatus, VendorWarehouse } from './types';
import { mapShiprocketStatus } from './types';
import { pickupLocationCodeFor } from './warehouses';

export * from './types';
export * from './warehouses';
export { isDelhiveryConfigured } from './delhivery';

export function isShiprocketConfigured(): boolean {
  return Boolean(process.env.SHIPROCKET_EMAIL && process.env.SHIPROCKET_PASSWORD);
}

export async function quoteShipping(params: {
  pickupPostcode: string;
  deliveryPostcode: string;
  weightKg: number;
  cod: boolean;
  declaredValue: number;
  providers?: ShippingProvider[];
}): Promise<ShippingQuote[]> {
  const providers = params.providers || (['shiprocket', 'delhivery'] as ShippingProvider[]);
  const quotes: ShippingQuote[] = [];

  if (providers.includes('shiprocket') && isShiprocketConfigured()) {
    try {
      const res = await getShiprocketDeliveryCost({
        pickupPostcode: params.pickupPostcode,
        deliveryPostcode: params.deliveryPostcode,
        weight: params.weightKg,
        cod: params.cod ? 1 : 0,
        declaredValue: params.declaredValue,
      });

      const available = res?.data?.available_courier_companies || [];
      for (const c of available) {
        if (c.blocked) continue;
        if (params.cod && !c.cod) continue;
        quotes.push({
          provider: 'shiprocket',
          courierId: String(c.courier_company_id),
          courierName: c.courier_name,
          rate: Number(c.rate) || 0,
          estimatedDays: c.estimated_delivery_days,
          codAvailable: Boolean(c.cod),
          etd: c.etd,
          freightCharge: Number(c.freight_charge) || Number(c.rate) || 0,
          codCharges: Number(c.cod_charges) || 0,
          isRecommended: false,
          meta: {
            rating: c.rating,
            deliveryPerformance: c.delivery_performance,
            realtimeTracking: c.realtime_tracking,
            podAvailable: c.pod_available,
          },
        });
      }

      const recommendedId = res?.data?.recommended_courier_company_id;
      if (recommendedId) {
        const match = quotes.find(
          (q) => q.provider === 'shiprocket' && q.courierId === String(recommendedId)
        );
        if (match) match.isRecommended = true;
      }
    } catch (error) {
      console.error('Shiprocket quote failed:', error);
    }
  }

  if (providers.includes('delhivery') && isDelhiveryConfigured()) {
    const dlQuotes = await quoteDelhivery(params);
    quotes.push(...dlQuotes);
  }

  return quotes.sort((a, b) => a.rate - b.rate);
}

/** Pick cheapest eligible quote; prefer recommended Shiprocket if within 10% of cheapest. */
export function pickBestQuote(quotes: ShippingQuote[]): ShippingQuote | null {
  if (!quotes.length) return null;
  const cheapest = quotes[0];
  const recommended = quotes.find((q) => q.isRecommended);
  if (recommended && recommended.rate <= cheapest.rate * 1.1) {
    return recommended;
  }
  return cheapest;
}

export async function ensureWarehouseOnProviders(
  vendor: { _id: { toString(): string }; seller_name: string; email: string; phone: string },
  warehouse: VendorWarehouse,
  options?: { providers?: ShippingProvider[] }
): Promise<VendorWarehouse> {
  const providers = options?.providers || (['shiprocket', 'delhivery'] as ShippingProvider[]);
  const next: VendorWarehouse = {
    ...warehouse,
    providers: { ...(warehouse.providers || {}) },
  };

  const address = `${warehouse.buildingNumber}, ${warehouse.streetName}`.trim();
  const warehouseId = warehouse._id?.toString() || 'new';
  const pickupCode =
    warehouse.providers?.shiprocket?.pickupLocationCode ||
    pickupLocationCodeFor(vendor._id.toString(), warehouseId);

  if (providers.includes('shiprocket') && isShiprocketConfigured()) {
    const payload = {
      pickup_location: pickupCode,
      name: vendor.seller_name,
      email: vendor.email,
      phone: vendor.phone,
      address,
      address_2: warehouse.landmark || '',
      city: warehouse.city,
      state: warehouse.state,
      country: warehouse.country || 'India',
      pin_code: warehouse.postalCode,
    };

    const existing = warehouse.providers?.shiprocket?.pickupId;
    const result = existing
      ? await updateShiprocketPickupLocation(payload)
      : await addShiprocketPickupLocation(payload);

    next.providers!.shiprocket = {
      pickupLocationCode: result.address?.pickup_code || pickupCode,
      pickupId: result.pickup_id ? String(result.pickup_id) : existing,
    };
  }

  if (providers.includes('delhivery') && isDelhiveryConfigured()) {
    try {
      const { warehouseName } = await ensureDelhiveryWarehouse(warehouse, {
        name: vendor.seller_name,
        phone: vendor.phone,
        email: vendor.email,
      });
      next.providers!.delhivery = {
        warehouseName,
        warehouseId: warehouse.providers?.delhivery?.warehouseId,
      };
    } catch (error) {
      console.error('Delhivery warehouse sync failed:', error);
      // Shiprocket success should not be blocked by Delhivery when creating warehouses
    }
  }

  return next;
}

export async function trackByProvider(
  provider: ShippingProvider,
  awb: string
): Promise<{
  status: ShipmentStatus;
  activities: Array<{ status: string; activity?: string; location?: string; time?: string }>;
  raw: Record<string, unknown>;
}> {
  if (provider === 'delhivery') {
    const result = await trackDelhiveryShipment(awb);
    return {
      status: result.mappedStatus,
      activities: result.activities,
      raw: result.raw,
    };
  }

  const result = await trackShiprocketShipment(awb);
  const track = result.tracking_data;
  const current = track.shipment_track?.[0]?.current_status || '';
  const activities = (track.shipment_track_activities || []).map((a) => ({
    status: a.status || a['sr-status-label'] || '',
    activity: a.activity,
    location: a.location,
    time: a.date,
  }));

  return {
    status: mapShiprocketStatus(current || activities[0]?.status),
    activities,
    raw: result as unknown as Record<string, unknown>,
  };
}

export async function cancelByProvider(
  provider: ShippingProvider,
  refs: { providerOrderId?: string; awb?: string }
): Promise<void> {
  if (provider === 'delhivery') {
    if (!refs.awb) throw new Error('Delhivery cancel requires AWB');
    await cancelDelhiveryShipment(refs.awb);
    return;
  }

  if (!refs.providerOrderId) throw new Error('Shiprocket cancel requires order id');
  await cancelShiprocketOrders([refs.providerOrderId]);
}

export {
  createShiprocketShipment,
  generateShiprocketAWB,
  getShiprocketDocuments,
  createDelhiveryShipment,
  getDelhiveryPackingSlip,
  gramsToKg,
};
