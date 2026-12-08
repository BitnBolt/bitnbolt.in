import type { ShippingQuote, VendorWarehouse } from './types';
import { mapDelhiveryStatus } from './types';

function getBaseUrl(): string {
  return (
    process.env.DELHIVERY_BASE_URL ||
    (process.env.DELHIVERY_SANDBOX === 'true'
      ? 'https://staging-express.delhivery.com'
      : 'https://track.delhivery.com')
  ).replace(/\/$/, '');
}

function getToken(): string {
  const token = process.env.DELHIVERY_API_TOKEN;
  if (!token) {
    throw new Error('Delhivery API token not configured');
  }
  return token;
}

export function isDelhiveryConfigured(): boolean {
  return Boolean(process.env.DELHIVERY_API_TOKEN);
}

function authHeaders(json = true): HeadersInit {
  const headers: Record<string, string> = {
    Authorization: `Token ${getToken()}`,
  };
  if (json) headers['Content-Type'] = 'application/json';
  return headers;
}

async function delhiveryFetch(path: string, init?: RequestInit): Promise<Response> {
  return fetch(`${getBaseUrl()}${path}`, init);
}

export async function checkDelhiveryPincode(pincode: string, cod = false): Promise<{
  serviceable: boolean;
  codAvailable: boolean;
  city?: string;
  raw?: Record<string, unknown>;
}> {
  const response = await delhiveryFetch(`/c/api/pin-codes/json/?filter_codes=${encodeURIComponent(pincode)}`, {
    method: 'GET',
    headers: authHeaders(false),
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`Delhivery pincode error: ${err}`);
  }

  const data = await response.json();
  const codes = data?.delivery_codes || [];
  if (!Array.isArray(codes) || codes.length === 0) {
    return { serviceable: false, codAvailable: false, raw: data };
  }

  const postal = codes[0]?.postal_code || {};
  const prepaidOk = String(postal.pre_paid || '').toUpperCase() === 'Y';
  const codOk = String(postal.cod || '').toUpperCase() === 'Y';
  const remarks = String(postal.remarks || '').trim();
  const blocked = Boolean(remarks) && remarks.toLowerCase() !== 'ok';

  return {
    serviceable: !blocked && (cod ? codOk : prepaidOk),
    codAvailable: codOk,
    city: postal.city,
    raw: postal,
  };
}

/** Rough surface rate estimate when Delhivery doesn't expose full courier rate cards via this API. */
export async function quoteDelhivery(params: {
  pickupPostcode: string;
  deliveryPostcode: string;
  weightKg: number;
  cod: boolean;
  declaredValue: number;
}): Promise<ShippingQuote[]> {
  if (!isDelhiveryConfigured()) return [];

  try {
    const dest = await checkDelhiveryPincode(params.deliveryPostcode, params.cod);
    if (!dest.serviceable) return [];

    // Optional: also verify pickup pincode supports pickup
    try {
      const pickup = await checkDelhiveryPincode(params.pickupPostcode, false);
      if (!pickup.serviceable && String((pickup.raw as { pickup?: string })?.pickup || '').toUpperCase() === 'N') {
        // still allow if destination is fine — warehouse already registered
      }
    } catch {
      // ignore pickup check failures
    }

    const weight = Math.max(0.5, params.weightKg);
    const base = 45 + weight * 28;
    const codFee = params.cod ? Math.max(30, params.declaredValue * 0.02) : 0;
    const rate = Math.round((base + codFee) * 100) / 100;

    return [
      {
        provider: 'delhivery',
        courierId: 'delhivery-surface',
        courierName: 'Delhivery Surface',
        rate,
        estimatedDays: '3-6',
        codAvailable: dest.codAvailable,
        freightCharge: Math.round(base * 100) / 100,
        codCharges: Math.round(codFee * 100) / 100,
        isRecommended: false,
        meta: { city: dest.city },
      },
    ];
  } catch (error) {
    console.error('Delhivery quote error:', error);
    return [];
  }
}

