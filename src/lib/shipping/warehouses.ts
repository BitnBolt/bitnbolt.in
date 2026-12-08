import type { IVendor } from '@/models/Vendor';
import type { VendorWarehouse, WarehouseAddress } from './types';

type VendorLike = Partial<IVendor> & {
  _id?: { toString(): string } | string;
  warehouses?: VendorWarehouse[];
  pickupAddress?: WarehouseAddress & { addressType?: string };
  shiprocketPickupId?: string;
};

export function isValidWarehouseAddress(
  address?: Partial<WarehouseAddress> | null
): address is WarehouseAddress {
  return Boolean(
    address &&
      address.buildingNumber &&
      address.streetName &&
      address.city &&
      address.state &&
      address.postalCode &&
      address.country
  );
}

/** Normalize legacy singular pickup into warehouses[]; mutate nothing on disk. */
export function getVendorWarehouses(vendor: VendorLike): VendorWarehouse[] {
  if (Array.isArray(vendor.warehouses) && vendor.warehouses.length > 0) {
    return vendor.warehouses.map((w, index) => ({
      ...w,
      _id: w._id?.toString?.() || String(w._id || index),
      label: w.label || `${w.city || 'Warehouse'} Pickup`,
      isDefault: Boolean(w.isDefault),
      isActive: w.isActive !== false,
      providers: w.providers || {},
    }));
  }

  if (isValidWarehouseAddress(vendor.pickupAddress)) {
    const vendorId = vendor._id?.toString?.() || '';
    return [
      {
        _id: 'legacy-default',
        label: `${vendor.pickupAddress.city} Pickup`,
        addressType: (vendor.pickupAddress.addressType as VendorWarehouse['addressType']) || 'warehouse',
        buildingNumber: vendor.pickupAddress.buildingNumber,
        streetName: vendor.pickupAddress.streetName,
        city: vendor.pickupAddress.city,
        state: vendor.pickupAddress.state,
        postalCode: vendor.pickupAddress.postalCode,
        country: vendor.pickupAddress.country,
        landmark: vendor.pickupAddress.landmark,
        isDefault: true,
        isActive: true,
        providers: {
          shiprocket: {
            pickupLocationCode: vendorId,
            pickupId: vendor.shiprocketPickupId,
          },
        },
      },
    ];
  }

  return [];
}

export function getDefaultWarehouse(vendor: VendorLike): VendorWarehouse | null {
  const list = getVendorWarehouses(vendor).filter((w) => w.isActive !== false);
  if (list.length === 0) return null;
  return list.find((w) => w.isDefault) || list[0];
}

/** Keep legacy pickupAddress mirror in sync with default warehouse for old checkout queries. */
export function syncLegacyPickupMirror(vendor: IVendor & { warehouses?: VendorWarehouse[] }) {
  const warehouses = vendor.warehouses || [];
  const defaultWh = warehouses.find((w) => w.isDefault && w.isActive !== false) || warehouses.find((w) => w.isActive !== false);

  if (!defaultWh) {
    vendor.pickupAddress = undefined;
    vendor.shiprocketPickupId = undefined;
    return;
  }

  vendor.pickupAddress = {
    addressType: defaultWh.addressType || 'warehouse',
    buildingNumber: defaultWh.buildingNumber,
    streetName: defaultWh.streetName,
    city: defaultWh.city,
    state: defaultWh.state,
    postalCode: defaultWh.postalCode,
    country: defaultWh.country,
    landmark: defaultWh.landmark,
  };
  vendor.shiprocketPickupId = defaultWh.providers?.shiprocket?.pickupId;
}

export function ensureWarehousesMigrated(vendor: IVendor & { warehouses?: VendorWarehouse[] }) {
  if (Array.isArray(vendor.warehouses) && vendor.warehouses.length > 0) {
    syncLegacyPickupMirror(vendor);
    return;
  }

  if (isValidWarehouseAddress(vendor.pickupAddress)) {
    vendor.warehouses = [
      {
        label: `${vendor.pickupAddress.city} Pickup`,
        addressType: vendor.pickupAddress.addressType || 'warehouse',
        buildingNumber: vendor.pickupAddress.buildingNumber,
        streetName: vendor.pickupAddress.streetName,
        city: vendor.pickupAddress.city,
        state: vendor.pickupAddress.state,
        postalCode: vendor.pickupAddress.postalCode,
        country: vendor.pickupAddress.country,
        landmark: vendor.pickupAddress.landmark,
        isDefault: true,
        isActive: true,
        providers: {
          shiprocket: {
            pickupLocationCode: vendor._id.toString(),
            pickupId: vendor.shiprocketPickupId,
          },
        },
      },
    ];
  } else if (!vendor.warehouses) {
    vendor.warehouses = [];
  }

  syncLegacyPickupMirror(vendor);
}

export function pickupLocationCodeFor(vendorId: string, warehouseId: string): string {
  // Shiprocket pickup_location must be unique & stable; keep legacy vendor._id for first warehouse when possible
  if (warehouseId === 'legacy-default') return vendorId;
  return `${vendorId}_${warehouseId}`.slice(0, 36);
}
