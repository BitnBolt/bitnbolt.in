import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import type { Session } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import User from '@/models/User';
import Product from '@/models/Products';
import Vendor from '@/models/Vendor';
import { gramsToKg } from '@/lib/shipping-weight';
import { normalizeCartRaw } from '@/lib/cart-lines';
import { resolveLinePricing } from '@/lib/product-variants';
import { getDefaultWarehouse, pickBestQuote, quoteShipping } from '@/lib/shipping';

type CartLine = {
  _id: string;
  name: string;
  finalPrice: number;
  vendorId: string;
  shippingInfo?: { weight?: number };
  quantity: number;
};

export async function POST(req: Request) {
  try {
    const session = (await getServerSession(authOptions)) as Session | null;

    const body = await req.json();
    const { deliveryPincode, paymentMethod = 'cod', guestItems } = body;

    if (!deliveryPincode) {
      return NextResponse.json({ message: 'Delivery pincode is required' }, { status: 400 });
    }

    await connectDB();

    const vendorItems = new Map<string, CartLine[]>();

    const lines = session?.user?.id
      ? normalizeCartRaw((await User.findById(session.user.id).select('cart'))?.cart)
      : normalizeCartRaw(
          Array.isArray(guestItems)
            ? guestItems.map(
                (entry: { productId?: string; variantId?: string; quantity?: number }) => ({
                  productId: entry.productId,
                  variantId: entry.variantId,
                  quantity: entry.quantity,
                })
              )
            : []
        );

    if (lines.length === 0) {
      return NextResponse.json({ message: 'Cart is empty' }, { status: 400 });
    }

    const products = await Product.find({
      _id: { $in: [...new Set(lines.map((l) => l.productId))] },
      ...(session?.user?.id ? {} : { isPublished: true, isSuspended: false }),
    }).select('name finalPrice basePrice profitMargin discount vendorId shippingInfo.weight variants');

    const byId = new Map(products.map((p) => [String(p._id), p]));

    for (const line of lines) {
      const product = byId.get(line.productId);
      if (!product) continue;
      const pricing = resolveLinePricing(product, line.variantId);
      const vendorId = String(product.vendorId);
      if (!vendorItems.has(vendorId)) vendorItems.set(vendorId, []);
      vendorItems.get(vendorId)!.push({
        _id: String(product._id),
        name: product.name,
        finalPrice: pricing.finalPrice,
        vendorId,
        shippingInfo: product.shippingInfo,
        quantity: line.quantity,
      });
    }

    if (vendorItems.size === 0) {
      return NextResponse.json({ message: 'Cart is empty' }, { status: 400 });
    }

    const vendorIds = [...vendorItems.keys()];
    const vendors = await Vendor.find({ _id: { $in: vendorIds } }).select(
      '_id pickupAddress warehouses shiprocketPickupId'
    );

    let totalShippingCost = 0;
    const deliveryBreakdown: Array<Record<string, unknown>> = [];

    for (const vendor of vendors) {
      const warehouse = getDefaultWarehouse(vendor);
      if (!warehouse?.postalCode) continue;

      const items = vendorItems.get(String(vendor._id)) || [];
      const vendorTotal = items.reduce((sum, item) => sum + item.finalPrice * item.quantity, 0);
      const vendorWeight = items.reduce(
        (sum, item) => sum + gramsToKg(item.shippingInfo?.weight, item.quantity),
        0
      );

      try {
        const quotes = await quoteShipping({
          pickupPostcode: warehouse.postalCode,
          deliveryPostcode: deliveryPincode,
          weightKg: Math.max(vendorWeight, 0.1),
          cod: paymentMethod === 'cod',
          declaredValue: vendorTotal,
        });

        const selected = pickBestQuote(quotes);
        if (selected) {
          totalShippingCost += selected.rate;
          deliveryBreakdown.push({
            vendorId: vendor._id,
            provider: selected.provider,
            courierName: selected.courierName,
            rate: selected.rate,
            estimatedDays: selected.estimatedDays,
            codAvailable: selected.codAvailable,
            itemsCount: items.length,
            weightKg: Math.round(vendorWeight * 1000) / 1000,
            courierId: selected.courierId,
            rating: selected.meta?.rating,
            deliveryPerformance: selected.meta?.deliveryPerformance,
            realtimeTracking: selected.meta?.realtimeTracking,
            podAvailable: selected.meta?.podAvailable,
            etd: selected.etd,
            isRecommended: Boolean(selected.isRecommended),
            freightCharge: selected.freightCharge,
            codCharges: selected.codCharges,
            coverageCharges: 0,
            otherCharges: 0,
          });
        } else {
          totalShippingCost += 20;
          deliveryBreakdown.push({
            vendorId: vendor._id,
            provider: 'shiprocket',
            courierName: 'Fallback',
            rate: 20,
            estimatedDays: '3-5',
            codAvailable: paymentMethod === 'cod',
            itemsCount: items.length,
            isFallback: true,
          });
        }
      } catch (error) {
        console.error(`Failed to get shipping cost for vendor ${vendor._id}:`, error);
        totalShippingCost += 20;
        deliveryBreakdown.push({
          vendorId: vendor._id,
          courierName: 'Fallback',
          rate: 20,
          estimatedDays: '3-5',
          codAvailable: paymentMethod === 'cod',
          itemsCount: items.length,
          isFallback: true,
        });
      }
    }

    return NextResponse.json({
      success: true,
      totalShippingCost,
      deliveryBreakdown,
    });
  } catch (error) {
    console.error('Delivery cost error:', error);
    return NextResponse.json({ message: 'Failed to calculate delivery cost' }, { status: 500 });
  }
}
