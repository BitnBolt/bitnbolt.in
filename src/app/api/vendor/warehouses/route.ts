import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Vendor from '@/models/Vendor';
import Order from '@/models/Order';
import { verifyVendorToken, extractVendorToken } from '@/lib/vendor-jwt';
import {
  ensureWarehouseOnProviders,
  ensureWarehousesMigrated,
  getVendorWarehouses,
  isValidWarehouseAddress,
  syncLegacyPickupMirror,
  type VendorWarehouse,
} from '@/lib/shipping';

type WarehouseDoc = VendorWarehouse & { _id?: { toString(): string } | string; isActive?: boolean; isDefault?: boolean };

async function authenticateVendor(request: NextRequest) {
  const token = extractVendorToken(request);

  if (!token) {
    return {
      success: false as const,
      response: NextResponse.json({ success: false, message: 'No token provided' }, { status: 401 }),
    };
  }

  const tokenPayload = verifyVendorToken(token);
  if (!tokenPayload) {
    return {
      success: false as const,
      response: NextResponse.json({ success: false, message: 'Invalid or expired token' }, { status: 401 }),
    };
  }

  await connectDB();
  const vendor = await Vendor.findById(tokenPayload.vendorId);

  if (!vendor) {
    return {
      success: false as const,
      response: NextResponse.json({ success: false, message: 'Vendor not found' }, { status: 404 }),
    };
  }

  ensureWarehousesMigrated(vendor);
  return { success: true as const, vendor };
}

function validateAddress(data: Partial<VendorWarehouse>) {
  if (!isValidWarehouseAddress(data)) {
    return { isValid: false, message: 'All address fields are required' };
  }
  return { isValid: true };
}

async function warehouseHasOpenShipments(vendorId: string, warehouseId: string) {
  const open = await Order.exists({
    'items.vendorId': vendorId,
    status: { $nin: ['delivered', 'cancelled', 'returned'] },
    $or: [
      { 'deliveryDetails.shipments': { $elemMatch: { vendorId, warehouseId, status: { $nin: ['delivered', 'cancelled', 'rto', 'failed'] } } } },
      { 'deliveryDetails.vendorShipments': { $elemMatch: { vendorId, warehouseId, status: { $nin: ['delivered', 'cancelled', 'rto', 'failed'] } } } },
    ],
  });
  return Boolean(open);
}

function serializeWarehouses(vendor: InstanceType<typeof Vendor>) {
  return getVendorWarehouses(vendor).map((w) => ({
    ...w,
    _id: w._id?.toString?.() || w._id,
  }));
}

// GET — list warehouses (multi) + legacy single pickup alias
export async function GET(request: NextRequest) {
  try {
    const authResult = await authenticateVendor(request);
    if (!authResult.success) return authResult.response;

    const { vendor } = authResult;
    if (vendor.isModified?.()) {
      await vendor.save();
    }

    const warehouses = serializeWarehouses(vendor);
    const defaultWh = warehouses.find((w) => w.isDefault && w.isActive !== false) || warehouses[0] || null;

    return NextResponse.json({
      success: true,
      data: {
        warehouses,
        pickupAddress: defaultWh
          ? {
              addressType: defaultWh.addressType || 'warehouse',
              buildingNumber: defaultWh.buildingNumber,
              streetName: defaultWh.streetName,
              city: defaultWh.city,
              state: defaultWh.state,
              postalCode: defaultWh.postalCode,
              country: defaultWh.country,
              landmark: defaultWh.landmark,
            }
          : null,
        hasPickupAddress: warehouses.length > 0,
      },
    });
  } catch (error) {
    console.error('Fetch warehouses error:', error);
    return NextResponse.json({ success: false, message: 'Internal server error' }, { status: 500 });
  }
}

