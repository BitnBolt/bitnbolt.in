'use client'
import { useState, useEffect, useCallback } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { useParams } from 'next/navigation';
import Image from 'next/image';
// import Header from '../../components/Header';
// import Footer from '../../components/Footer';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import AuthPageShell from '@/components/skeletons/AuthPageShell';
import OrderDetailSkeleton from '@/components/skeletons/OrderDetailSkeleton';
import { PAGE_TOP } from '@/lib/layout';
import { getGuestOrderToken, saveGuestOrderToken } from '@/lib/guest-order-access';

type OrderItem = {
  productId: {
    _id: string;
    name: string;
    images: string[];
    slug: string;
    description: string;
  } | null;
  vendorId: {
    _id: string;
    shopName?: string;
    businessName?: string;
    seller_name?: string;
    email: string;
    phone: string;
  } | null;
  quantity: number;
  basePrice: number;
  profitMargin: number;
  discount: number;
  finalPrice: number;
};

type Order = {
  _id: string;
  orderId: string;
  items: OrderItem[];
  shippingAddress: {
    fullName: string;
    phoneNumber: string;
    addressLine1: string;
    addressLine2?: string;
    city: string;
    state: string;
    pincode: string;
    landmark?: string;
  };
  billingAddress: {
    fullName: string;
    phoneNumber: string;
    addressLine1: string;
    addressLine2?: string;
    city: string;
    state: string;
    pincode: string;
    landmark?: string;
  };
  paymentDetails: {
    method: 'cod' | 'online';
    status: 'pending' | 'paid' | 'failed' | 'refunded';
    transactionId?: string;
    paidAt?: Date;
    cashfreeOrderId?: string;
    cashfreePaymentId?: string;
    razorpayOrderId?: string;
    razorpayPaymentId?: string;
  };
  orderSummary: {
    itemsTotal: number;
    shippingCharge: number;
    tax: number;
    totalAmount: number;
  };
  status: 'pending' | 'confirmed' | 'processing' | 'shipped' | 'delivered' | 'cancelled' | 'returned';
  statusHistory: Array<{
    status: string;
    comment?: string;
    updatedBy?: string;
    timestamp: Date;
  }>;
  deliveryDetails: {
    provider?: string;
    trackingId?: string;
    awbCode?: string;
    courierName?: string;
    shiprocketOrderId?: string;
    shiprocketShipmentId?: string;
    totalShippingCost?: number;
    vendorShipments?: Array<{
      vendorId: string;
      shiprocketOrderId?: string;
      shiprocketShipmentId?: string;
      awbCode?: string;
      courierName?: string;
      courierCompanyId?: string;
      shiprocketStatus?: string;
      createdAt?: Date;
      updatedAt?: Date;
    }>;
  };
  cancellation?: {
    reason: string;
    requestedBy: string;
    requestedAt: string;
    status: 'pending' | 'approved' | 'rejected';
    refundStatus?: string;
  };
  return?: {
    reason: string;
    requestedAt: string;
    status: 'pending' | 'approved' | 'rejected';
    refundStatus?: string;
  };
  createdAt: Date;
};

