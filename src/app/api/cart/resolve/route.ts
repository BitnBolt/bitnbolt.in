import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Product from '@/models/Products';
import mongoose from 'mongoose';
import { cartLineKey } from '@/lib/cart-lines';
import { findVariant, resolveLinePricing, resolveLineStock } from '@/lib/product-variants';

type IncomingItem = {
  productId?: string;
  variantId?: string;
  quantity?: number;
};

function attrsRecord(attributes: unknown): Record<string, string> {
  if (!attributes) return {};
  if (attributes instanceof Map) return Object.fromEntries(attributes.entries());
  return Object.fromEntries(
    Object.entries(attributes as Record<string, string>).map(([k, v]) => [String(k), String(v)])
  );
}

/**
 * Public endpoint: hydrate guest-cart product IDs with live product details.
 */
export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => null)) as { items?: IncomingItem[] } | null;
    const incoming = Array.isArray(body?.items) ? body!.items! : [];

    if (incoming.length === 0) {
      return NextResponse.json({ items: [] });
    }

    await connectDB();

    const resolved: Array<{ productId: string; variantId?: string; quantity: number }> = [];

    for (const entry of incoming) {
      if (!entry?.productId) continue;
      const quantity = Math.max(1, Math.floor(Number(entry.quantity) || 1));
      let productId = String(entry.productId);
      const variantId = entry.variantId ? String(entry.variantId) : undefined;

      if (!mongoose.Types.ObjectId.isValid(productId)) {
        const bySlug = await Product.findOne({ slug: productId }).select('_id');
        if (!bySlug) continue;
        productId = String(bySlug._id);
      }

      const key = cartLineKey(productId, variantId);
      const existing = resolved.find((r) => cartLineKey(r.productId, r.variantId) === key);
      if (existing) existing.quantity += quantity;
      else resolved.push({ productId, variantId, quantity });
    }

    if (resolved.length === 0) {
      return NextResponse.json({ items: [] });
    }

    const products = await Product.find({
      _id: { $in: resolved.map((r) => r.productId) },
    }).select('name slug images finalPrice basePrice profitMargin discount rating category stock options variants');

    const byId = new Map(products.map((p) => [String(p._id), p]));

    const items = resolved
      .map((r) => {
        const product = byId.get(r.productId);
        if (!product) return null;
        const pricing = resolveLinePricing(product, r.variantId);
        const stock = resolveLineStock(product, r.variantId);
        const variant = findVariant(product, r.variantId);
        const images =
          variant && Array.isArray(variant.images) && variant.images.length > 0
            ? variant.images
            : product.images;

        return {
          productId: r.productId,
          variantId: r.variantId || null,
          quantity: r.quantity,
          product: {
            _id: product._id,
            name: product.name,
            slug: product.slug,
            images,
            finalPrice: pricing.finalPrice,
            basePrice: pricing.basePrice,
            rating: product.rating,
            category: product.category,
            stock,
          },
          variant: variant
            ? {
                _id: variant._id,
                sku: variant.sku,
                attributes: attrsRecord(variant.attributes),
                stock: variant.stock,
              }
            : null,
        };
      })
      .filter(Boolean);

    return NextResponse.json({ items });
  } catch (error) {
    console.error('POST /api/cart/resolve error', error);
    return NextResponse.json({ message: 'Failed to resolve cart' }, { status: 500 });
  }
}
