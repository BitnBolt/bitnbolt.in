import mongoose from 'mongoose';

export type CartLine = {
  productId: string;
  variantId?: string;
  quantity: number;
};

/** Cart line identity for maps / merge. */
export function cartLineKey(productId: string, variantId?: string | null) {
  return `${String(productId)}::${variantId ? String(variantId) : ''}`;
}

/**
 * Normalize legacy ObjectId[] carts and structured carts into unique lines.
 * Legacy: duplicate ObjectIds mean quantity.
 */
export function normalizeCartRaw(raw: unknown): CartLine[] {
  if (!Array.isArray(raw) || raw.length === 0) return [];

  const qtyMap = new Map<string, CartLine>();

  for (const entry of raw) {
    // Legacy ObjectId / string product id
    if (
      typeof entry === 'string' ||
      entry instanceof mongoose.Types.ObjectId ||
      (entry && typeof entry === 'object' && '_bsontype' in (entry as object))
    ) {
      const productId = String(entry);
      if (!productId || productId === 'undefined') continue;
      const key = cartLineKey(productId);
      const existing = qtyMap.get(key);
      if (existing) existing.quantity += 1;
      else qtyMap.set(key, { productId, quantity: 1 });
      continue;
    }

    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as {
      productId?: unknown;
      variantId?: unknown;
      quantity?: unknown;
      _id?: unknown;
    };

    // Populated product doc mistaken as cart entry (legacy populate)
    if (obj._id && !obj.productId && !('quantity' in obj && obj.variantId === undefined && Object.keys(obj).length > 3)) {
      // If it looks like a Product document from populate
      if ('finalPrice' in obj || 'slug' in obj || 'stock' in obj) {
        const productId = String(obj._id);
        const key = cartLineKey(productId);
        const existing = qtyMap.get(key);
        if (existing) existing.quantity += 1;
        else qtyMap.set(key, { productId, quantity: 1 });
        continue;
      }
    }

    const productId = String(obj.productId || '');
    if (!productId) continue;
    const variantId = obj.variantId ? String(obj.variantId) : undefined;
    const quantity = Math.max(1, Math.floor(Number(obj.quantity) || 1));
    const key = cartLineKey(productId, variantId);
    const existing = qtyMap.get(key);
    if (existing) existing.quantity += quantity;
    else qtyMap.set(key, { productId, variantId, quantity });
  }

  return Array.from(qtyMap.values());
}

export function serializeCartLines(lines: CartLine[]) {
  return lines
    .filter((l) => l.productId && l.quantity > 0)
    .map((l) => ({
      productId: new mongoose.Types.ObjectId(l.productId),
      ...(l.variantId && mongoose.Types.ObjectId.isValid(l.variantId)
        ? { variantId: new mongoose.Types.ObjectId(l.variantId) }
        : {}),
      quantity: Math.max(1, Math.floor(l.quantity)),
    }));
}

export function upsertCartLine(
  lines: CartLine[],
  productId: string,
  quantity: number,
  variantId?: string | null
): CartLine[] {
  const key = cartLineKey(productId, variantId);
  const next = lines.filter((l) => cartLineKey(l.productId, l.variantId) !== key);
  if (quantity > 0) {
    next.push({
      productId,
      ...(variantId ? { variantId: String(variantId) } : {}),
      quantity: Math.max(1, Math.floor(quantity)),
    });
  }
  return next;
}
