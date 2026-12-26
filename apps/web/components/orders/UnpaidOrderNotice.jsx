'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';
import { api } from '@/lib/api';
import { kes } from '@/lib/money';
import { isPayable } from '@/lib/payments';

/**
 * "Order X is waiting for your payment", with Pay now. Checkout's payment
 * screen lives only in the page: after a reload, or Back from Pesapal, the cart
 * is empty and nothing else there mentions the order. Shows nothing when there
 * is no such order.
 */
export default function UnpaidOrderNotice() {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [order, setOrder] = useState(null);

  useEffect(() => {
    if (!userId) return undefined;
    let cancelled = false;
    api.orders
      .list({ page: 1, pageSize: 10 })
      .then(({ data }) => !cancelled && setOrder(data.find((o) => isPayable(o)) ?? null))
      .catch((err) => console.error('Unpaid order check failed:', err));
    return () => {
      cancelled = true;
    };
  }, [userId]);

  if (!order) return null;
  return (
    <div
      role="status"
      data-testid="unpaid-order"
      className="mx-auto mb-6 flex max-w-[736px] flex-col items-start gap-4 rounded-[24px] border border-amber-200 bg-amber-50 p-6 sm:flex-row sm:items-center sm:justify-between"
    >
      <p className="m-0 text-[15px] text-amber-900">
        <strong>Order {order.orderNumber}</strong> is waiting for your payment of{' '}
        <strong>{kes(order.totalKes, { precise: true })}</strong>.
      </p>
      <Link
        href={`/order-confirmation/${order.id}`}
        className="bg-brand-blue hover:bg-brand-blue-deep shrink-0 rounded-full px-6 py-3 text-[14px] font-bold text-white transition-colors"
      >
        Pay now
      </Link>
    </div>
  );
}
