import { AdminTokenPayload } from '@/lib/admin-jwt';

type AdminAuth = Pick<AdminTokenPayload, 'role' | 'permissions'>;

function hasPermission(decoded: AdminAuth, permission: string) {
  return decoded.role === 'super_admin' || decoded.permissions?.includes(permission);
}

export function canManageOrders(decoded: AdminAuth) {
  return hasPermission(decoded, 'manage_orders');
}

export function canManageUsers(decoded: AdminAuth) {
  return hasPermission(decoded, 'manage_users');
}

export function canManageVendors(decoded: AdminAuth) {
  return hasPermission(decoded, 'manage_vendors');
}

export function canManageProducts(decoded: AdminAuth) {
  return hasPermission(decoded, 'manage_products');
}

export function canManagePayments(decoded: AdminAuth) {
  return hasPermission(decoded, 'manage_payments');
}

export function canViewAnalytics(decoded: AdminAuth) {
  return hasPermission(decoded, 'view_analytics');
}

export function canManageSettings(decoded: AdminAuth) {
  return hasPermission(decoded, 'manage_settings');
}

export function canManageAdmins(decoded: AdminAuth) {
  return hasPermission(decoded, 'manage_admins') || decoded.role === 'super_admin';
}

/** Restore stock for every line item on an order (full cancel). */
export async function restoreOrderStock(
  items: Array<{ productId: unknown; quantity: number }>,
  ProductModel: { findByIdAndUpdate: (id: unknown, update: object, opts: object) => Promise<unknown> }
) {
  for (const item of items) {
    await ProductModel.findByIdAndUpdate(
      item.productId,
      { $inc: { stock: item.quantity } },
      { new: true }
    );
  }
}

/** Restore stock only for items belonging to one vendor. */
export async function restoreVendorOrderStock(
  items: Array<{ productId: unknown; vendorId: unknown; quantity: number }>,
  vendorId: string,
  ProductModel: { findByIdAndUpdate: (id: unknown, update: object, opts: object) => Promise<unknown> }
) {
  for (const item of items) {
    if (String(item.vendorId) !== vendorId) continue;
    await ProductModel.findByIdAndUpdate(
      item.productId,
      { $inc: { stock: item.quantity } },
      { new: true }
    );
  }
}
