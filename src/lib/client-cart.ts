import {
  clearGuestCart,
  getGuestCart,
  notifyCartUpdated,
  removeGuestCartItem,
  upsertGuestCartItem,
} from '@/lib/guest-cart';

export type ClientCartProduct = {
  _id: string;
  name: string;
  slug: string;
  images: string[];
  finalPrice: number;
  basePrice?: number;
  rating?: number | { average?: number; count?: number };
  category?: string;
  stock?: number;
};

export type ClientCartItem = {
  productId: string;
  variantId?: string | null;
  quantity: number;
  product: ClientCartProduct;
  variant?: {
    _id?: string;
    sku?: string;
    attributes?: Record<string, string>;
    stock?: number;
  } | null;
};

function lineKey(productId: string, variantId?: string | null) {
  return `${String(productId)}::${variantId ? String(variantId) : ''}`;
}

async function resolveProductId(productRef: string): Promise<string> {
  const res = await fetch(`/api/products/${encodeURIComponent(productRef)}`);
  if (!res.ok) {
    throw new Error('Product not found');
  }
  const product = (await res.json()) as { _id: string };
  return String(product._id);
}

async function fetchServerCart(): Promise<ClientCartItem[]> {
  const res = await fetch('/api/cart');
  if (res.status === 401) return [];
  if (!res.ok) throw new Error('Failed to load cart');
  const data = (await res.json()) as { items?: ClientCartItem[] };
  const byKey = new Map<string, ClientCartItem>();
  for (const it of data.items || []) {
    const key = lineKey(String(it.productId), it.variantId);
    if (!byKey.has(key)) {
      byKey.set(key, {
        productId: String(it.productId),
        variantId: it.variantId || null,
        quantity: it.quantity,
        product: {
          ...it.product,
          _id: String(it.product._id),
        },
        variant: it.variant || null,
      });
    }
  }
  return Array.from(byKey.values());
}

async function fetchGuestCartDetailed(): Promise<ClientCartItem[]> {
  const guest = getGuestCart();
  if (guest.length === 0) return [];

  const res = await fetch('/api/cart/resolve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items: guest }),
  });
  if (!res.ok) throw new Error('Failed to load cart');
  const data = (await res.json()) as { items?: ClientCartItem[] };
  return (data.items || []).map((it) => ({
    productId: String(it.productId),
    variantId: it.variantId || null,
    quantity: it.quantity,
    product: { ...it.product, _id: String(it.product._id) },
    variant: it.variant || null,
  }));
}

export async function getCartItems(isAuthenticated: boolean): Promise<ClientCartItem[]> {
  if (isAuthenticated) {
    return fetchServerCart();
  }
  return fetchGuestCartDetailed();
}

export async function addToCart(
  productRef: string,
  quantity: number,
  isAuthenticated: boolean,
  variantId?: string | null,
): Promise<void> {
  const qty = Math.max(1, Math.floor(quantity || 1));

  if (isAuthenticated) {
    const res = await fetch('/api/cart', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        productId: productRef,
        quantity: qty,
        ...(variantId ? { variantId } : {}),
      }),
    });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      throw new Error((j as { message?: string }).message || 'Failed to add to cart');
    }
  } else {
    const productId = await resolveProductId(productRef);
    const existing = getGuestCart().find(
      (e) => lineKey(e.productId, e.variantId) === lineKey(productId, variantId || undefined)
    );
    upsertGuestCartItem(productId, (existing?.quantity || 0) + qty, variantId || undefined);
  }

  notifyCartUpdated();
}

export async function setCartQuantity(
  productRef: string,
  quantity: number,
  isAuthenticated: boolean,
  variantId?: string | null,
): Promise<void> {
  const qty = Math.max(0, Math.floor(quantity));

  if (isAuthenticated) {
    const res = await fetch('/api/cart', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        productId: productRef,
        quantity: qty,
        ...(variantId ? { variantId } : {}),
      }),
    });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      throw new Error((j as { message?: string }).message || 'Failed to update cart');
    }
  } else {
    const productId = await resolveProductId(productRef);
    if (qty <= 0) removeGuestCartItem(productId, variantId || undefined);
    else upsertGuestCartItem(productId, qty, variantId || undefined);
  }

  notifyCartUpdated();
}

export async function removeFromCart(
  productRef: string,
  isAuthenticated: boolean,
  variantId?: string | null,
): Promise<void> {
  if (isAuthenticated) {
    const qs = variantId ? `?variantId=${encodeURIComponent(variantId)}` : '';
    const res = await fetch(`/api/cart/${encodeURIComponent(productRef)}${qs}`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      throw new Error((j as { message?: string }).message || 'Failed to remove item');
    }
  } else {
    const productId = await resolveProductId(productRef).catch(() => productRef);
    removeGuestCartItem(productId, variantId || undefined);
  }

  notifyCartUpdated();
}

/** Push local guest cart into the authenticated server cart, then clear local. */
export async function mergeGuestCartToServer(): Promise<boolean> {
  const guest = getGuestCart();
  if (guest.length === 0) return false;

  for (const entry of guest) {
    const serverItems = await fetchServerCart();
    const existing = serverItems.find(
      (it) =>
        lineKey(it.productId, it.variantId) === lineKey(entry.productId, entry.variantId)
    );
    const nextQty = (existing?.quantity || 0) + entry.quantity;
    const res = await fetch('/api/cart', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        productId: entry.productId,
        quantity: nextQty,
        ...(entry.variantId ? { variantId: entry.variantId } : {}),
      }),
    });
    if (!res.ok) {
      throw new Error('Failed to merge guest cart');
    }
  }

  clearGuestCart();
  notifyCartUpdated();
  return true;
}

export function getCartUnitCount(items: ClientCartItem[]) {
  return items.reduce((sum, it) => sum + (it.quantity || 0), 0);
}