// POST — create warehouse (or first pickup)
export async function POST(request: NextRequest) {
  try {
    const authResult = await authenticateVendor(request);
    if (!authResult.success) return authResult.response;

    const { vendor } = authResult;
    const body = await request.json();
    const {
      label,
      addressType = 'warehouse',
      buildingNumber,
      streetName,
      city,
      state,
      postalCode,
      country,
      landmark,
      isDefault,
    } = body;

    const validation = validateAddress({ buildingNumber, streetName, city, state, postalCode, country });
    if (!validation.isValid) {
      return NextResponse.json({ success: false, message: validation.message }, { status: 400 });
    }

    const warehouses = vendor.warehouses || [];
    const makeDefault = Boolean(isDefault) || warehouses.length === 0;

    if (makeDefault) {
      for (const w of warehouses) w.isDefault = false;
    }

    let draft: VendorWarehouse = {
      label: (label || `${city} Pickup`).trim(),
      addressType,
      buildingNumber: buildingNumber.trim(),
      streetName: streetName.trim(),
      city: city.trim(),
      state: state.trim(),
      postalCode: postalCode.trim(),
      country: country.trim(),
      landmark: landmark ? landmark.trim() : undefined,
      isDefault: makeDefault,
      isActive: true,
      providers: {},
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    // Push first so we get a Mongo subdocument _id for pickup code stability
    warehouses.push(draft as never);
    vendor.warehouses = warehouses;
    await vendor.save();

    const created = vendor.warehouses![vendor.warehouses!.length - 1];
    const warehouseId = created._id?.toString?.() || String(created._id);

    try {
      const synced = await ensureWarehouseOnProviders(vendor, {
        ...draft,
        _id: warehouseId,
      });
      created.providers = synced.providers;
      created.updatedAt = new Date();
    } catch (error) {
      // Roll back the warehouse if Shiprocket (primary) fails
      vendor.warehouses = vendor.warehouses!.filter(
        (w: WarehouseDoc) => w._id?.toString() !== warehouseId
      );
      await vendor.save();
      console.error('Warehouse provider sync failed:', error);
      return NextResponse.json(
        {
          success: false,
          message:
            error instanceof Error
              ? error.message
              : 'Failed to register warehouse with shipping providers. Check address and try again.',
        },
        { status: 400 }
      );
    }

    syncLegacyPickupMirror(vendor);
    await vendor.save();

    return NextResponse.json({
      success: true,
      message: 'Warehouse saved successfully',
      data: {
        warehouses: serializeWarehouses(vendor),
        pickupAddress: vendor.pickupAddress,
        shiprocketPickupId: vendor.shiprocketPickupId,
      },
    });
  } catch (error) {
    console.error('Create warehouse error:', error);
    return NextResponse.json({ success: false, message: 'Internal server error' }, { status: 500 });
  }
}

// PATCH — update warehouse / set default / deactivate
export async function PATCH(request: NextRequest) {
  try {
    const authResult = await authenticateVendor(request);
    if (!authResult.success) return authResult.response;

    const { vendor } = authResult;
    const body = await request.json();
    const { warehouseId, setDefault, isActive, ...fields } = body;

    if (!warehouseId) {
      return NextResponse.json({ success: false, message: 'warehouseId is required' }, { status: 400 });
    }

    ensureWarehousesMigrated(vendor);
    const warehouse = (vendor.warehouses || []).find(
      (w: WarehouseDoc) => w._id?.toString() === String(warehouseId)
    );
    if (!warehouse) {
      return NextResponse.json({ success: false, message: 'Warehouse not found' }, { status: 404 });
    }

    if (typeof isActive === 'boolean' && isActive === false) {
      const open = await warehouseHasOpenShipments(vendor._id.toString(), String(warehouseId));
      if (open) {
        return NextResponse.json(
          { success: false, message: 'Cannot deactivate warehouse with open shipments' },
          { status: 400 }
        );
      }
      if (warehouse.isDefault) {
        const other = (vendor.warehouses || []).find(
          (w: WarehouseDoc) => w._id?.toString() !== String(warehouseId) && w.isActive !== false
        );
        if (!other) {
          return NextResponse.json(
            { success: false, message: 'Keep at least one active warehouse' },
            { status: 400 }
          );
        }
        warehouse.isDefault = false;
        other.isDefault = true;
      }
      warehouse.isActive = false;
    }

    if (setDefault === true) {
      for (const w of vendor.warehouses || []) w.isDefault = false;
      warehouse.isDefault = true;
      warehouse.isActive = true;
    }

    const addressFields = {
      buildingNumber: fields.buildingNumber ?? warehouse.buildingNumber,
      streetName: fields.streetName ?? warehouse.streetName,
      city: fields.city ?? warehouse.city,
      state: fields.state ?? warehouse.state,
      postalCode: fields.postalCode ?? warehouse.postalCode,
      country: fields.country ?? warehouse.country,
      landmark: fields.landmark !== undefined ? fields.landmark : warehouse.landmark,
      addressType: fields.addressType ?? warehouse.addressType,
      label: fields.label ?? warehouse.label,
    };

    const addressChanging = [
      'buildingNumber',
      'streetName',
      'city',
      'state',
      'postalCode',
      'country',
      'landmark',
      'label',
      'addressType',
    ].some((key) => fields[key] !== undefined);

    if (addressChanging) {
      const validation = validateAddress(addressFields);
      if (!validation.isValid) {
        return NextResponse.json({ success: false, message: validation.message }, { status: 400 });
      }

      Object.assign(warehouse, {
        ...addressFields,
        landmark: addressFields.landmark ? String(addressFields.landmark).trim() : undefined,
        updatedAt: new Date(),
      });

      try {
        const synced = await ensureWarehouseOnProviders(vendor, {
          ...warehouse.toObject?.() || warehouse,
          _id: warehouse._id?.toString(),
          label: warehouse.label,
          isDefault: warehouse.isDefault,
          isActive: warehouse.isActive !== false,
          providers: warehouse.providers,
        } as VendorWarehouse);
        warehouse.providers = synced.providers;
      } catch (error) {
        console.error('Warehouse update sync failed:', error);
        return NextResponse.json(
          {
            success: false,
            message:
              error instanceof Error
                ? error.message
                : 'Failed to sync warehouse with shipping providers',
          },
          { status: 400 }
        );
      }
    }

    syncLegacyPickupMirror(vendor);
    vendor.updatedAt = new Date();
    await vendor.save();

    return NextResponse.json({
      success: true,
      message: 'Warehouse updated',
      data: { warehouses: serializeWarehouses(vendor) },
    });
  } catch (error) {
    console.error('Update warehouse error:', error);
    return NextResponse.json({ success: false, message: 'Internal server error' }, { status: 500 });
  }
}

// DELETE — soft-delete (deactivate) warehouse
export async function DELETE(request: NextRequest) {
  try {
    const authResult = await authenticateVendor(request);
    if (!authResult.success) return authResult.response;

    const { vendor } = authResult;
    const { searchParams } = new URL(request.url);
    const warehouseId = searchParams.get('warehouseId');

    if (!warehouseId) {
      return NextResponse.json({ success: false, message: 'warehouseId is required' }, { status: 400 });
    }

    ensureWarehousesMigrated(vendor);
    const warehouse = (vendor.warehouses || []).find(
      (w: WarehouseDoc) => w._id?.toString() === warehouseId
    );
    if (!warehouse) {
      return NextResponse.json({ success: false, message: 'Warehouse not found' }, { status: 404 });
    }

    const open = await warehouseHasOpenShipments(vendor._id.toString(), warehouseId);
    if (open) {
      return NextResponse.json(
        { success: false, message: 'Cannot delete warehouse with open shipments' },
        { status: 400 }
      );
    }

    const activeOthers = (vendor.warehouses || []).filter(
      (w: WarehouseDoc) => w._id?.toString() !== warehouseId && w.isActive !== false
    );
    if (activeOthers.length === 0) {
      return NextResponse.json(
        { success: false, message: 'Keep at least one active warehouse' },
        { status: 400 }
      );
    }

    warehouse.isActive = false;
    if (warehouse.isDefault) {
      warehouse.isDefault = false;
      activeOthers[0].isDefault = true;
    }

    syncLegacyPickupMirror(vendor);
    await vendor.save();

    return NextResponse.json({
      success: true,
      message: 'Warehouse removed',
      data: { warehouses: serializeWarehouses(vendor) },
    });
  } catch (error) {
    console.error('Delete warehouse error:', error);
    return NextResponse.json({ success: false, message: 'Internal server error' }, { status: 500 });
  }
}
