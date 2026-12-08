import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Vendor from '@/models/Vendor';
import Admin from '@/models/Admin';
import { extractAdminToken, verifyAdminToken } from '@/lib/admin-jwt';
import { canManageVendors } from '@/lib/admin-rbac';
import {
  ensureWarehouseOnProviders,
  ensureWarehousesMigrated,
  getVendorWarehouses,
  syncLegacyPickupMirror,
  type VendorWarehouse,
} from '@/lib/shipping';
import { auditAsync } from '@/lib/admin-audit';

async function requireVendorAdmin(request: NextRequest) {
  const token = extractAdminToken(request);
  if (!token) {
    return { error: NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 }) };
  }
  const payload = verifyAdminToken(token);
  if (!payload || !canManageVendors(payload)) {
    return {
      error: NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 }),
    };
  }
  await connectDB();
  const admin = await Admin.findById(payload.adminId);
  if (!admin?.isActive) {
    return { error: NextResponse.json({ success: false, message: 'Admin not found' }, { status: 404 }) };
  }
  return { admin };
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireVendorAdmin(request);
    if ('error' in auth && auth.error) return auth.error;

    const { id } = await params;
    const vendor = await Vendor.findById(id);
    if (!vendor) {
      return NextResponse.json({ success: false, message: 'Vendor not found' }, { status: 404 });
    }

    ensureWarehousesMigrated(vendor);
    if (vendor.isModified?.()) await vendor.save();

    return NextResponse.json({
      success: true,
      warehouses: getVendorWarehouses(vendor),
    });
  } catch (error) {
    console.error('Admin list warehouses error:', error);
    return NextResponse.json({ success: false, message: 'Failed' }, { status: 500 });
  }
}

/** Force-edit or create warehouse for a vendor (admin override). */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireVendorAdmin(request);
    if ('error' in auth && auth.error) return auth.error;
    const { admin } = auth as { admin: { _id: { toString(): string }; admin_name?: string; email?: string } };

    const { id } = await params;
    const body = await request.json();
    const vendor = await Vendor.findById(id);
    if (!vendor) {
      return NextResponse.json({ success: false, message: 'Vendor not found' }, { status: 404 });
    }

    ensureWarehousesMigrated(vendor);

    const {
      warehouseId,
      label,
      buildingNumber,
      streetName,
      city,
      state,
      postalCode,
      country,
      landmark,
      addressType = 'warehouse',
      setDefault,
      create,
    } = body;

    if (create) {
      if (setDefault || !(vendor.warehouses || []).length) {
        for (const w of vendor.warehouses || []) w.isDefault = false;
      }
      const draft = {
        label: label || `${city} Pickup`,
        addressType,
        buildingNumber,
        streetName,
        city,
        state,
        postalCode,
        country,
        landmark,
        isDefault: Boolean(setDefault) || !(vendor.warehouses || []).length,
        isActive: true,
        providers: {},
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      vendor.warehouses = vendor.warehouses || [];
      vendor.warehouses.push(draft as never);
      await vendor.save();
      const created = vendor.warehouses[vendor.warehouses.length - 1];
      const synced = await ensureWarehouseOnProviders(vendor, {
        ...draft,
        _id: created._id?.toString(),
      });
      created.providers = synced.providers;
    } else {
      const warehouse = (vendor.warehouses || []).find(
        (w: VendorWarehouse) => w._id?.toString() === String(warehouseId)
      );
      if (!warehouse) {
        return NextResponse.json({ success: false, message: 'Warehouse not found' }, { status: 404 });
      }
      if (setDefault) {
        for (const w of vendor.warehouses || []) w.isDefault = false;
        warehouse.isDefault = true;
      }
      Object.assign(warehouse, {
        label: label ?? warehouse.label,
        buildingNumber: buildingNumber ?? warehouse.buildingNumber,
        streetName: streetName ?? warehouse.streetName,
        city: city ?? warehouse.city,
        state: state ?? warehouse.state,
        postalCode: postalCode ?? warehouse.postalCode,
        country: country ?? warehouse.country,
        landmark: landmark !== undefined ? landmark : warehouse.landmark,
        addressType: addressType ?? warehouse.addressType,
        updatedAt: new Date(),
      });
      const synced = await ensureWarehouseOnProviders(vendor, {
        ...(warehouse.toObject?.() || warehouse),
        _id: warehouse._id?.toString(),
      });
      warehouse.providers = synced.providers;
    }

    syncLegacyPickupMirror(vendor);
    await vendor.save();

    auditAsync({
      admin,
      action: 'vendor.warehouse.update',
      resourceType: 'vendor',
      resourceId: String(vendor._id),
      summary: `Admin updated warehouses for ${vendor.shopName}`,
      request,
    });

    return NextResponse.json({
      success: true,
      warehouses: getVendorWarehouses(vendor),
    });
  } catch (error) {
    console.error('Admin warehouse update error:', error);
    return NextResponse.json(
      {
        success: false,
        message: error instanceof Error ? error.message : 'Failed to update warehouse',
      },
      { status: 500 }
    );
  }
}