export default function OrderDetailPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const params = useParams();
  const orderId = params.orderId as string;
  
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [returnReason, setReturnReason] = useState('');
  const [showCancelForm, setShowCancelForm] = useState(false);
  const [showReturnForm, setShowReturnForm] = useState(false);
  const [showSupportForm, setShowSupportForm] = useState(false);
  const [supportVendorId, setSupportVendorId] = useState('');
  const [supportReason, setSupportReason] = useState('other');
  const [supportSubject, setSupportSubject] = useState('');
  const [supportDescription, setSupportDescription] = useState('');
  const [supportBusy, setSupportBusy] = useState(false);
  const [trackingData, setTrackingData] = useState<{ status: string; tracking_details: Array<{ status: string; time: string; location: string }> } | null>(null);
  const [loadingTracking, setLoadingTracking] = useState(false);
  const [guestToken, setGuestToken] = useState<string | null>(null);
  const [accessReady, setAccessReady] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !orderId) return;
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get('guestToken');
    if (fromQuery) {
      saveGuestOrderToken(orderId, fromQuery);
      setGuestToken(fromQuery);
    } else {
      setGuestToken(getGuestOrderToken(orderId));
    }
    setAccessReady(true);
  }, [orderId]);

  const fetchOrderDetails = useCallback(async (tokenOverride?: string | null) => {
    try {
      setLoading(true);
      setError(null);
      const token = tokenOverride ?? guestToken;
      const qs = token ? `?guestToken=${encodeURIComponent(token)}` : '';
      const res = await fetch(`/api/orders/${orderId}${qs}`);
      if (!res.ok) throw new Error('Failed to load order details');

      const data = await res.json();
      setOrder(data.order);
    } catch (e: unknown) {
      setError((e as Error)?.message || 'Something went wrong');
    } finally {
      setLoading(false);
    }
  }, [orderId, guestToken]);

  useEffect(() => {
    if (!accessReady || status === 'loading') return;
    if (status === 'authenticated' && session?.user?.id) {
      void fetchOrderDetails(null);
      return;
    }
    if (guestToken) {
      void fetchOrderDetails(guestToken);
      return;
    }
    if (status === 'unauthenticated') {
      router.push('/auth/signin');
    }
  }, [accessReady, status, session, guestToken, fetchOrderDetails, router]);

  // After Cashfree redirect return, confirm payment server-side
  useEffect(() => {
    if (!accessReady || !orderId || typeof window === 'undefined') return;
    if (status === 'loading') return;
    if (status !== 'authenticated' && !guestToken) return;

    const params = new URLSearchParams(window.location.search);
    if (params.get('payment') !== 'return') return;

    let cancelled = false;

    (async () => {
      try {
        const verifyRes = await fetch('/api/payment/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            orderId,
            guestToken: status === 'authenticated' ? undefined : guestToken,
          }),
        });
        if (!cancelled) {
          await fetchOrderDetails(status === 'authenticated' ? null : guestToken);
          if (verifyRes.ok) {
            router.replace(`/orders/${orderId}?success=true`);
          }
        }
      } catch (e) {
        console.error('Failed to verify payment on return:', e);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [accessReady, status, guestToken, orderId, fetchOrderDetails, router]);


  const fetchTrackingData = async () => {
    if (!order?.deliveryDetails.awbCode) return;
    
    try {
      setLoadingTracking(true);
      const res = await fetch(`/api/shiprocket/track?awbCode=${order.deliveryDetails.awbCode}`);
      if (res.ok) {
        const data = await res.json();
        setTrackingData(data.tracking);
      }
    } catch (error) {
      console.error('Failed to fetch tracking data:', error);
    } finally {
      setLoadingTracking(false);
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'pending': return 'bg-yellow-100 text-yellow-800';
      case 'confirmed': return 'bg-blue-100 text-blue-800';
      case 'processing': return 'bg-purple-100 text-purple-800';
      case 'shipped': return 'bg-indigo-100 text-indigo-800';
      case 'delivered': return 'bg-green-100 text-green-800';
      case 'cancelled': return 'bg-red-100 text-red-800';
      case 'returned': return 'bg-gray-100 text-gray-800';
      default: return 'bg-gray-100 text-gray-800';
    }
  };

  const getStatusText = (status: string) => {
    switch (status) {
      case 'pending': return 'Order Placed';
      case 'confirmed': return 'Order Confirmed';
      case 'processing': return 'Processing';
      case 'shipped': return 'Shipped';
      case 'delivered': return 'Delivered';
      case 'cancelled': return 'Cancelled';
      case 'returned': return 'Returned';
      default: return status;
    }
  };

  const isSignedIn = status === 'authenticated' && Boolean(session?.user?.id);

  const canRequestCancel =
    isSignedIn &&
    !!order &&
    ['pending', 'confirmed', 'processing'].includes(order.status) &&
    order.cancellation?.status !== 'pending' &&
    order.cancellation?.status !== 'approved';

  const canRequestReturn =
    isSignedIn &&
    !!order &&
    order.status === 'delivered' &&
    order.return?.status !== 'pending' &&
    order.return?.status !== 'approved';

  const submitCancel = async () => {
    if (!cancelReason.trim()) {
      setError('Please enter a cancellation reason');
      return;
    }
    try {
      setActionLoading(true);
      setError(null);
      setActionMessage(null);
      const res = await fetch(`/api/orders/${orderId}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: cancelReason.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to cancel order');
      setOrder(data.order);
      setActionMessage(data.message || 'Cancellation submitted');
      setShowCancelForm(false);
      setCancelReason('');
    } catch (e: unknown) {
      setError((e as Error)?.message || 'Failed to cancel order');
    } finally {
      setActionLoading(false);
    }
  };

  const supportVendors = (() => {
    if (!order) return [] as Array<{ id: string; label: string }>;
    const map = new Map<string, string>();
    for (const item of order.items) {
      const id = item.vendorId?._id ? String(item.vendorId._id) : '';
      if (!id) continue;
      const label =
        item.vendorId?.shopName ||
        item.vendorId?.businessName ||
        item.vendorId?.seller_name ||
        'Seller';
      map.set(id, label);
    }
    return Array.from(map.entries()).map(([id, label]) => ({ id, label }));
  })();

  const submitSupport = async () => {
    if (!order) return;
    const vendorId = supportVendorId || supportVendors[0]?.id;
    if (!vendorId) {
      setActionMessage('No seller found on this order');
      return;
    }
    if (!supportSubject.trim() || supportSubject.trim().length < 3) {
      setActionMessage('Please enter a short subject');
      return;
    }
    if (!supportDescription.trim() || supportDescription.trim().length < 5) {
      setActionMessage('Please describe the issue');
      return;
    }
    try {
      setSupportBusy(true);
      const res = await fetch('/api/support', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: order.orderId,
          vendorId,
          reason: supportReason,
          subject: supportSubject.trim(),
          description: supportDescription.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.ticketId) {
          router.push(`/support/${data.ticketId}`);
          return;
        }
        throw new Error(data.message || 'Failed to create ticket');
      }
      router.push(`/support/${data.ticket.ticketId}`);
    } catch (err) {
      setActionMessage(err instanceof Error ? err.message : 'Failed to create ticket');
    } finally {
      setSupportBusy(false);
    }
  };

  const submitReturn = async () => {
    if (!returnReason.trim()) {
      setError('Please enter a return reason');
      return;
    }
    try {
      setActionLoading(true);
      setError(null);
      setActionMessage(null);
      const res = await fetch(`/api/orders/${orderId}/return`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: returnReason.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to request return');
      setOrder(data.order);
      setActionMessage(data.message || 'Return request submitted');
      setShowReturnForm(false);
      setReturnReason('');
    } catch (e: unknown) {
      setError((e as Error)?.message || 'Failed to request return');
    } finally {
      setActionLoading(false);
    }
  };

  if (status === 'loading') {
    return (
      <AuthPageShell>
        <OrderDetailSkeleton />
      </AuthPageShell>
    );
  }

  if (!session) {
    return null;
  }

  if (loading) {
    return (
      <AuthPageShell>
        <OrderDetailSkeleton />
      </AuthPageShell>
    );
  }

  if (error) {
    return (
      <main className="min-h-screen bg-gray-100">
        <Header forceWhite />
        <div className={`max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 ${PAGE_TOP} pb-8 sm:pb-10`}>
          <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2.5 sm:px-4 sm:py-3 rounded-lg text-sm">
            {error}
          </div>
        </div>
        <Footer />
      </main>
    );
  }

  if (!order) {
    return (
      <main className="min-h-screen bg-gray-100">
        <Header forceWhite />
        <div className={`max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 ${PAGE_TOP} pb-8 sm:pb-10`}>
          <div className="text-gray-500 text-center text-sm sm:text-base">Order not found</div>
        </div>
        <Footer />
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-gray-100">
      <Header forceWhite />
      <section className={`${PAGE_TOP} pb-8 sm:pb-10`}>
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-start gap-3 mb-4 sm:mb-6">
            <div className="min-w-0">
              <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">Order Details</h1>
              <p className="text-sm text-gray-500 truncate">Order #{order.orderId}</p>
              {isSignedIn && (
                <a
                  href={`/orders/${order.orderId}/invoice`}
                  className="inline-block mt-2 text-sm text-blue-600 hover:underline"
                >
                  Download / print invoice
                </a>
              )}
            </div>
            <span className={`shrink-0 px-2.5 py-1 sm:px-4 sm:py-2 rounded-full text-xs sm:text-sm font-medium ${getStatusColor(order.status)}`}>
              {getStatusText(order.status)}
            </span>
          </div>

          {actionMessage && (
            <div className="mb-4 bg-green-50 border border-green-200 text-green-700 px-3 py-2.5 rounded-lg text-sm">
              {actionMessage}
            </div>
          )}

          {!isSignedIn && guestToken && (
            <div className="mb-4 bg-blue-50 border border-blue-100 text-blue-800 px-3 py-2.5 rounded-lg text-sm">
              Viewing as guest. Use{' '}
              <a href="/auth/forgot-password" className="underline font-medium">
                password reset
              </a>{' '}
              on the same email to sign in and manage cancellations, returns, and support.
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-8">
            {/* Main Content */}
            <div className="lg:col-span-2 space-y-4 sm:space-y-6">
              {/* Order Items */}
              <div className="bg-white rounded-lg shadow border border-gray-200 p-4 sm:p-6">
                <h2 className="text-base sm:text-lg font-semibold mb-3 sm:mb-4">Order Items</h2>
                <div className="space-y-2 sm:space-y-4">
                  {order.items.map((item, index) => (
                    <div key={index} className="flex items-start sm:items-center gap-3 sm:gap-4 p-2.5 sm:p-4 bg-gray-50 rounded-lg">
                      <Image
                        src={item.productId?.images?.[0] || '/next.svg'}
                        alt={item.productId?.name || 'Product'}
                        width={80}
                        height={80}
                        className="rounded object-cover w-14 h-14 sm:w-20 sm:h-20 shrink-0"
                      />
                      <div className="flex-1 min-w-0">
                        <h3 className="font-medium text-sm sm:text-base">{item.productId?.name || 'Product Unavailable'}</h3>
                        <p className="text-sm text-gray-500 mb-1 sm:mb-2 line-clamp-2">{item.productId?.description || 'Description not available'}</p>
                        <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-sm">
                          <span>Qty: {item.quantity}</span>
                          <span className="truncate">Sold by: {item.vendorId?.shopName || item.vendorId?.businessName || item.vendorId?.seller_name || 'Vendor Unavailable'}</span>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-semibold text-base sm:text-lg">₹{(item.finalPrice * item.quantity).toFixed(2)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Shipping Address */}
              <div className="bg-white rounded-lg shadow border border-gray-200 p-4 sm:p-6">
                <h2 className="text-base sm:text-lg font-semibold mb-3 sm:mb-4">Shipping Address</h2>
                <div className="space-y-1 sm:space-y-2 text-sm sm:text-base">
                  <p className="font-medium">{order.shippingAddress.fullName}</p>
                  <p>{order.shippingAddress.addressLine1}</p>
                  {order.shippingAddress.addressLine2 && (
                    <p>{order.shippingAddress.addressLine2}</p>
                  )}
                  <p>{order.shippingAddress.city}, {order.shippingAddress.state} - {order.shippingAddress.pincode}</p>
                  {order.shippingAddress.landmark && (
                    <p className="text-sm text-gray-500">Landmark: {order.shippingAddress.landmark}</p>
                  )}
                  <p className="text-sm text-gray-500">Phone: {order.shippingAddress.phoneNumber}</p>
                </div>
              </div>

              {/* Status History */}
              <div className="bg-white rounded-lg shadow border border-gray-200 p-4 sm:p-6">
                <h2 className="text-base sm:text-lg font-semibold mb-3 sm:mb-4">Order Timeline</h2>
                <div className="space-y-2 sm:space-y-3">
                  {order.statusHistory.map((history, index) => (
                    <div key={index} className="flex items-start sm:items-center gap-2.5 sm:gap-3 p-2.5 sm:p-3 bg-gray-50 rounded">
                      <div className={`w-2.5 h-2.5 sm:w-3 sm:h-3 mt-1.5 sm:mt-0 shrink-0 rounded-full ${getStatusColor(history.status).replace('bg-', 'bg-').replace('text-', '')}`}></div>
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-sm sm:text-base">{getStatusText(history.status)}</p>
                        {history.comment && <p className="text-sm text-gray-500">{history.comment}</p>}
                        {history.updatedBy && <p className="text-xs text-gray-400">Updated by: {history.updatedBy}</p>}
                      </div>
                      <p className="text-xs sm:text-sm text-gray-500 shrink-0 text-right">
                        {new Date(history.timestamp).toLocaleString()}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Tracking Information */}
              {order.deliveryDetails.awbCode && (
                <div className="bg-white rounded-lg shadow border border-gray-200 p-4 sm:p-6">
                  <div className="flex flex-col gap-2 sm:flex-row sm:justify-between sm:items-center mb-3 sm:mb-4">
                    <h2 className="text-base sm:text-lg font-semibold">Package Tracking</h2>
                    <button
                      onClick={fetchTrackingData}
                      disabled={loadingTracking}
                      className="px-3 py-2 sm:px-4 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-50"
                    >
                      {loadingTracking ? 'Loading...' : 'Refresh Tracking'}
                    </button>
                  </div>
                  
                  <div className="space-y-2 text-sm sm:text-base">
                    <div className="flex justify-between gap-2">
                      <span>AWB Code:</span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm">{order.deliveryDetails.awbCode}</span>
                        <a
                          href={`/track/${order.deliveryDetails.awbCode}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-blue-600 hover:text-blue-800 text-sm underline"
                        >
                          Track
                        </a>
                      </div>
                    </div>
                    {order.deliveryDetails.courierName && (
                      <div className="flex justify-between gap-2">
                        <span>Courier:</span>
                        <span className="font-medium">{order.deliveryDetails.courierName}</span>
                      </div>
                    )}
                  </div>

                  {trackingData && (
                    <div className="mt-3 sm:mt-4">
                      <h3 className="font-medium mb-2 text-sm sm:text-base">Tracking Details</h3>
                      <div className="space-y-1.5 sm:space-y-2">
                        {trackingData.tracking_details?.map((track: { status: string; location: string; time: string }, index: number) => (
                          <div key={index} className="p-2.5 sm:p-3 bg-gray-50 rounded">
                            <p className="font-medium text-sm sm:text-base">{track.status}</p>
                            <p className="text-sm text-gray-500">{track.location}</p>
                            <p className="text-xs text-gray-400">{track.time}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Sidebar */}
            <div className="space-y-4 sm:space-y-6">
              {/* Order Summary */}
              <div className="bg-white rounded-lg shadow border border-gray-200 p-4 sm:p-6">
                <h2 className="text-base sm:text-lg font-semibold mb-3 sm:mb-4">Order Summary</h2>
                <div className="space-y-2 sm:space-y-3 text-sm sm:text-base">
                  <div className="flex justify-between">
                    <span>Subtotal</span>
                    <span>₹{order.orderSummary.itemsTotal.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Shipping</span>
                    <span>{order.orderSummary.shippingCharge === 0 ? 'Free' : `₹${order.orderSummary.shippingCharge.toFixed(2)}`}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Tax (GST)</span>
                    <span>₹{order.orderSummary.tax.toFixed(2)}</span>
                  </div>
                  <div className="border-t pt-2.5 sm:pt-3 flex justify-between font-semibold text-base sm:text-lg">
                    <span>Total</span>
                    <span>₹{order.orderSummary.totalAmount.toFixed(2)}</span>
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-lg shadow border border-gray-200 p-4 sm:p-6 space-y-3">
                <h2 className="text-base sm:text-lg font-semibold">Need help?</h2>
                <p className="text-sm text-gray-500">
                  Open a dispute with the seller for wrong/damaged items, delivery issues, or refunds.
                </p>
                {!showSupportForm ? (
                  <button
                    type="button"
                    onClick={() => setShowSupportForm(true)}
                    className="w-full px-3 py-2 text-sm bg-indigo-600 text-white rounded-lg hover:bg-indigo-700"
                  >
                    Get help / open ticket
                  </button>
                ) : (
                  <div className="space-y-2">
                    {supportVendors.length > 1 && (
                      <select
                        value={supportVendorId || supportVendors[0]?.id || ''}
                        onChange={(e) => setSupportVendorId(e.target.value)}
                        className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm"
                      >
                        {supportVendors.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.label}
                          </option>
                        ))}
                      </select>
                    )}
                    <select
                      value={supportReason}
                      onChange={(e) => setSupportReason(e.target.value)}
                      className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm"
                    >
                      <option value="wrong_item">Wrong item received</option>
                      <option value="damaged">Damaged / defective</option>
                      <option value="not_received">Not received</option>
                      <option value="quality">Quality issue</option>
                      <option value="refund">Refund request</option>
                      <option value="other">Other</option>
                    </select>
                    <input
                      type="text"
                      value={supportSubject}
                      onChange={(e) => setSupportSubject(e.target.value)}
                      placeholder="Subject"
                      className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm"
                    />
                    <textarea
                      value={supportDescription}
                      onChange={(e) => setSupportDescription(e.target.value)}
                      placeholder="Describe the issue"
                      className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm min-h-[80px]"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={supportBusy}
                        onClick={submitSupport}
                        className="flex-1 px-3 py-2 text-sm bg-indigo-600 text-white rounded-lg disabled:opacity-50"
                      >
                        {supportBusy ? 'Submitting…' : 'Submit ticket'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowSupportForm(false)}
                        className="px-3 py-2 text-sm border border-gray-200 rounded-lg"
                      >
                        Cancel
                      </button>
                    </div>
                    <a href="/support" className="block text-xs text-blue-600 hover:underline">
                      View my tickets
                    </a>
                  </div>
                )}
              </div>

              {(canRequestCancel || canRequestReturn || order.cancellation || order.return) && (
                <div className="bg-white rounded-lg shadow border border-gray-200 p-4 sm:p-6 space-y-3">
                  <h2 className="text-base sm:text-lg font-semibold">Order actions</h2>

                  {order.cancellation && (
                    <div className="text-sm bg-gray-50 rounded-lg p-3">
                      <p className="font-medium">Cancellation: {order.cancellation.status}</p>
                      <p className="text-gray-600">{order.cancellation.reason}</p>
                    </div>
                  )}

                  {order.return && (
                    <div className="text-sm bg-gray-50 rounded-lg p-3">
                      <p className="font-medium">Return: {order.return.status}</p>
                      <p className="text-gray-600">{order.return.reason}</p>
                    </div>
                  )}

                  {canRequestCancel && !showCancelForm && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowCancelForm(true);
                        setShowReturnForm(false);
                      }}
                      className="w-full px-3 py-2 text-sm border border-red-300 text-red-700 rounded-lg hover:bg-red-50"
                    >
                      Cancel order
                    </button>
                  )}

                  {showCancelForm && (
                    <div className="space-y-2">
                      <textarea
                        value={cancelReason}
                        onChange={(e) => setCancelReason(e.target.value)}
                        placeholder="Why are you cancelling?"
                        className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm min-h-[80px]"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={actionLoading}
                          onClick={submitCancel}
                          className="flex-1 px-3 py-2 text-sm bg-red-600 text-white rounded-lg disabled:opacity-50"
                        >
                          {actionLoading ? 'Submitting…' : 'Confirm cancel'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowCancelForm(false)}
                          className="px-3 py-2 text-sm border border-gray-200 rounded-lg"
                        >
                          Close
                        </button>
                      </div>
                    </div>
                  )}

                  {canRequestReturn && !showReturnForm && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowReturnForm(true);
                        setShowCancelForm(false);
                      }}
                      className="w-full px-3 py-2 text-sm border border-gray-300 text-gray-800 rounded-lg hover:bg-gray-50"
                    >
                      Request return
                    </button>
                  )}

                  {showReturnForm && (
                    <div className="space-y-2">
                      <textarea
                        value={returnReason}
                        onChange={(e) => setReturnReason(e.target.value)}
                        placeholder="Why are you returning this order?"
                        className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm min-h-[80px]"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={actionLoading}
                          onClick={submitReturn}
                          className="flex-1 px-3 py-2 text-sm bg-gray-900 text-white rounded-lg disabled:opacity-50"
                        >
                          {actionLoading ? 'Submitting…' : 'Submit return'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowReturnForm(false)}
                          className="px-3 py-2 text-sm border border-gray-200 rounded-lg"
                        >
                          Close
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Payment Information */}
              <div className="bg-white rounded-lg shadow border border-gray-200 p-4 sm:p-6">
                <h2 className="text-base sm:text-lg font-semibold mb-3 sm:mb-4">Payment Information</h2>
                <div className="space-y-2 text-sm sm:text-base">
                  <div className="flex justify-between gap-2">
                    <span>Method</span>
                    <span className="font-medium">{order.paymentDetails.method.toUpperCase()}</span>
                  </div>
                  <div className="flex justify-between gap-2 items-center">
                    <span>Status</span>
                    <span className={`px-2 py-1 rounded text-xs font-medium ${getStatusColor(order.paymentDetails.status)}`}>
                      {order.paymentDetails.status.charAt(0).toUpperCase() + order.paymentDetails.status.slice(1)}
                    </span>
                  </div>
                  {order.paymentDetails.transactionId && (
                    <div className="flex justify-between gap-2">
                      <span>Transaction ID</span>
                      <span className="text-sm font-mono break-all text-right">{order.paymentDetails.transactionId}</span>
                    </div>
                  )}
                  {order.paymentDetails.paidAt && (
                    <div className="flex justify-between gap-2">
                      <span>Paid At</span>
                      <span className="text-sm text-right">{new Date(order.paymentDetails.paidAt).toLocaleString()}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Delivery Information */}
              {order.deliveryDetails.provider && (
                <div className="bg-white rounded-lg shadow border border-gray-200 p-4 sm:p-6">
                  <h2 className="text-base sm:text-lg font-semibold mb-3 sm:mb-4">Delivery Information</h2>
                  <div className="space-y-2 text-sm sm:text-base">
                    <div className="flex justify-between gap-2">
                      <span>Provider</span>
                      <span className="font-medium">{order.deliveryDetails.provider}</span>
                    </div>
                    {order.deliveryDetails.totalShippingCost && (
                      <div className="flex justify-between gap-2">
                        <span>Total Shipping Cost</span>
                        <span className="font-medium">₹{order.deliveryDetails.totalShippingCost.toFixed(2)}</span>
                      </div>
                    )}
                    {order.deliveryDetails.trackingId && (
                      <div className="flex justify-between gap-2">
                        <span>Tracking ID</span>
                        <span className="font-mono text-sm break-all text-right">{order.deliveryDetails.trackingId}</span>
                      </div>
                    )}
                    {order.deliveryDetails.awbCode && (
                      <div className="flex justify-between gap-2">
                        <span>AWB Code</span>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-sm">{order.deliveryDetails.awbCode}</span>
                          <a
                            href={`/track/${order.deliveryDetails.awbCode}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-blue-600 hover:text-blue-800 text-sm underline"
                          >
                            Track
                          </a>
                        </div>
                      </div>
                    )}
                    {order.deliveryDetails.courierName && (
                      <div className="flex justify-between gap-2">
                        <span>Courier</span>
                        <span className="font-medium">{order.deliveryDetails.courierName}</span>
                      </div>
                    )}
                  </div>
                  
                  {/* Multi-vendor shipments */}
                  {order.deliveryDetails.vendorShipments && order.deliveryDetails.vendorShipments.length > 0 && (
                    <div className="mt-3 sm:mt-4 pt-3 sm:pt-4 border-t">
                      <h3 className="font-medium mb-2 sm:mb-3 text-sm sm:text-base">Vendor Shipments</h3>
                      <div className="space-y-2 sm:space-y-3">
                        {order.deliveryDetails.vendorShipments.map((shipment, index: number) => (
                          <div key={index} className="bg-gray-50 p-2.5 sm:p-3 rounded-lg">
                            <div className="flex justify-between items-start gap-2">
                              <div className="min-w-0">
                                <p className="text-sm font-medium">Vendor Shipment #{index + 1}</p>
                                {shipment.shiprocketOrderId && (
                                  <p className="text-xs text-gray-600 break-all">Order ID: {shipment.shiprocketOrderId}</p>
                                )}
                                {shipment.awbCode && (
                                  <p className="text-xs text-gray-600">AWB: {shipment.awbCode}</p>
                                )}
                                {shipment.courierName && (
                                  <p className="text-xs text-gray-600">Courier: {shipment.courierName}</p>
                                )}
                              </div>
                              <div className="text-right shrink-0">
                                <span className={`px-2 py-1 rounded text-xs font-medium ${
                                  shipment.shiprocketStatus === 'delivered' ? 'bg-green-100 text-green-800' :
                                  shipment.shiprocketStatus === 'shipped' ? 'bg-blue-100 text-blue-800' :
                                  shipment.shiprocketStatus === 'created' ? 'bg-yellow-100 text-yellow-800' :
                                  'bg-gray-100 text-gray-800'
                                }`}>
                                  {shipment.shiprocketStatus ? shipment.shiprocketStatus.charAt(0).toUpperCase() + shipment.shiprocketStatus.slice(1) : 'Pending'}
                                </span>
                                {shipment.awbCode && (
                                  <a
                                    href={`/track/${shipment.awbCode}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="block text-xs text-blue-600 hover:text-blue-800 underline mt-1"
                                  >
                                    Track
                                  </a>
                                )}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>
      <Footer />
    </main>
  );
}

