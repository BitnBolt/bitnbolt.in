import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import type { Session } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import User from '@/models/User';
import Product from '@/models/Products';
import mongoose from 'mongoose';
import {
  normalizeCartRaw,
  serializeCartLines,
  upsertCartLine,
  cartLineKey,
} from '@/lib/cart-lines';
import {
  findVariant,
  resolveLinePricing,
  resolveLineStock,
} from '@/lib/product-variants';

function attrsRecord(attributes: unknown): Record<string, string> {
  if (!attributes) return {};
  if (attributes instanceof Map) return Object.fromEntries(attributes.entries());
  return Object.fromEntries(
    Object.entries(attributes as Record<string, string>).map(([k, v]) => [String(k), String(v)])
  );
}

export async function GET() {
  try {
    const session = (await getServerSession(authOptions)) as Session | null;
    if (!session?.user?.id) {
      return NextResponse.json({ items: [] });
    }

    await connectDB();

    const user = await User.findById(session.user.id).select('cart');
    if (!user) {
      return NextResponse.json({ message: 'User not found' }, { status: 404 });
    }

    const lines = normalizeCartRaw(user.cart);
    if (lines.length === 0) {
      return NextResponse.json({ items: [] });
    }

    const productIds = [...new Set(lines.map((l) => l.productId))];
    const products = await Product.find({ _id: { $in: productIds } }).select(
      'name slug images finalPrice basePrice profitMargin discount rating category stock options variants'
    );
    const byId = new Map(products.map((p) => [String(p._id), p]));

    const detailed = lines
      .map((line) => {
        const product = byId.get(line.productId);
        if (!product) return null;
        const pricing = resolveLinePricing(product, line.variantId);
        const stock = resolveLineStock(product, line.variantId);
        const variant = findVariant(product, line.variantId);
        const images =
          variant && Array.isArray(variant.images) && variant.images.length > 0
            ? variant.images
            : product.images;

        return {
          productId: line.productId,
          variantId: line.variantId || null,
          quantity: line.quantity,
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
            options: product.options || [],
            variants: product.variants || [],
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

    // Persist normalized shape once (migrates legacy duplicate ObjectId carts)
    const needsMigration = (user.cart || []).some(
      (entry: unknown) =>
        typeof entry === 'string' ||
        entry instanceof mongoose.Types.ObjectId ||
        (entry && typeof entry === 'object' && !('productId' in (entry as object)))
    );
    if (needsMigration) {
      user.cart = serializeCartLines(lines);
      await user.save();
    }

    return NextResponse.json({ items: detailed });
  } catch (error) {
    console.error('GET /api/cart error', error);
    return NextResponse.json({ message: 'Failed to fetch cart' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const session = (await getServerSession(authOptions)) as Session | null;
    if (!session?.user?.id) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }

    const body = (await req.json().catch(() => null)) as {
      productId?: string;
      variantId?: string;
      quantity?: number;
    } | null;
    if (!body?.productId) {
      return NextResponse.json({ message: 'productId is required' }, { status: 400 });
    }

    const quantity = Math.max(0, Math.floor(body.quantity ?? 1));
    let variantId = body.variantId ? String(body.variantId) : undefined;

    await connectDB();

    let productId = String(body.productId);
    if (!mongoose.Types.ObjectId.isValid(productId)) {
      const pBySlug = await Product.findOne({ slug: productId }).select(
        '_id stock variants options basePrice profitMargin discount'
      );
      if (!pBySlug) {
        return NextResponse.json({ message: 'Invalid product reference' }, { status: 400 });
      }
      productId = String(pBySlug._id);
    }

    const product = await Product.findById(productId).select(
      '_id stock variants options basePrice profitMargin discount'
    );
    if (!product) {
      return NextResponse.json({ message: 'Product not found' }, { status: 404 });
    }

    const hasVariants = Array.isArray(product.variants) && product.variants.length > 0;
    if (hasVariants) {
      if (!variantId) {
        return NextResponse.json(
          { message: 'Please select a product variant' },
          { status: 400 }
        );
      }
      const variant = findVariant(product, variantId);
      if (!variant) {
        return NextResponse.json({ message: 'Invalid or inactive variant' }, { status: 400 });
      }
    } else {
      variantId = undefined;
    }

    if (quantity > 0) {
      const available = resolveLineStock(product, variantId);
      if (quantity > available) {
        return NextResponse.json(
          { message: `Only ${available} in stock` },
          { status: 400 }
        );
      }
    }

    const user = await User.findById(session.user.id).select('cart');
    if (!user) {
      return NextResponse.json({ message: 'User not found' }, { status: 404 });
    }

    const lines = upsertCartLine(normalizeCartRaw(user.cart), productId, quantity, variantId);
    user.cart = serializeCartLines(lines);
    await user.save();

    return NextResponse.json({
      message: 'Cart updated',
      productId,
      variantId: variantId || null,
      quantity,
      lineKey: cartLineKey(productId, variantId),
    });
  } catch (error) {
    console.error('POST /api/cart error', error);
    return NextResponse.json({ message: 'Failed to update cart' }, { status: 500 });
  }
}
