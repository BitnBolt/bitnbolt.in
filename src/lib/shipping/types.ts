export type ShippingProvider = 'shiprocket' | 'delhivery';

export type ShipmentStatus =
  | 'pending'
  | 'created'
  | 'pickup_scheduled'
  | 'in_transit'
  | 'out_for_delivery'
  | 'delivered'
  | 'rto'
  | 'cancelled'
  | 'failed';

export interface WarehouseAddress {
  addressType?: 'primary' | 'secondary' | 'warehouse';
  buildingNumber: string;
  streetName: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  landmark?: string;
}

export interface WarehouseProviders {
  shiprocket?: {
    pickupLocationCode?: string;
    pickupId?: string;
  };
  delhivery?: {
    warehouseName?: string;
    warehouseId?: string;
  };
}

export interface VendorWarehouse extends WarehouseAddress {
  _id?: string;
  label: string;
  isDefault: boolean;
  isActive: boolean;
  providers?: WarehouseProviders;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export interface ShippingQuote {
  provider: ShippingProvider;
  courierId: string;
  courierName: string;
  rate: number;
  estimatedDays?: string;
  codAvailable: boolean;
  etd?: string;
  freightCharge?: number;
  codCharges?: number;
  isRecommended?: boolean;
  meta?: Record<string, unknown>;
}

export interface ShipmentEvent {
  status: string;
  activity?: string;
  location?: string;
  time?: string | Date;
  raw?: Record<string, unknown>;
}

export interface UnifiedShipment {
  vendorId: string;
  warehouseId?: string;
  provider: ShippingProvider;
  providerOrderId?: string;
  providerShipmentId?: string;
  awb?: string;
  courierName?: string;
  courierId?: string;
  status: ShipmentStatus;
  events?: ShipmentEvent[];
  documents?: {
    label?: string;
    invoice?: string;
    manifest?: string;
  };
  providerResponse?: Record<string, unknown>;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

/** Loose shipment row used in route find() callbacks (legacy + new fields). */
export type ShipmentRowLike = {
  vendorId?: { toString(): string } | string;
  warehouseId?: string;
  provider?: ShippingProvider | string;
  providerOrderId?: string;
  providerShipmentId?: string;
  shiprocketOrderId?: string;
  shiprocketShipmentId?: string;
  awb?: string;
  awbCode?: string;
  courierName?: string;
  courierId?: string | number;
  courierCompanyId?: string;
  status?: ShipmentStatus | string;
  shiprocketStatus?: string;
  updatedAt?: Date;
  createdAt?: Date;
};

export type DeliveryCostLike = {
  vendorId?: { toString(): string } | string;
  provider?: ShippingProvider | string;
  courierId?: string | number;
  courierName?: string;
};

export function mapShiprocketStatus(raw?: string): ShipmentStatus {
  const s = (raw || '').toLowerCase();
  if (!s) return 'pending';
  if (s.includes('cancel')) return 'cancelled';
  if (s.includes('rto') || s.includes('return')) return 'rto';
  if (s.includes('deliver')) return 'delivered';
  if (s.includes('out for delivery') || s.includes('ofd')) return 'out_for_delivery';
  if (s.includes('transit') || s.includes('shipped') || s.includes('in transit') || s.includes('picked')) {
    return 'in_transit';
  }
  if (s.includes('pickup') || s.includes('scheduled')) return 'pickup_scheduled';
  if (s.includes('fail')) return 'failed';
  if (s.includes('created') || s.includes('new') || s.includes('awb')) return 'created';
  return 'in_transit';
}

export function mapDelhiveryStatus(raw?: string): ShipmentStatus {
  const s = (raw || '').toUpperCase();
  if (!s) return 'pending';
  if (s.includes('CNX') || s.includes('CANCEL')) return 'cancelled';
  if (s.includes('RTO')) return 'rto';
  if (s.includes('DLVD') || s.includes('DELIVERED')) return 'delivered';
  if (s.includes('OFD') || s.includes('OUT FOR DELIVERY')) return 'out_for_delivery';
  if (s.includes('INT') || s.includes('IN TRANSIT') || s.includes('UD') || s.includes('DISPATCHED')) {
    return 'in_transit';
  }
  if (s.includes('PICK') || s.includes('SCHEDULED')) return 'pickup_scheduled';
  if (s.includes('MANIFEST') || s.includes('DTO') || s.includes('PENDING')) return 'created';
  return 'in_transit';
}
