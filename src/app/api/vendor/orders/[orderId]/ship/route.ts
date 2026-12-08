import { connectDB } from '@/lib/db';
import Order from '@/models/Order';
import Vendor from '@/models/Vendor';
import { extractVendorToken, verifyVendorToken } from '@/lib/vendor-jwt';
import { NextRequest, NextResponse } from 'next/server';
import {
  createDelhiveryShipment,
  createShiprocketShipment,
  getDefaultWarehouse,
  type DeliveryCostLike,
  type ShippingProvider,
  type ShipmentRowLike,
  type VendorWarehouse,
} from '@/lib/shipping';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ orderId: string }> }
) {
  try {
    const token = extractVendorToken(req);
    if (!token) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }

    const decoded = verifyVendorToken(token);
    if (!decoded) {
      return NextResponse.json({ message: 'Invalid token' }, { status: 401 });
    }

    const { orderId } = await params;
    const body = await req.json().catch(() => ({}));
    const warehouseId = body.warehouseId as string | undefined;

    await connectDB();

    const vendor = await Vendor.findOne({ email: decoded.email });
    if (!vendor) {
      return NextResponse.json({ message: 'Vendor not found' }, { status: 404 });
    }

    const order = await Order.findOne({ orderId })
      .populate('items.productId', 'name weight shippingInfo')
      .populate('userId', 'email');

    if (!order) {
      return NextResponse.json({ message: 'Order not found' }, { status: 404 });
    }

    const vendorItems = order.items.filter(
      (item: { vendorId: { toString(): string } | string }) =>
        String(item.vendorId) === String(vendor._id)
    );

    if (vendorItems.length === 0) {
      return NextResponse.json(
        { message: 'No items found for this vendor in this order' },
        { status: 404 }
      );
    }

    if (order.status !== 'confirmed' && order.status !== 'processing') {
      return NextResponse.json(
        { message: 'Order must be confirmed before creating shipment' },
        { status: 400 }
      );
    }

    const existing =
      order.deliveryDetails.shipments?.find(
        (s: ShipmentRowLike) => String(s.vendorId) === String(vendor._id)
      ) ||
      order.deliveryDetails.vendorShipments?.find(
        (s: ShipmentRowLike) => String(s.vendorId) === String(vendor._id)
      );

    if (existing) {
      return NextResponse.json(
        { message: 'Shipment already created for this vendor' },
        { status: 400 }
      );
    }

    const warehouse =
      (warehouseId &&
        (vendor.warehouses || []).find(
          (w: VendorWarehouse) => w._id?.toString() === warehouseId && w.isActive !== false
        )) ||
      getDefaultWarehouse(vendor);

    if (!warehouse) {
      return NextResponse.json(
        { message: 'Set a pickup warehouse before creating shipments' },
        { status: 400 }
      );
    }

    const cost = order.deliveryDetails.deliveryCosts?.find(
      (c: DeliveryCostLike) => String(c.vendorId) === String(vendor._id)
    );
    const provider = (body.provider || cost?.provider || 'shiprocket') as ShippingProvider;

    const subTotal = vendorItems.reduce(
      (sum: number, item: { finalPrice: number; quantity: number }) =>
        sum + item.finalPrice * item.quantity,
      0
    );
    const weightKg = vendorItems.reduce(
      (total: number, item: { productId: { shippingInfo?: { weight?: number } }; quantity: number }) => {
        const grams = item.productId?.shippingInfo?.weight || 500;
        return total + (grams * item.quantity) / 1000;
      },
      0
    );

    const whId = warehouse._id?.toString?.() || 'default';
    const pickupCode =
      warehouse.providers?.shiprocket?.pickupLocationCode || String(vendor._id);

    if (provider === 'delhivery') {
      const warehouseName =
        warehouse.providers?.delhivery?.warehouseName ||
        `BNB-${warehouse.postalCode}-${String(vendor._id).slice(-6)}`;

      const result = await createDelhiveryShipment({
        orderId: `${order.orderId}-${String(vendor._id).slice(-6)}`,
        consigneeName: order.shippingAddress.fullName,
        phone: order.shippingAddress.phoneNumber,
        address: [order.shippingAddress.addressLine1, order.shippingAddress.addressLine2]
          .filter(Boolean)
          .join(', '),
        city: order.shippingAddress.city,
        state: order.shippingAddress.state,
        pincode: order.shippingAddress.pincode,
        paymentMode: order.paymentDetails.method === 'cod' ? 'COD' : 'Prepaid',
        amount: subTotal,
        weightGrams: Math.max(100, Math.round(weightKg * 1000)),
        warehouseName,
        productsDesc: vendorItems
          .map((i: { productId: { name?: string } }) => i.productId?.name || 'Item')
          .join(', ')
          .slice(0, 100),
        quantity: vendorItems.reduce(
          (s: number, i: { quantity: number }) => s + i.quantity,
          0
        ),
      });

      const shipmentDoc = {
        vendorId: vendor._id,
        warehouseId: whId,
        provider: 'delhivery' as const,
        providerOrderId: `${order.orderId}-${String(vendor._id).slice(-6)}`,
        providerShipmentId: result.waybill,
        awb: result.waybill,
        courierName: 'Delhivery',
        courierId: String(cost?.courierId || 'delhivery-surface'),
        status: result.waybill ? ('created' as const) : ('failed' as const),
        documents: result.packingSlip ? { label: result.packingSlip } : undefined,
        providerResponse: result.raw,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      if (!order.deliveryDetails.shipments) order.deliveryDetails.shipments = [];
      order.deliveryDetails.shipments.push(shipmentDoc);

      if (!order.deliveryDetails.vendorShipments) order.deliveryDetails.vendorShipments = [];
      order.deliveryDetails.vendorShipments.push({
        vendorId: vendor._id,
        warehouseId: whId,
        provider: 'delhivery',
        shiprocketOrderId: shipmentDoc.providerOrderId,
        shiprocketShipmentId: result.waybill,
        awbCode: result.waybill,
        courierName: 'Delhivery',
        courierCompanyId: shipmentDoc.courierId,
        shiprocketStatus: 'created',
        status: 'created',
        shiprocketResponse: result.raw,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      if (!order.deliveryDetails.awbCode && result.waybill) {
        order.deliveryDetails.awbCode = result.waybill;
        order.deliveryDetails.provider = 'delhivery';
        order.deliveryDetails.courierName = 'Delhivery';
        order.deliveryDetails.shiprocketStatus = 'created';
      }
    } else {
      const shipmentData = {
        order_id: `${order.orderId}-V${String(vendor._id).slice(-6)}`,
        order_date:
          order.createdAt.toISOString().split('T')[0] +
          ' ' +
          order.createdAt.toTimeString().split(' ')[0].substring(0, 5),
        pickup_location: pickupCode,
        comment: `Vendor: ${vendor.shopName || vendor.seller_name}`,
        billing_customer_name:
          order.billingAddress.fullName.split(' ')[0] || order.billingAddress.fullName,
        billing_last_name: order.billingAddress.fullName.split(' ').slice(1).join(' ') || '',
        billing_address: order.billingAddress.addressLine1,
        billing_address_2: order.billingAddress.addressLine2 || '',
        billing_city: order.billingAddress.city,
        billing_pincode: parseInt(order.billingAddress.pincode, 10) || 110001,
        billing_state: order.billingAddress.state,
        billing_country: 'India',
        billing_email: (order.userId as { email?: string })?.email || '',
        billing_phone:
          parseInt(order.billingAddress.phoneNumber.replace(/\D/g, ''), 10) || 9999999999,
        shipping_is_billing: true,
        shipping_customer_name: '',
        shipping_last_name: '',
        shipping_address: '',
        shipping_address_2: '',
        shipping_city: '',
        shipping_pincode: '',
        shipping_country: '',
        shipping_state: '',
        shipping_email: '',
        shipping_phone: '',
        order_items: vendorItems.map(
          (item: {
            productId: { name: string; _id: string };
            quantity: number;
            finalPrice: number;
            discount?: string;
            sku?: string;
            variantId?: string;
          }) => ({
            name: item.productId.name,
            sku: item.sku || String(item.variantId || item.productId._id),
            units: item.quantity,
            selling_price: item.finalPrice,
            discount: item.discount || '',
            tax: '',
            hsn: 441122,
          })
        ),
        payment_method: order.paymentDetails.method === 'cod' ? 'COD' : 'Prepaid',
        shipping_charges: 0,
        giftwrap_charges: 0,
        transaction_charges: 0,
        total_discount: 0,
        sub_total: subTotal,
        length: 10,
        breadth: 15,
        height: 20,
        weight: Math.max(0.1, weightKg),
      };

      const shipmentResult = await createShiprocketShipment(shipmentData);

      const shipmentDoc = {
        vendorId: vendor._id,
        warehouseId: whId,
        provider: 'shiprocket' as const,
        providerOrderId: String(shipmentResult.order_id),
        providerShipmentId: String(shipmentResult.shipment_id),
        courierName: cost?.courierName,
        courierId: cost?.courierId != null ? String(cost.courierId) : undefined,
        status: 'created' as const,
        providerResponse: shipmentResult as unknown as Record<string, unknown>,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      if (!order.deliveryDetails.shipments) order.deliveryDetails.shipments = [];
      order.deliveryDetails.shipments.push(shipmentDoc);

      if (!order.deliveryDetails.vendorShipments) order.deliveryDetails.vendorShipments = [];
      order.deliveryDetails.vendorShipments.push({
        vendorId: vendor._id,
        warehouseId: whId,
        provider: 'shiprocket',
        shiprocketOrderId: String(shipmentResult.order_id),
        shiprocketShipmentId: String(shipmentResult.shipment_id),
        courierName: cost?.courierName,
        courierCompanyId: cost?.courierId != null ? String(cost.courierId) : undefined,
        shiprocketStatus: 'created',
        status: 'created',
        shiprocketResponse: shipmentResult as unknown as Record<string, unknown>,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      if (!order.deliveryDetails.shiprocketOrderId) {
        order.deliveryDetails.shiprocketOrderId = String(shipmentResult.order_id);
        order.deliveryDetails.shiprocketShipmentId = String(shipmentResult.shipment_id);
        order.deliveryDetails.provider = 'shiprocket';
        order.deliveryDetails.shiprocketStatus = 'created';
      }
    }

    if (order.status === 'confirmed') {
      order.status = 'processing';
      order.statusHistory.push({
        status: 'processing',
        comment: `Shipment created via ${provider} by ${vendor.shopName || vendor.seller_name}`,
        updatedBy: vendor.shopName || vendor.seller_name,
        timestamp: new Date(),
      });
    }

    await order.save();

    const created =
      order.deliveryDetails.shipments?.[order.deliveryDetails.shipments.length - 1] ||
      order.deliveryDetails.vendorShipments?.[order.deliveryDetails.vendorShipments.length - 1];

    return NextResponse.json({
      success: true,
      message: 'Shipment created successfully',
      provider,
      shipment: created,
      shipmentId:
        (created as { providerShipmentId?: string; shiprocketShipmentId?: string })
          ?.providerShipmentId ||
        (created as { shiprocketShipmentId?: string })?.shiprocketShipmentId,
      orderId:
        (created as { providerOrderId?: string; shiprocketOrderId?: string })?.providerOrderId ||
        (created as { shiprocketOrderId?: string })?.shiprocketOrderId,
      checkoutCourierId: cost?.courierId,
    });
  } catch (error) {
    console.error('Create shipment error:', error);
    return NextResponse.json(
      {
        message: 'Failed to create shipment',
        error: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    );
  }
}
