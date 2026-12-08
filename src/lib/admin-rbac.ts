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

export function canManageCareers(decoded: AdminAuth) {
  return hasPermission(decoded, 'manage_careers');
}

export function canManageNotifications(decoded: AdminAuth) {
  return (
    hasPermission(decoded, 'manage_notifications') || hasPermission(decoded, 'manage_settings')
  );
}

export function canViewAudit(decoded: AdminAuth) {
  return canManageAdmins(decoded) || canManageSettings(decoded);
}

/** Restore stock for every line item on an order (full cancel). */
export async function restoreOrderStock(
  items: Array<{ productId: unknown; variantId?: unknown; quantity: number }>,
  ProductModel: { findById: (id: unknown) => Promise<unknown> }
) {
  const { adjustProductStock } = await import('@/lib/product-variants');
  for (const item of items) {
    await adjustProductStock(
      ProductModel as { findById: (id: unknown) => Promise<never> },
      item,
      'restore'
    );
  }
}

/** Restore stock only for items belonging to one vendor. */
export async function restoreVendorOrderStock(
  items: Array<{ productId: unknown; vendorId: unknown; variantId?: unknown; quantity: number }>,
  vendorId: string,
  ProductModel: { findById: (id: unknown) => Promise<unknown> }
) {
  const { adjustProductStock } = await import('@/lib/product-variants');
  for (const item of items) {
    if (String(item.vendorId) !== vendorId) continue;
    await adjustProductStock(
      ProductModel as { findById: (id: unknown) => Promise<never> },
      item,
      'restore'
    );
  }
}
