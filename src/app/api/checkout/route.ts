import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import type { Session } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import User from '@/models/User';
import Product from '@/models/Products';
import Order from '@/models/Order';
import Vendor from '@/models/Vendor';
import { getAppBaseUrl, getCashfreeClient, getCashfreeMode } from '@/lib/cashfree';
import { getPlatformSettings } from '@/lib/platform-settings';
import { notifyAsync, reportSystemErrorAsync } from '@/lib/telegram-notify';
import { mailAsync, emailCustomerOrderPlaced, emailVendorNewOrder } from '@/lib/transactional-email';
import Coupon, { computeCouponDiscount } from '@/models/Coupon';
import bcrypt from 'bcryptjs';
import { gramsToKg } from '@/lib/shipping-weight';
import { getDefaultWarehouse, pickBestQuote, quoteShipping } from '@/lib/shipping';
import { normalizeCartRaw, cartLineKey } from '@/lib/cart-lines';
import {
  adjustProductStock,
  findVariant,
  resolveLinePricing,
  resolveLineStock,
} from '@/lib/product-variants';
import crypto from 'crypto';

function attrsRecord(attributes: unknown): Record<string, string> {
  if (!attributes) return {};
  if (attributes instanceof Map) return Object.fromEntries(attributes.entries());
  return Object.fromEntries(
    Object.entries(attributes as Record<string, string>).map(([k, v]) => [String(k), String(v)])
  );
}

