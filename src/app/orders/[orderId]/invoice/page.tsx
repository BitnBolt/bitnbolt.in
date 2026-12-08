'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { companyInfo, formatCompanyAddressLines } from '@/lib/company';

type InvoiceOrder = {
  orderId: string;
  createdAt: string;
  status: string;
  shippingAddress: {
    fullName: string;
    phoneNumber: string;
    addressLine1: string;
    addressLine2?: string;
    city: string;
    state: string;
    pincode: string;
  };
  billingAddress?: {
    fullName: string;
    phoneNumber: string;
    addressLine1: string;
    addressLine2?: string;
    city: string;
    state: string;
    pincode: string;
  };
  paymentDetails: {
    method: string;
    status: string;
    transactionId?: string;
  };
  orderSummary: {
    itemsTotal: number;
    shippingCharge: number;
    tax: number;
    discount?: number;
    couponCode?: string;
    totalAmount: number;
  };
  items: Array<{
    quantity: number;
    finalPrice: number;
    productId?: { name?: string } | string | null;
  }>;
  invoice?: { number?: string; generatedAt?: string };
};

function money(n: number) {
  return `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function productName(item: InvoiceOrder['items'][number]) {
  if (item.productId && typeof item.productId === 'object') {
    return item.productId.name || 'Product';
  }
  return 'Product';
}

export default function OrderInvoicePage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const params = useParams();
  const orderId = params.orderId as string;
  const [order, setOrder] = useState<InvoiceOrder | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch(`/api/orders/${orderId}`);
      if (!res.ok) throw new Error('Failed to load order');
      const data = await res.json();
      setOrder(data.order);
      // Persist invoice metadata (best-effort)
      fetch(`/api/orders/${orderId}/invoice`, { method: 'POST' }).catch(() => undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load invoice');
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push(`/auth/signin?callbackUrl=/orders/${orderId}/invoice`);
    }
  }, [status, router, orderId]);

  useEffect(() => {
    if (status === 'authenticated') load();
  }, [status, load]);

  if (status === 'loading' || loading) {
    return <div className="p-10 text-center text-gray-500">Preparing invoice…</div>;
  }

  if (!session) return null;

  if (error || !order) {
    return (
      <div className="p-10 text-center">
        <p className="text-red-600 mb-4">{error || 'Order not found'}</p>
        <button onClick={() => router.back()} className="underline text-sm">
          Go back
        </button>
      </div>
    );
  }

  const invoiceNo = order.invoice?.number || `INV-${order.orderId}`;
  const bill = order.billingAddress || order.shippingAddress;

  return (
    <div className="bg-gray-100 min-h-screen print:bg-white">
      <div className="max-w-3xl mx-auto p-4 sm:p-8 print:p-0">
        <div className="mb-4 flex gap-3 print:hidden">
          <button
            type="button"
            onClick={() => window.print()}
            className="px-4 py-2 bg-[#0B1C2D] text-white rounded-lg text-sm font-medium"
          >
            Print / Save PDF
          </button>
          <button
            type="button"
            onClick={() => router.push(`/orders/${orderId}`)}
            className="px-4 py-2 border border-gray-300 rounded-lg text-sm"
          >
            Back to order
          </button>
        </div>

        <article className="bg-white shadow print:shadow-none border border-gray-200 print:border-0 p-6 sm:p-10 text-sm text-gray-900">
          <header className="flex flex-col sm:flex-row sm:justify-between gap-4 border-b border-gray-200 pb-6 mb-6">
            <div>
              <h1 className="text-xl font-bold tracking-tight">{companyInfo.legalName}</h1>
              <p className="text-xs text-gray-600 mt-2 whitespace-pre-line">
                {formatCompanyAddressLines().join('\n')}
              </p>
              <p className="text-xs text-gray-600 mt-1">GSTIN: {companyInfo.gstin}</p>
              <p className="text-xs text-gray-600">Email: {companyInfo.emails.support}</p>
            </div>
            <div className="text-left sm:text-right">
              <p className="text-lg font-bold">TAX INVOICE</p>
              <p className="mt-2">Invoice #: {invoiceNo}</p>
              <p>Order #: {order.orderId}</p>
              <p>Date: {new Date(order.createdAt).toLocaleDateString('en-IN')}</p>
              <p className="capitalize">Status: {order.status}</p>
            </div>
          </header>

          <div className="grid sm:grid-cols-2 gap-6 mb-8">
            <div>
              <h2 className="font-semibold mb-2">Bill to</h2>
              <p className="font-medium">{bill.fullName}</p>
              <p>{bill.addressLine1}</p>
              {bill.addressLine2 && <p>{bill.addressLine2}</p>}
              <p>
                {bill.city}, {bill.state} - {bill.pincode}
              </p>
              <p>Phone: {bill.phoneNumber}</p>
            </div>
            <div>
              <h2 className="font-semibold mb-2">Ship to</h2>
              <p className="font-medium">{order.shippingAddress.fullName}</p>
              <p>{order.shippingAddress.addressLine1}</p>
              {order.shippingAddress.addressLine2 && <p>{order.shippingAddress.addressLine2}</p>}
              <p>
                {order.shippingAddress.city}, {order.shippingAddress.state} -{' '}
                {order.shippingAddress.pincode}
              </p>
              <p>Phone: {order.shippingAddress.phoneNumber}</p>
            </div>
          </div>

          <table className="w-full mb-6 border-collapse">
            <thead>
              <tr className="border-b-2 border-gray-300 text-left">
                <th className="py-2 pr-2">#</th>
                <th className="py-2 pr-2">Item</th>
                <th className="py-2 pr-2 text-right">Qty</th>
                <th className="py-2 pr-2 text-right">Rate</th>
                <th className="py-2 text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {order.items.map((item, index) => (
                <tr key={index} className="border-b border-gray-100">
                  <td className="py-2 pr-2 align-top">{index + 1}</td>
                  <td className="py-2 pr-2 align-top">{productName(item)}</td>
                  <td className="py-2 pr-2 text-right align-top">{item.quantity}</td>
                  <td className="py-2 pr-2 text-right align-top">{money(item.finalPrice)}</td>
                  <td className="py-2 text-right align-top">
                    {money(item.finalPrice * item.quantity)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="flex justify-end">
            <div className="w-full max-w-xs space-y-1">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span>{money(order.orderSummary.itemsTotal)}</span>
              </div>
              <div className="flex justify-between">
                <span>Shipping</span>
                <span>{money(order.orderSummary.shippingCharge)}</span>
              </div>
              <div className="flex justify-between">
                <span>GST (included in summary)</span>
                <span>{money(order.orderSummary.tax)}</span>
              </div>
              {(order.orderSummary.discount || 0) > 0 && (
                <div className="flex justify-between text-green-700">
                  <span>
                    Discount
                    {order.orderSummary.couponCode ? ` (${order.orderSummary.couponCode})` : ''}
                  </span>
                  <span>−{money(order.orderSummary.discount || 0)}</span>
                </div>
              )}
              <div className="flex justify-between font-bold text-base border-t border-gray-300 pt-2 mt-2">
                <span>Total</span>
                <span>{money(order.orderSummary.totalAmount)}</span>
              </div>
              <p className="text-xs text-gray-500 pt-2">
                Payment: {order.paymentDetails.method.toUpperCase()} · {order.paymentDetails.status}
                {order.paymentDetails.transactionId
                  ? ` · Txn ${order.paymentDetails.transactionId}`
                  : ''}
              </p>
            </div>
          </div>

          <footer className="mt-10 pt-4 border-t border-gray-200 text-xs text-gray-500">
            This is a computer-generated tax invoice from {companyInfo.legalName}.
          </footer>
        </article>
      </div>
    </div>
  );
}