export async function createDelhiveryWarehouse(params: {
  name: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  country: string;
  pin: string;
  email?: string;
}): Promise<{ success: boolean; warehouseName: string; raw?: Record<string, unknown> }> {
  const client = process.env.DELHIVERY_CLIENT_NAME || 'BitnBolt';
  const body = {
    name: params.name,
    email: params.email || process.env.DELHIVERY_EMAIL || '',
    phone: params.phone,
    address: params.address,
    city: params.city,
    state: params.state,
    country: params.country || 'India',
    pin: params.pin,
    return_address: params.address,
    return_pin: params.pin,
    return_city: params.city,
    return_state: params.state,
    return_country: params.country || 'India',
  };

  const response = await delhiveryFetch('/api/backend/clientwarehouse/create/', {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify({ ...body, name: params.name || `${client}-${params.pin}` }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    // Already exists is often acceptable
    const msg = JSON.stringify(data).toLowerCase();
    if (msg.includes('already') || msg.includes('exist')) {
      return { success: true, warehouseName: params.name, raw: data };
    }
    throw new Error(`Delhivery warehouse create failed: ${JSON.stringify(data)}`);
  }

  return { success: true, warehouseName: params.name, raw: data };
}

export async function updateDelhiveryWarehouse(params: {
  name: string;
  phone: string;
  address: string;
  city: string;
  pin: string;
}): Promise<{ success: boolean; raw?: Record<string, unknown> }> {
  const response = await delhiveryFetch('/api/backend/clientwarehouse/edit/', {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify({
      name: params.name,
      phone: params.phone,
      address: params.address,
      city: params.city,
      pin: params.pin,
    }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    // Fall back to create if edit unsupported
    console.warn('Delhivery warehouse edit failed, trying create:', data);
    await createDelhiveryWarehouse({
      name: params.name,
      phone: params.phone,
      address: params.address,
      city: params.city,
      state: '',
      country: 'India',
      pin: params.pin,
    });
    return { success: true, raw: data };
  }

  return { success: true, raw: data };
}

export async function ensureDelhiveryWarehouse(
  warehouse: VendorWarehouse,
  contact: { name: string; phone: string; email?: string }
): Promise<{ warehouseName: string }> {
  const warehouseName =
    warehouse.providers?.delhivery?.warehouseName ||
    `BNB-${warehouse.postalCode}-${(warehouse._id || warehouse.label).toString().slice(-8)}`.replace(/\s+/g, '');

  const address = `${warehouse.buildingNumber}, ${warehouse.streetName}`.trim();

  if (warehouse.providers?.delhivery?.warehouseName) {
    await updateDelhiveryWarehouse({
      name: warehouseName,
      phone: contact.phone,
      address,
      city: warehouse.city,
      pin: warehouse.postalCode,
    });
  } else {
    await createDelhiveryWarehouse({
      name: warehouseName,
      phone: contact.phone,
      email: contact.email,
      address,
      city: warehouse.city,
      state: warehouse.state,
      country: warehouse.country || 'India',
      pin: warehouse.postalCode,
    });
  }

  return { warehouseName };
}

export async function createDelhiveryShipment(params: {
  orderId: string;
  consigneeName: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  country?: string;
  paymentMode: 'COD' | 'Prepaid';
  amount: number;
  weightGrams: number;
  warehouseName: string;
  productsDesc: string;
  quantity: number;
}): Promise<{
  success: boolean;
  waybill?: string;
  packingSlip?: string;
  raw?: Record<string, unknown>;
}> {
  const shipment = {
    name: params.consigneeName,
    order: params.orderId,
    phone: params.phone,
    add: params.address,
    pin: Number(params.pincode),
    city: params.city,
    state: params.state,
    country: params.country || 'India',
    payment_mode: params.paymentMode,
    cod_amount: params.paymentMode === 'COD' ? params.amount : 0,
    order_amount: params.amount,
    total_amount: params.amount,
    weight: Math.max(100, Math.round(params.weightGrams)),
    shipment_length: 10,
    shipment_width: 10,
    shipment_height: 10,
    shipping_mode: 'Surface',
    products_desc: params.productsDesc,
    quantity: params.quantity,
    seller_name: process.env.DELHIVERY_CLIENT_NAME || 'BitnBolt',
    seller_add: params.warehouseName,
  };

  const form = new URLSearchParams();
  form.set('format', 'json');
  form.set('data', JSON.stringify({ shipments: [shipment], pickup_location: { name: params.warehouseName } }));

  const response = await delhiveryFetch('/api/cmu/create.json', {
    method: 'POST',
    headers: {
      Authorization: `Token ${getToken()}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form.toString(),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`Delhivery create shipment failed: ${JSON.stringify(data)}`);
  }

  const packageData = data?.packages?.[0] || data?.shipment_data?.[0] || data;
  const waybill = packageData?.waybill || packageData?.wbns || data?.waybill;

  return {
    success: Boolean(waybill) || data?.success !== false,
    waybill: waybill ? String(waybill) : undefined,
    packingSlip: packageData?.sorting_code || undefined,
    raw: data,
  };
}

export async function trackDelhiveryShipment(awb: string): Promise<{
  status: string;
  mappedStatus: ReturnType<typeof mapDelhiveryStatus>;
  activities: Array<{ status: string; activity?: string; location?: string; time?: string }>;
  raw: Record<string, unknown>;
}> {
  const response = await delhiveryFetch(`/api/v1/packages/json/?waybill=${encodeURIComponent(awb)}`, {
    method: 'GET',
    headers: authHeaders(false),
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`Delhivery track error: ${err}`);
  }

  const data = await response.json();
  const shipment = data?.ShipmentData?.[0]?.Shipment || data?.shipment || {};
  const status = shipment.Status?.Status || shipment.status || '';
  const scans = shipment.Scans || shipment.scans || [];

  const activities = (Array.isArray(scans) ? scans : []).map((scan: Record<string, unknown>) => {
    const detail = (scan.ScanDetail || scan) as Record<string, unknown>;
    return {
      status: String(detail.ScanType || detail.StatusCode || detail.status || ''),
      activity: String(detail.Instructions || detail.Status || detail.activity || ''),
      location: String(detail.ScannedLocation || detail.location || ''),
      time: String(detail.StatusDateTime || detail.time || ''),
    };
  });

  return {
    status: String(status),
    mappedStatus: mapDelhiveryStatus(String(status)),
    activities,
    raw: data,
  };
}

export async function cancelDelhiveryShipment(awb: string): Promise<Record<string, unknown>> {
  const response = await delhiveryFetch('/api/p/edit', {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify({ waybill: awb, cancellation: true }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`Delhivery cancel failed: ${JSON.stringify(data)}`);
  }
  return data;
}

export async function getDelhiveryPackingSlip(awb: string): Promise<{ pdfUrl?: string; raw?: Record<string, unknown> }> {
  const response = await delhiveryFetch(`/api/p/packing_slip?wbns=${encodeURIComponent(awb)}`, {
    method: 'GET',
    headers: authHeaders(false),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`Delhivery packing slip failed: ${JSON.stringify(data)}`);
  }

  const pdfUrl = data?.packages?.[0]?.pdf_download_link || data?.pdf_download_link;
  return { pdfUrl, raw: data };
}