export async function POST(req: Request) {
  try {
    const session = (await getServerSession(authOptions)) as Session | null;

    const body = await req.json();
    const { 
      shippingAddress, 
      billingAddress, 
      paymentMethod,
      useSameAddress = true,
      couponCode,
      guestEmail,
      guestItems,
    } = body;

    // Validate required fields
    if (!shippingAddress || !paymentMethod) {
      return NextResponse.json({ 
        message: 'Shipping address and payment method are required' 
      }, { status: 400 });
    }

    const platform = await getPlatformSettings();
    if (platform.maintenanceMode) {
      return NextResponse.json(
        {
          message:
            platform.maintenanceMessage ||
            'Store is under maintenance. Checkout is temporarily unavailable.',
        },
        { status: 503 }
      );
    }
    if (paymentMethod === 'online' && !platform.onlinePaymentEnabled) {
      return NextResponse.json(
        { message: 'Online payment is currently disabled' },
        { status: 400 }
      );
    }
    if (paymentMethod === 'cod' && !platform.codEnabled) {
      return NextResponse.json(
        { message: 'Cash on delivery is currently disabled' },
        { status: 400 }
      );
    }
    if (!session?.user?.id && !platform.guestCheckoutEnabled) {
      return NextResponse.json(
        { message: 'Please sign in to checkout' },
        { status: 401 }
      );
    }

    const normalizePhone = (value: unknown) =>
      String(value || '').replace(/\D/g, '').slice(-10);

    const shippingPhone = normalizePhone(shippingAddress.phoneNumber);
    if (shippingPhone.length !== 10) {
      return NextResponse.json({
        message: 'A valid 10-digit phone number is required for delivery',
      }, { status: 400 });
    }
    shippingAddress.phoneNumber = shippingPhone;

    const effectiveBilling = useSameAddress ? shippingAddress : billingAddress;
    if (!effectiveBilling) {
      return NextResponse.json({
        message: 'Billing address is required',
      }, { status: 400 });
    }
    const billingPhone = normalizePhone(effectiveBilling.phoneNumber);
    if (billingPhone.length !== 10) {
      return NextResponse.json({
        message: 'A valid 10-digit billing phone number is required',
      }, { status: 400 });
    }
    effectiveBilling.phoneNumber = billingPhone;

    await connectDB();

    type OrderItemEntry = {
      orderItem: {
        productId: string;
        vendorId: string;
        quantity: number;
        basePrice: number;
        profitMargin: number;
        discount: number;
        finalPrice: number;
        variantId?: string;
        sku?: string;
        variantAttributes?: Record<string, string>;
      };
      productMeta: {
        name: string;
        stock: number;
      };
    };

    const isGuestCheckout = !session?.user?.id;
    let user = session?.user?.id
      ? await User.findById(session.user.id).select('cart phoneNumber email name')
      : null;
    let guestAccessToken: string | undefined;

    const orderItemMap = new Map<string, OrderItemEntry>();
    const weightByProductId = new Map<string, number>();

    const buildFromLines = async (
      lines: Array<{ productId: string; variantId?: string; quantity: number }>,
      requirePublished: boolean
    ) => {
      if (lines.length === 0) {
        return NextResponse.json({ message: 'Cart is empty' }, { status: 400 });
      }

      const productIds = [...new Set(lines.map((l) => l.productId))];
      const filter: Record<string, unknown> = { _id: { $in: productIds } };
      if (requirePublished) {
        filter.isPublished = true;
        filter.isSuspended = false;
      }
      const products = await Product.find(filter).select(
        'name slug images finalPrice basePrice profitMargin discount vendorId stock shippingInfo.weight variants options'
      );
      const byId = new Map(products.map((p) => [String(p._id), p]));

      for (const line of lines) {
        const product = byId.get(line.productId);
        if (!product) {
          return NextResponse.json(
            { message: 'One or more cart products are unavailable' },
            { status: 400 }
          );
        }

        const hasVariants = Array.isArray(product.variants) && product.variants.length > 0;
        if (hasVariants && !line.variantId) {
          return NextResponse.json(
            { message: `Please select a variant for ${product.name}` },
            { status: 400 }
          );
        }

        const variant = findVariant(product, line.variantId);
        if (hasVariants && !variant) {
          return NextResponse.json(
            { message: `Invalid variant for ${product.name}` },
            { status: 400 }
          );
        }

        const available = resolveLineStock(product, line.variantId);
        if (available < line.quantity) {
          return NextResponse.json(
            {
              message: `Insufficient stock for ${product.name}. Available: ${available}`,
            },
            { status: 400 }
          );
        }

        const pricing = resolveLinePricing(product, line.variantId);
        const key = cartLineKey(line.productId, line.variantId);
        weightByProductId.set(line.productId, Number(product.shippingInfo?.weight) || 0);
        orderItemMap.set(key, {
          orderItem: {
            productId: String(product._id),
            vendorId: String(product.vendorId),
            quantity: line.quantity,
            basePrice: pricing.basePrice,
            profitMargin: pricing.profitMargin,
            discount: pricing.discount,
            finalPrice: pricing.finalPrice,
            ...(line.variantId
              ? {
                  variantId: line.variantId,
                  sku: variant?.sku ? String(variant.sku) : undefined,
                  variantAttributes: attrsRecord(variant?.attributes),
                }
              : {}),
          },
          productMeta: {
            name: product.name,
            stock: available,
          },
        });
      }
      return null;
    };

    if (user) {
      const lines = normalizeCartRaw(user.cart);
      if (lines.length === 0) {
        return NextResponse.json({ message: 'Cart is empty' }, { status: 400 });
      }

      if (!user.phoneNumber || String(user.phoneNumber).replace(/\D/g, '').slice(-10) !== shippingPhone) {
        await User.updateOne({ _id: user._id }, { $set: { phoneNumber: shippingPhone } });
        user.phoneNumber = shippingPhone;
      }

      const err = await buildFromLines(lines, false);
      if (err) return err;
    } else {
      const email =
        typeof guestEmail === 'string' ? guestEmail.trim().toLowerCase() : '';
      if (!email || !email.includes('@')) {
        return NextResponse.json(
          { message: 'Email is required for guest checkout' },
          { status: 400 }
        );
      }

      const rawItems = Array.isArray(guestItems) ? guestItems : [];
      const lines = normalizeCartRaw(
        rawItems.map((entry: { productId?: string; variantId?: string; quantity?: number }) => ({
          productId: entry.productId,
          variantId: entry.variantId,
          quantity: entry.quantity,
        }))
      );

      const err = await buildFromLines(lines, true);
      if (err) return err;

      user = await User.findOne({ email });
      if (!user) {
        const hashed = await bcrypt.hash(`guest-${Date.now()}-${Math.random()}`, 10);
        user = await User.create({
          name: shippingAddress.fullName || 'Guest',
          email,
          password: hashed,
          phoneNumber: shippingPhone,
          emailVerified: false,
          cart: [],
        });
      } else if (
        !user.phoneNumber ||
        String(user.phoneNumber).replace(/\D/g, '').slice(-10) !== shippingPhone
      ) {
        await User.updateOne({ _id: user._id }, { $set: { phoneNumber: shippingPhone } });
        user.phoneNumber = shippingPhone;
      }

      guestAccessToken = crypto.randomBytes(24).toString('hex');
    }

    const items = Array.from(orderItemMap.values()).map((entry) => entry.orderItem);

    if (!user) {
      return NextResponse.json({ message: 'Unable to resolve customer account' }, { status: 500 });
    }

    // Calculate order summary
    const itemsTotal = items.reduce((sum, item) => sum + (item.finalPrice * item.quantity), 0);
    
    // Calculate delivery costs using Shiprocket
    let totalShippingCharge = 0;
    const deliveryDetails: Array<{
      vendorId: string;
      provider?: string;
      courierName: string;
      rate: number;
      estimatedDays?: string | number;
      courierId: number | string;
      itemsCount: number;
      codAvailable?: boolean;
      rating?: number;
      deliveryPerformance?: number;
      realtimeTracking?: number;
      podAvailable?: number;
      etd?: string;
      etdHours?: number;
      isRecommended?: boolean;
      freightCharge?: number;
      codCharges?: number;
      coverageCharges?: number;
      otherCharges?: number;
    }> = [];
    
    try {
      const vendorIds = [...new Set(items.map((item) => String(item.vendorId)))];
      const vendors = await Vendor.find({ _id: { $in: vendorIds } }).select(
        '_id pickupAddress warehouses shiprocketPickupId'
      );

      for (const vendor of vendors) {
        const warehouse = getDefaultWarehouse(vendor);
        if (!warehouse?.postalCode) continue;

        const vendorItems = items.filter((item) => String(item.vendorId) === String(vendor._id));
        const vendorTotal = vendorItems.reduce(
          (sum, item) => sum + item.finalPrice * item.quantity,
          0
        );
        const vendorWeight = vendorItems.reduce(
          (sum, item) =>
            sum + gramsToKg(weightByProductId.get(String(item.productId)), item.quantity),
          0
        );

        try {
          const quotes = await quoteShipping({
            pickupPostcode: warehouse.postalCode,
            deliveryPostcode: shippingAddress.pincode,
            weightKg: Math.max(vendorWeight, 0.1),
            cod: paymentMethod === 'cod',
            declaredValue: vendorTotal,
          });
          const selected = pickBestQuote(quotes);

          if (selected) {
            totalShippingCharge += selected.rate;
            deliveryDetails.push({
              vendorId: vendor._id,
              provider: selected.provider,
              courierName: selected.courierName,
              rate: selected.rate,
              estimatedDays: selected.estimatedDays,
              courierId: selected.courierId,
              itemsCount: vendorItems.length,
              codAvailable: selected.codAvailable,
              rating: Number(selected.meta?.rating) || 0,
              deliveryPerformance: Number(selected.meta?.deliveryPerformance) || 0,
              realtimeTracking: Number(selected.meta?.realtimeTracking) || 0,
              podAvailable: Number(selected.meta?.podAvailable) || 0,
              etd: selected.etd,
              isRecommended: Boolean(selected.isRecommended),
              freightCharge: selected.freightCharge,
              codCharges: selected.codCharges,
              coverageCharges: 0,
              otherCharges: 0,
            });
          } else {
            totalShippingCharge += 20;
          }
        } catch (error) {
          console.error(`Failed to get shipping cost for vendor ${vendor._id}:`, error);
          totalShippingCharge += 20;
        }
      }
    } catch (error) {
      console.error('Error calculating delivery costs:', error);
      totalShippingCharge = 20;
    }

    const shippingCharge = totalShippingCharge;
    const tax = Math.round(itemsTotal * 0.18 * 100) / 100; // 18% GST

    let discountAmount = 0;
    let appliedCouponCode: string | undefined;
    const requestedCode =
      typeof couponCode === 'string' ? couponCode.trim().toUpperCase() : '';
    if (requestedCode) {
      const coupon = await Coupon.findOne({ code: requestedCode, isActive: true });
      if (!coupon) {
        return NextResponse.json({ message: 'Invalid coupon code' }, { status: 400 });
      }
      if (coupon.expiresAt && coupon.expiresAt.getTime() < Date.now()) {
        return NextResponse.json({ message: 'This coupon has expired' }, { status: 400 });
      }
      if (coupon.usageLimit != null && coupon.usedCount >= coupon.usageLimit) {
        return NextResponse.json({ message: 'This coupon has reached its usage limit' }, { status: 400 });
      }
      if (itemsTotal < coupon.minOrderAmount) {
        return NextResponse.json(
          { message: `Minimum order amount is ₹${coupon.minOrderAmount}` },
          { status: 400 }
        );
      }
      discountAmount = computeCouponDiscount(coupon, itemsTotal);
      appliedCouponCode = coupon.code;
      coupon.usedCount += 1;
      await coupon.save();
    }

    const totalAmount = Math.max(0, itemsTotal + shippingCharge + tax - discountAmount);

    // Generate order ID
    const orderId = `BB-${new Date().getFullYear()}-${String(Date.now()).slice(-6)}`;

    // Create order
    const order = new Order({
      orderId,
      userId: user._id,
      items,
      shippingAddress,
      billingAddress: useSameAddress ? shippingAddress : effectiveBilling,
      paymentDetails: {
        method: paymentMethod,
        status: paymentMethod === 'cod' ? 'pending' : 'pending',
      },
      orderSummary: {
        itemsTotal,
        shippingCharge,
        tax,
        discount: discountAmount,
        couponCode: appliedCouponCode,
        totalAmount,
      },
      deliveryDetails: {
        provider: deliveryDetails[0]?.provider || 'shiprocket',
        deliveryCosts: deliveryDetails,
        totalShippingCost: shippingCharge,
        shiprocketStatus: 'pending',
      },
      status: 'pending',
      statusHistory: [{
        status: 'pending',
        comment: isGuestCheckout ? 'Order placed (guest checkout)' : 'Order placed',
        timestamp: new Date(),
      }],
      ...(guestAccessToken ? { guestAccessToken } : {}),
    });

    await order.save();

    const restoreStock = async () => {
      for (const item of items) {
        await adjustProductStock(Product, item, 'restore');
      }
    };

    const cancelPendingOrder = async (comment: string) => {
      try {
        await restoreStock();
      } catch (stockError) {
        console.error('Failed to restore stock after payment init failure:', stockError);
      }
      order.status = 'cancelled';
      order.paymentDetails.status = 'failed';
      order.statusHistory.push({
        status: 'cancelled',
        comment,
        timestamp: new Date(),
      });
      await order.save();
    };

    // Decrease stock for all products / variants in the order
    try {
      for (const item of items) {
        await adjustProductStock(Product, item, 'reserve');
      }
    } catch (stockError) {
      console.error('Failed to update stock:', stockError);
      order.status = 'cancelled';
      order.paymentDetails.status = 'failed';
      order.statusHistory.push({
        status: 'cancelled',
        comment: 'Order cancelled — failed to reserve stock',
        timestamp: new Date(),
      });
      await order.save();
      return NextResponse.json({
        message: 'Failed to reserve stock for this order. Please try again.',
      }, { status: 500 });
    }

    // If online payment, create Cashfree order
    if (paymentMethod === 'online') {
      try {
        const cashfree = await getCashfreeClient();
        const cashfreeMode = await getCashfreeMode();

        const cfOrderResponse = await cashfree.PGCreateOrder({
          order_id: orderId,
          order_amount: Number(totalAmount.toFixed(2)),
          order_currency: 'INR',
          customer_details: {
            customer_id: String(user._id),
            customer_phone: shippingPhone,
            customer_name: shippingAddress.fullName || user.name || undefined,
            customer_email: user.email || undefined,
          },
          order_meta: {
            return_url: guestAccessToken
              ? `${getAppBaseUrl()}/orders/${orderId}?payment=return&guestToken=${guestAccessToken}`
              : `${getAppBaseUrl()}/orders/${orderId}?payment=return`,
            notify_url: `${getAppBaseUrl()}/api/payment/webhook/cashfree`,
          },
          order_note: `BitnBolt order ${orderId}`,
        });

        const cfOrder = cfOrderResponse.data;
        const paymentSessionId = cfOrder.payment_session_id;

        if (!paymentSessionId) {
          await cancelPendingOrder('Payment session missing — stock restored');
          return NextResponse.json({
            message: 'Failed to create payment session',
          }, { status: 500 });
        }

        order.paymentDetails.cashfreeOrderId = cfOrder.order_id || orderId;
        order.paymentDetails.cashfreePaymentSessionId = paymentSessionId;
        order.paymentDetails.gatewayResponse = cfOrder as unknown as Record<string, unknown>;
        await order.save();

        const customerLabel =
          session?.user?.email || user.email || (typeof guestEmail === 'string' ? guestEmail : '') || String(user._id);

        notifyAsync({
          domain: 'orders',
          event: 'order.created',
          title: 'Online order awaiting payment',
          body: `Order ${order.orderId} · ₹${totalAmount} · ${customerLabel}`,
          severity: 'info',
          meta: {
            orderId: order.orderId,
            totalAmount,
            paymentMethod: 'online',
            userId: String(user._id),
            guest: isGuestCheckout,
          },
        });

        if (user.email) {
          mailAsync(() =>
            emailCustomerOrderPlaced({
              to: user.email,
              name: user.name || shippingAddress.fullName,
              orderId: order.orderId,
              totalAmount,
              paymentMethod: 'online',
              isGuest: isGuestCheckout,
            })
          );
        }

        return NextResponse.json({
          success: true,
          orderId: order.orderId,
          guestAccessToken: guestAccessToken || undefined,
          cashfreeOrder: {
            orderId: cfOrder.order_id || orderId,
            paymentSessionId,
            orderAmount: cfOrder.order_amount,
            orderCurrency: cfOrder.order_currency || 'INR',
            mode: cashfreeMode,
          },
          totalAmount,
        });
      } catch (paymentError: unknown) {
        console.error('Cashfree order creation failed:', paymentError);
        const message =
          (paymentError as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          (paymentError as Error)?.message ||
          'Failed to initialise online payment';
        await cancelPendingOrder(`Cashfree init failed — stock restored: ${message}`);
        reportSystemErrorAsync({
          event: 'api.checkout.cashfree',
          title: 'Cashfree order creation failed',
          body: message,
          meta: { orderId },
        });
        return NextResponse.json({ message }, { status: 500 });
      }
    }

    // For COD orders, clear cart and return success
    await User.updateOne({ _id: user._id }, { $set: { cart: [] } });

    const customerLabel =
      session?.user?.email || user.email || (typeof guestEmail === 'string' ? guestEmail : '') || String(user._id);

    notifyAsync({
      domain: 'orders',
      event: 'order.placed',
      title: 'New COD order',
      body: `Order ${order.orderId} · ₹${totalAmount} · ${customerLabel}`,
      severity: 'info',
      meta: {
        orderId: order.orderId,
        totalAmount,
        paymentMethod: 'cod',
        userId: String(user._id),
        guest: isGuestCheckout,
      },
    });

    if (user.email) {
      mailAsync(() =>
        emailCustomerOrderPlaced({
          to: user.email,
          name: user.name || shippingAddress.fullName,
          orderId: order.orderId,
          totalAmount,
          paymentMethod: 'cod',
          isGuest: isGuestCheckout,
        })
      );
    }

    mailAsync(async () => {
      const vendorIds = [...new Set(items.map((item) => String(item.vendorId)))];
      const vendors = await Vendor.find({ _id: { $in: vendorIds } }).select(
        'email seller_name shopName'
      );
      await Promise.all(
        vendors.map((vendor) => {
          if (!vendor.email) return Promise.resolve();
          const vendorItems = items.filter(
            (item) => String(item.vendorId) === String(vendor._id)
          );
          const amount = vendorItems.reduce(
            (sum, item) => sum + item.finalPrice * item.quantity,
            0
          );
          return emailVendorNewOrder({
            to: vendor.email,
            name: vendor.seller_name || vendor.shopName,
            orderId: order.orderId,
            itemCount: vendorItems.length,
            amount,
          });
        })
      );
    });

    return NextResponse.json({
      success: true,
      orderId: order.orderId,
      guestAccessToken: guestAccessToken || undefined,
      totalAmount,
      message: 'Order placed successfully',
    });

  } catch (error) {
    console.error('Checkout error:', error);
    reportSystemErrorAsync({
      event: 'api.checkout',
      title: 'Checkout failed',
      body: error instanceof Error ? error.message : 'Unknown error',
    });
    return NextResponse.json({ 
      message: 'Failed to process checkout' 
    }, { status: 500 });
  }
}

