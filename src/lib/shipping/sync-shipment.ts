import Order from '@/models/Order';
import User from '@/models/User';
import type { ShipmentRowLike, ShipmentStatus } from './types';
import { mailAsync, emailCustomerShipmentUpdate } from '@/lib/transactional-email';

const ACTIVE: ShipmentStatus[] = [
  'pending',
  'created',
  'pickup_scheduled',
  'in_transit',
  'out_for_delivery',
];

export async function applyShipmentStatusUpdate(params: {
  awb?: string;
  providerOrderId?: string;
  status: ShipmentStatus;
  activity?: string;
  location?: string;
  time?: Date;
  raw?: Record<string, unknown>;
}) {
  const query: Record<string, unknown> = {};
  if (params.awb) {
    query.$or = [
      { 'deliveryDetails.shipments.awb': params.awb },
      { 'deliveryDetails.vendorShipments.awbCode': params.awb },
      { 'deliveryDetails.awbCode': params.awb },
    ];
  } else if (params.providerOrderId) {
    query.$or = [
      { 'deliveryDetails.shipments.providerOrderId': params.providerOrderId },
      { 'deliveryDetails.vendorShipments.shiprocketOrderId': params.providerOrderId },
      { 'deliveryDetails.shiprocketOrderId': params.providerOrderId },
    ];
  } else {
    return { updated: false, reason: 'missing identifier' };
  }

  const order = await Order.findOne(query);
  if (!order) return { updated: false, reason: 'order not found' };

  const event = {
    status: params.status,
    activity: params.activity,
    location: params.location,
    time: params.time || new Date(),
    raw: params.raw,
  };

  let touched = false;
  let previousStatus: string | undefined;
  let shipmentAwb = params.awb;
  let courierName: string | undefined;

  for (const shipment of order.deliveryDetails.shipments || []) {
    const match =
      (params.awb && shipment.awb === params.awb) ||
      (params.providerOrderId && shipment.providerOrderId === params.providerOrderId);
    if (!match) continue;
    if (previousStatus == null) previousStatus = shipment.status;
    if (!shipmentAwb && shipment.awb) shipmentAwb = shipment.awb;
    if (!courierName && shipment.courierName) courierName = shipment.courierName;
    shipment.status = params.status;
    shipment.updatedAt = new Date();
    if (!shipment.events) shipment.events = [];
    shipment.events.push(event);
    if (params.awb && !shipment.awb) shipment.awb = params.awb;
    touched = true;
  }

  for (const shipment of order.deliveryDetails.vendorShipments || []) {
    const match =
      (params.awb && shipment.awbCode === params.awb) ||
      (params.providerOrderId && shipment.shiprocketOrderId === params.providerOrderId);
    if (!match) continue;
    if (previousStatus == null) previousStatus = shipment.status;
    if (!shipmentAwb && shipment.awbCode) shipmentAwb = shipment.awbCode;
    if (!courierName && shipment.courierName) courierName = shipment.courierName;
    shipment.status = params.status;
    shipment.updatedAt = new Date();
    if (params.status === 'delivered') shipment.shiprocketStatus = 'delivered';
    else if (params.status === 'failed' || params.status === 'cancelled') {
      shipment.shiprocketStatus = 'failed';
    } else if (params.status === 'in_transit' || params.status === 'out_for_delivery') {
      shipment.shiprocketStatus = 'shipped';
    }
    if (!shipment.events) shipment.events = [];
    shipment.events.push(event);
    if (params.awb && !shipment.awbCode) shipment.awbCode = params.awb;
    touched = true;
  }

  if (!touched) return { updated: false, reason: 'shipment not matched' };

  const allShipments: ShipmentRowLike[] =
    (order.deliveryDetails.shipments && order.deliveryDetails.shipments.length > 0
      ? order.deliveryDetails.shipments
      : order.deliveryDetails.vendorShipments) || [];

  const allDelivered =
    allShipments.length > 0 && allShipments.every((s: ShipmentRowLike) => s.status === 'delivered');
  const anyActive = allShipments.some((s: ShipmentRowLike) =>
    ACTIVE.includes((s.status || 'pending') as ShipmentStatus)
  );
  const allCancelled =
    allShipments.length > 0 &&
    allShipments.every(
      (s: ShipmentRowLike) => s.status === 'cancelled' || s.status === 'rto' || s.status === 'failed'
    );

  if (allDelivered && order.status !== 'delivered') {
    order.status = 'delivered';
    order.deliveryDetails.actualDeliveryDate = new Date();
    order.deliveryDetails.shiprocketStatus = 'delivered';
    order.statusHistory.push({
      status: 'delivered',
      comment: params.activity || 'Marked delivered by carrier webhook',
      updatedBy: 'shipping-webhook',
      timestamp: new Date(),
    });
  } else if (
    !allDelivered &&
    anyActive &&
    (order.status === 'confirmed' || order.status === 'processing')
  ) {
    order.status = 'shipped';
    order.deliveryDetails.shiprocketStatus = 'shipped';
    order.statusHistory.push({
      status: 'shipped',
      comment: params.activity || 'In transit (carrier update)',
      updatedBy: 'shipping-webhook',
      timestamp: new Date(),
    });
  } else if (allCancelled && order.status !== 'cancelled' && order.status !== 'returned') {
    if (params.status === 'rto') {
      order.status = 'returned';
      order.statusHistory.push({
        status: 'returned',
        comment: params.activity || 'RTO from carrier',
        updatedBy: 'shipping-webhook',
        timestamp: new Date(),
      });
    }
  }

  await order.save();

  const notifyAlways = new Set<ShipmentStatus>([
    'delivered',
    'out_for_delivery',
    'rto',
    'cancelled',
  ]);
  const shouldEmail =
    previousStatus != null &&
    previousStatus !== params.status &&
    (notifyAlways.has(params.status) ||
      (params.status === 'in_transit' &&
        (previousStatus === 'created' || previousStatus === 'pickup_scheduled')));

  if (shouldEmail) {
    const orderId = order.orderId;
    const userId = order.userId;
    const customerName = order.shippingAddress?.fullName;
    mailAsync(async () => {
      const user = await User.findById(userId).select('email name');
      if (!user?.email) return;
      await emailCustomerShipmentUpdate({
        to: user.email,
        name: user.name || customerName,
        orderId,
        status: params.status,
        awb: shipmentAwb,
        courierName,
      });
    });
  }

  return { updated: true, orderId: order.orderId, status: order.status };
}
