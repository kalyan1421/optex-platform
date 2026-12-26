import Link from 'next/link';

const NEXT = {
  mpesa: 'We are sending the M-Pesa prompt to your phone…',
  pesapal: 'We are opening Pesapal, where you pay…',
  cod: 'We are opening your order…',
};

/** Between "the order exists" and the payment or order page. */
export default function OrderSentScreen({ order, method }) {
  return (
    <div className="flex min-h-screen items-start justify-center bg-[#F8F9FA] px-4 pb-16 pt-16">
      <div
        role="status"
        data-testid="order-sent"
        className="w-full max-w-md rounded-[24px] border border-gray-100 bg-white p-10 text-center shadow-sm"
      >
        <div
          aria-hidden="true"
          className="border-brand-blue mx-auto mb-5 h-10 w-10 animate-spin rounded-full border-4 border-t-transparent"
        />
        <h1 className="text-brand-blue mb-2 text-[24px] font-black">Order placed</h1>
        <p className="m-0 text-[14px] text-gray-600">
          Your order number is <strong>{order.orderNumber}</strong>. {NEXT[method] ?? NEXT.cod}
        </p>
        <Link
          href={`/order-confirmation/${order.id}`}
          className="text-brand-blue mt-6 inline-block text-[14px] font-bold underline"
        >
          View order
        </Link>
      </div>
    </div>
  );
}
