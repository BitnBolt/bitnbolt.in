import mongoose from 'mongoose';
import { calculateFinalPrice } from '@/lib/product-pricing';

export type VariantOptionInput = {
  name?: string;
  values?: string[];
};

export type VariantInput = {
  _id?: string;
  sku?: string;
  attributes?: Record<string, string> | Map<string, string>;
  basePrice?: number | null;
  stock?: number;
  images?: string[];
  isActive?: boolean;
};

export type NormalizedOption = { name: string; values: string[] };

export type NormalizedVariant = {
  _id?: mongoose.Types.ObjectId;
  sku: string;
  attributes: Record<string, string>;
  basePrice?: number;
  stock: number;
  images: string[];
  isActive: boolean;
};

function attrsToRecord(
  attributes?: Record<string, string> | Map<string, string> | null
): Record<string, string> {
  if (!attributes) return {};
  if (attributes instanceof Map) {
    return Object.fromEntries(attributes.entries());
  }
  return Object.fromEntries(
    Object.entries(attributes).map(([k, v]) => [String(k).trim(), String(v).trim()])
  );
}

export function normalizeOptions(raw: unknown): NormalizedOption[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((opt) => {
      const o = opt as VariantOptionInput;
      const name = String(o?.name || '').trim();
      const values = Array.isArray(o?.values)
        ? [...new Set(o.values.map((v) => String(v || '').trim()).filter(Boolean))]
        : [];
      return { name, values };
    })
    .filter((o) => o.name && o.values.length > 0);
}

export function normalizeVariants(raw: unknown, productBasePrice: number): NormalizedVariant[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry) => {
      const v = entry as VariantInput & { _id?: mongoose.Types.ObjectId | string };
      const sku = String(v?.sku || '').trim();
      const stock = Math.max(0, Math.floor(Number(v?.stock) || 0));
      const attributes = attrsToRecord(v?.attributes);
      const basePriceRaw = v?.basePrice;
      const basePrice =
        basePriceRaw === null || basePriceRaw === undefined || basePriceRaw === ('' as unknown)
          ? undefined
          : Number(basePriceRaw);
      const images = Array.isArray(v?.images)
        ? v.images.map((img) => String(img || '').trim()).filter(Boolean)
        : [];
      const normalized: NormalizedVariant = {
        sku,
        attributes,
        stock,
        images,
        isActive: v?.isActive !== false,
      };
      if (Number.isFinite(basePrice) && (basePrice as number) > 0) {
        normalized.basePrice = basePrice as number;
      }
      if (v?._id && mongoose.Types.ObjectId.isValid(String(v._id))) {
        normalized._id = new mongoose.Types.ObjectId(String(v._id));
      }
      // Ignore empty shell rows
      if (!sku && Object.keys(attributes).length === 0 && stock === 0 && !normalized.basePrice) {
        return null;
      }
      if (!normalized.sku) {
        const attrPart = Object.values(attributes).join('-') || 'var';
        normalized.sku = `${attrPart}-${stock}-${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
      }
      if (!normalized.basePrice) {
        // keep undefined so product base applies; ensure pricing validity when override set
        void productBasePrice;
      }
      return normalized;
    })
    .filter(Boolean) as NormalizedVariant[];
}

export function sumActiveVariantStock(variants: Array<{ stock?: number; isActive?: boolean }>): number {
  return variants
    .filter((v) => v.isActive !== false)
    .reduce((sum, v) => sum + Math.max(0, Number(v.stock) || 0), 0);
}

export function findVariant(
  product: { variants?: Array<{ _id?: unknown; isActive?: boolean; stock?: number; basePrice?: number; attributes?: unknown; sku?: string; images?: string[] }> },
  variantId?: string | null
) {
  if (!variantId || !Array.isArray(product.variants) || product.variants.length === 0) {
    return null;
  }
  return (
    product.variants.find((v) => String(v._id) === String(variantId) && v.isActive !== false) || null
  );
}

export function resolveLinePricing(product: {
  basePrice: number;
  profitMargin: number;
  discount: number;
  finalPrice: number;
  variants?: Array<{ _id?: unknown; basePrice?: number; isActive?: boolean }>;
}, variantId?: string | null) {
  const variant = findVariant(product, variantId);
  const basePrice =
    variant && Number(variant.basePrice) > 0 ? Number(variant.basePrice) : Number(product.basePrice);
  const finalPrice = calculateFinalPrice(basePrice, product.profitMargin, product.discount);
  return {
    basePrice,
    profitMargin: product.profitMargin,
    discount: product.discount,
    finalPrice,
    variant,
  };
}

export function resolveLineStock(product: {
  stock: number;
  variants?: Array<{ _id?: unknown; stock?: number; isActive?: boolean }>;
}, variantId?: string | null) {
  const variant = findVariant(product, variantId);
  if (variant) return Math.max(0, Number(variant.stock) || 0);
  if (Array.isArray(product.variants) && product.variants.length > 0) {
    // Variants exist but none selected / invalid — treat as 0 sellable without selection
    return 0;
  }
  return Math.max(0, Number(product.stock) || 0);
}

type ProductDocLike = {
  _id: unknown;
  stock: number;
  variants?: mongoose.Types.DocumentArray<mongoose.Types.Subdocument & {
    stock: number;
    isActive?: boolean;
  }>;
  save: () => Promise<unknown>;
  markModified?: (path: string) => void;
};

/**
 * Adjust product and optional variant stock by delta (negative = reserve, positive = restore).
 */
export async function adjustProductStock(
  ProductModel: {
    findById: (id: unknown) => Promise<ProductDocLike | null>;
  },
  item: { productId: unknown; variantId?: unknown; quantity: number },
  direction: 'reserve' | 'restore'
) {
  const qty = Math.abs(Number(item.quantity) || 0);
  if (qty <= 0) return;

  const delta = direction === 'reserve' ? -qty : qty;
  const product = await ProductModel.findById(item.productId);
  if (!product) {
    throw new Error(`Product not found: ${String(item.productId)}`);
  }

  const variantId = item.variantId ? String(item.variantId) : '';
  if (variantId && product.variants && product.variants.length > 0) {
    const variant = product.variants.id(variantId) as (mongoose.Types.Subdocument & {
      stock: number;
      isActive?: boolean;
    }) | null;
    if (!variant) {
      throw new Error(`Variant not found: ${variantId}`);
    }
    const next = (Number(variant.stock) || 0) + delta;
    if (next < 0) {
      throw new Error('Insufficient variant stock');
    }
    variant.stock = next;
    product.stock = sumActiveVariantStock(product.variants as unknown as Array<{ stock?: number; isActive?: boolean }>);
    product.markModified?.('variants');
  } else {
    const next = (Number(product.stock) || 0) + delta;
    if (next < 0) {
      throw new Error('Insufficient stock');
    }
    product.stock = next;
  }

  await product.save();
}
