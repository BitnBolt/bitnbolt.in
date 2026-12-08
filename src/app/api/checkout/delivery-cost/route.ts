import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import type { Session } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import User from '@/models/User';
import Product from '@/models/Products';
import Vendor from '@/models/Vendor';
import { getShiprocketDeliveryCost } from '@/lib/shiprocket';
import { gramsToKg } from '@/lib/shipping-weight';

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
      return NextResponse.json(
        { message: 'Delivery pincode is required' },
        { status: 400 }
      );
    }

    await connectDB();

    const vendorItems = new Map<string, CartLine[]>();

    if (session?.user?.id) {
      const user = await User.findById(session.user.id).populate({
        path: 'cart',
        model: Product,
        select: 'name finalPrice vendorId shippingInfo.weight',
      });

      if (!user || !user.cart || user.cart.length === 0) {
        return NextResponse.json({ message: 'Cart is empty' }, { status: 400 });
      }

      const quantityMap = new Map<string, number>();
      const productById = new Map<string, CartLine>();

      for (const product of user.cart as Array<{
        _id: string;
        name: string;
        finalPrice: number;
        vendorId: string;
        shippingInfo?: { weight?: number };
      }>) {
        const id = String(product._id);
        quantityMap.set(id, (quantityMap.get(id) || 0) + 1);
        if (!productById.has(id)) {
          productById.set(id, {
            _id: id,
            name: product.name,
            finalPrice: product.finalPrice,
            vendorId: String(product.vendorId),
            shippingInfo: product.shippingInfo,
            quantity: 1,
          });
        }
      }

      for (const [id, qty] of quantityMap) {
        const line = productById.get(id)!;
        line.quantity = qty;
        const vendorId = line.vendorId;
        if (!vendorItems.has(vendorId)) vendorItems.set(vendorId, []);
        vendorItems.get(vendorId)!.push(line);
      }
    } else {
      const rawItems = Array.isArray(guestItems) ? guestItems : [];
      if (rawItems.length === 0) {
        return NextResponse.json({ message: 'Cart is empty' }, { status: 400 });
      }

      const quantityMap = new Map<string, number>();
      for (const entry of rawItems as Array<{ productId?: string; quantity?: number }>) {
        const key = String(entry.productId || '');
        if (!key) continue;
        quantityMap.set(key, (quantityMap.get(key) || 0) + Math.max(1, Number(entry.quantity) || 1));
      }

      const products = await Product.find({
        _id: { $in: [...quantityMap.keys()] },
        isPublished: true,
        isSuspended: false,
      }).select('name finalPrice vendorId shippingInfo.weight');

      if (products.length === 0) {
        return NextResponse.json({ message: 'Cart is empty' }, { status: 400 });
      }

      for (const product of products) {
        const vendorId = String(product.vendorId);
        if (!vendorItems.has(vendorId)) vendorItems.set(vendorId, []);
        vendorItems.get(vendorId)!.push({
          _id: String(product._id),
          name: product.name,
          finalPrice: product.finalPrice,
          vendorId,
          shippingInfo: product.shippingInfo,
          quantity: quantityMap.get(String(product._id)) || 1,
        });
      }
    }

    const vendorIds = [...vendorItems.keys()];
    const vendors = await Vendor.find({
      _id: { $in: vendorIds },
      'pickupAddress.postalCode': { $exists: true, $ne: null },
    }).select('_id pickupAddress.postalCode');

    let totalShippingCost = 0;
    const deliveryBreakdown: Array<Record<string, unknown>> = [];

    for (const vendor of vendors) {
      const items = vendorItems.get(String(vendor._id)) || [];
      const vendorTotal = items.reduce(
        (sum, item) => sum + item.finalPrice * item.quantity,
        0
      );
      const vendorWeight = items.reduce(
        (sum, item) => sum + gramsToKg(item.shippingInfo?.weight, item.quantity),
        0
      );

      try {
        const serviceabilityResponse = await getShiprocketDeliveryCost({
          pickupPostcode: vendor.pickupAddress.postalCode,
          deliveryPostcode: deliveryPincode,
          weight: Math.max(vendorWeight, 0.1),
          cod: paymentMethod === 'cod' ? 1 : 0,
          declaredValue: vendorTotal,
        });

        if (
          serviceabilityResponse.status === 200 &&
          serviceabilityResponse.data.available_courier_companies.length > 0
        ) {
          const availableCouriers = serviceabilityResponse.data.available_courier_companies
            .filter((courier) => (paymentMethod === 'cod' ? courier.cod === 1 : true))
            .filter((courier) => courier.blocked === 0);

          if (availableCouriers.length > 0) {
            let selectedCourier = availableCouriers.find(
              (courier) =>
                courier.courier_company_id ===
                serviceabilityResponse.data.recommended_courier_company_id
            );

            if (!selectedCourier) {
              selectedCourier = availableCouriers.sort((a, b) => a.rate - b.rate)[0];
            }

            if (selectedCourier) {
              totalShippingCost += selectedCourier.rate;
              deliveryBreakdown.push({
                vendorId: vendor._id,
                courierName: selectedCourier.courier_name,
                rate: selectedCourier.rate,
                estimatedDays: selectedCourier.estimated_delivery_days,
                codAvailable: selectedCourier.cod === 1,
                itemsCount: items.length,
                weightKg: Math.round(vendorWeight * 1000) / 1000,
                courierId: selectedCourier.courier_company_id,
                rating: selectedCourier.rating,
                deliveryPerformance: selectedCourier.delivery_performance,
                realtimeTracking: Number(selectedCourier.realtime_tracking),
                podAvailable: Number(selectedCourier.pod_available),
                etd: selectedCourier.etd,
                etdHours: selectedCourier.etd_hours,
                isRecommended:
                  selectedCourier.courier_company_id ===
                  serviceabilityResponse.data.recommended_courier_company_id,
                freightCharge: selectedCourier.freight_charge,
                codCharges: selectedCourier.cod_charges,
                coverageCharges: selectedCourier.coverage_charges,
                otherCharges: selectedCourier.other_charges,
              });
            }
          }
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
