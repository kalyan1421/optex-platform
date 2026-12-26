'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useCart } from '@/context/CartContext';
import EmptyCartState from '@/components/ui/EmptyCartState';
import LoadFailedState from '@/components/ui/LoadFailedState';
import { Skeleton } from '@/components/ui/Skeleton';
import CartSkeleton from '@/components/cart/CartSkeleton';
import UnpaidOrderNotice from '@/components/orders/UnpaidOrderNotice';
import { formatKesNumber } from '@optex/ui/lib/format';
import { deliveryFeeKes, remainingForFreeDelivery, useDeliverySettings } from '@/lib/delivery';
import { PRODUCT_PLACEHOLDER } from '@/lib/product-image';
import { usePaymentsConfig } from '@/lib/payments';
import { customerErrorMessage } from '@/lib/errors';
import ChangeLensesDialog from '@/components/cart/ChangeLensesDialog';

const TrashIcon = () => (
  <svg
    className="h-4 w-4 lg:h-[15px] lg:w-[14px]"
    viewBox="0 0 14 15"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
  >
    <path
      d="M2.5 15C2.04167 15 1.64931 14.8368 1.32292 14.5104C0.996528 14.184 0.833333 13.7917 0.833333 13.3333V2.5H0V0.833333H4.16667V0H9.16667V0.833333H13.3333V2.5H12.5V13.3333C12.5 13.7917 12.3368 14.184 12.0104 14.5104C11.684 14.8368 11.2917 15 10.8333 15H2.5ZM10.8333 2.5H2.5V13.3333H10.8333V2.5ZM4.16667 11.6667H5.83333V4.16667H4.16667V11.6667ZM7.5 11.6667H9.16667V4.16667H7.5V11.6667ZM2.5 2.5V13.3333V2.5Z"
      fill="currentColor"
    />
  </svg>
);

const ShieldCheckIcon = () => (
  <svg
    className="text-brand-blue h-6 w-5 lg:h-[20px] lg:w-[16px]"
    viewBox="0 0 16 20"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
  >
    <path
      d="M6.95 13.55L12.6 7.9L11.175 6.475L6.95 10.7L4.85 8.6L3.425 10.025L6.95 13.55ZM8 20C5.68333 19.4167 3.77083 18.0875 2.2625 16.0125C0.754167 13.9375 0 11.6333 0 9.1V3L8 0L16 3V9.1C16 11.6333 15.2458 13.9375 13.7375 16.0125C12.2292 18.0875 10.3167 19.4167 8 20ZM8 17.9C9.73333 17.35 11.1667 16.25 12.3 14.6C13.4333 12.95 14 11.1167 14 9.1V4.375L8 2.125L2 4.375V9.1C2 11.1167 2.56667 12.95 3.7 14.6C4.83333 16.25 6.26667 17.35 8 17.9Z"
      fill="currentColor"
    />
  </svg>
);

const ArrowRotateIcon = () => (
  <svg
    className="text-brand-blue h-6 w-5 lg:h-[21px] lg:w-[18px]"
    viewBox="0 0 18 21"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
  >
    <path
      d="M9 21C7.75 21 6.57917 20.7625 5.4875 20.2875C4.39583 19.8125 3.44583 19.1708 2.6375 18.3625C1.82917 17.5542 1.1875 16.6042 0.7125 15.5125C0.2375 14.4208 0 13.25 0 12H2C2 13.95 2.67917 15.6042 4.0375 16.9625C5.39583 18.3208 7.05 19 9 19C10.95 19 12.6042 18.3208 13.9625 16.9625C15.3208 15.6042 16 13.95 16 12C16 10.05 15.3208 8.39583 13.9625 7.0375C12.6042 5.67917 10.95 5 9 5H8.85L10.4 6.55L9 8L5 4L9 0L10.4 1.45L8.85 3H9C10.25 3 11.4208 3.2375 12.5125 3.7125C13.6042 4.1875 14.5542 4.82917 15.3625 5.6375C16.1708 6.44583 16.8125 7.39583 17.2875 8.4875C17.7625 9.57917 18 10.75 18 12C18 13.25 17.7625 14.4208 17.2875 15.5125C16.8125 16.6042 16.1708 17.5542 15.3625 18.3625C14.5542 19.1708 13.6042 19.8125 12.5125 20.2875C11.4208 20.7625 10.25 21 9 21Z"
      fill="currentColor"
    />
  </svg>
);

/**
 * Shown in place of a cart line's photo when it fails to load. Some products
 * carry reference photography hotlinked from a supplier's own live site
 * (see product-image.js) rather than a copy hosted on our own storage — an
 * inherently unreliable dependency, since a third party's CDN can time out,
 * rate-limit, or take the file down without any warning to us. When that
 * happens the customer would otherwise see a blank grey box with no
 * indication anything is wrong; this at least says so plainly, on an item
 * they are about to pay for.
 */
const ImageOffIcon = () => (
  <svg className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.6" viewBox="0 0 24 24">
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M3 3l18 18M9.5 9.5L4 15v3a2 2 0 002 2h12a2 2 0 002-2V8a2 2 0 00-2-2h-1M14 5H8a2 2 0 00-2 2v1"
    />
  </svg>
);

function CartNotice({ text, onRetry, busy, onDismiss }) {
  return (
    <div
      role="alert"
      className="mb-[27px] rounded-[20px] border border-amber-200 bg-amber-50 px-5 py-4 text-[15px] text-amber-900"
    >
      <p className="m-0">{text}</p>
      <div className="mt-3 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={onRetry}
          disabled={busy}
          className="bg-brand-blue rounded-full px-5 py-2 text-[14px] font-semibold text-white disabled:opacity-60"
        >
          {busy ? 'Trying…' : 'Try again'}
        </button>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            disabled={busy}
            className="text-[14px] font-semibold underline disabled:opacity-60"
          >
            Leave them out
          </button>
        )}
      </div>
    </div>
  );
}

const Cart = () => {
  const {
    items,
    updateQuantity,
    removeItem,
    loading,
    loadFailed,
    reload,
    waitingLines,
    dropWaitingLines,
    updatingLines,
    removingLines,
    cartView,
    applyPromo: applyPromoToCart,
    clearPromo: clearPromoFromCart,
  } = useCart();
  const [promoInput, setPromoInput] = useState('');
  const [promoError, setPromoError] = useState('');
  const [promoLoading, setPromoLoading] = useState(false);
  // No promotions at launch: the box shows only when the API says so.
  const promoCodesOn = usePaymentsConfig().promoCodes === true;
  // The line whose lenses are being changed (null = dialog closed).
  const [lensItem, setLensItem] = useState(null);
  // Which cart lines' photos failed to load — see ImageOffIcon above.
  const [brokenImages, setBrokenImages] = useState({});

  // Money comes from the server, which is the only thing that knows what the
  // order will actually charge. The API returns subtotal, discount, VAT and
  // total on every cart response; this page used to discard all of it and
  // recompute — at 8% instead of Kenya's 16%, with the discount taken off
  // AFTER tax instead of before. It quoted a total checkout would not honour.
  //
  // The local arithmetic survives only for a GUEST cart, which has no server
  // counterpart yet. It now mirrors `place_order` (taxable base = subtotal −
  // discount, VAT 16% on that) so the two agree, and a guest sees no promo
  // because a promo cannot be applied without an account.
  //
  // SHIPPING IS NOT IN `cartView.totalKes`. The cart endpoint stops at
  // base + VAT by design — a basket has not chosen a delivery option yet, so
  // the server has nothing to charge for (`cart.service.ts`: "no shipping at
  // the cart stage"). This page used to render that figure as "Total" beside a
  // "Shipping FREE" line, which meant the basket quoted KES 300 less than the
  // order it was one click away from placing. The fee is added here, from the
  // same constant checkout uses, and labelled an estimate because the option
  // that could zero it (branch pickup) is chosen on the next page.
  const localSubtotal = items.reduce((sum, item) => sum + Number(item.price) * item.quantity, 0);
  const subtotal = cartView ? Number(cartView.subtotalKes) : localSubtotal;
  const promoDiscount = cartView ? Number(cartView.discountKes) : 0;
  const promoApplied = cartView?.promo?.code ?? '';
  const estimatedTax = cartView ? Number(cartView.vatKes) : localSubtotal * 0.16;
  // Delivery is admin-configurable (flat fee, free over a threshold). The
  // account cart carries the server's own quote; a guest cart computes it from
  // the same public settings.
  const { settings: deliverySettings, status: deliveryStatus } = useDeliverySettings();
  // A guest cart's fee is only known once the settings have been read.
  const feeStatus = cartView?.delivery || items.length === 0 ? 'ready' : deliveryStatus;
  const shippingKes =
    items.length === 0
      ? 0
      : cartView?.delivery
        ? Number(cartView.delivery.deliveryFeeKes)
        : deliveryFeeKes(deliverySettings, subtotal);
  const remainingForFree = cartView?.delivery
    ? cartView.delivery.remainingForFreeKes
    : remainingForFreeDelivery(deliverySettings, subtotal);
  const freeOverKes = cartView?.delivery
    ? cartView.delivery.freeOverKes
    : deliverySettings.freeOverKes;
  // The server prices an account cart, so while a change is on its way the
  // figures on screen are the old ones.
  const repricing = Object.keys(updatingLines).length > 0 || Object.keys(removingLines).length > 0;
  // Until the account cart has been read, the lines on screen are not its own.
  const locked = loading || loadFailed;
  const totalBeforeShipping = cartView
    ? Number(cartView.totalKes)
    : localSubtotal + localSubtotal * 0.16;
  const total = +(totalBeforeShipping + (feeStatus === 'ready' ? shippingKes : 0)).toFixed(2);

  const formatCurrency = (value) => formatKesNumber(Math.max(0, value));

  async function applyPromo() {
    const code = promoInput.trim().toUpperCase();
    if (!code) return;
    if (code === promoApplied) {
      setPromoError('Code already applied.');
      return;
    }
    setPromoLoading(true);
    setPromoError('');
    try {
      // Through the API, not the browser's Supabase client.
      //
      // This used to read `promo_codes` directly and compute the discount
      // here, which meant the SERVER cart never learned a code had been
      // applied — so `place_order` charged full price while this page showed a
      // saving. Applying it server-side is what carries the code to checkout,
      // and the API's validation (active / not-yet-valid / expired / usage
      // limit) is the same set of rules the order will be judged by, so a code
      // accepted here cannot be refused at checkout.
      await applyPromoToCart(code);
      setPromoInput('');
    } catch (err) {
      // The API's own message is specific — expired, usage limit, not found —
      // so prefer it over a catch-all.
      setPromoError(
        customerErrorMessage(err, 'Could not apply that promo code. Please try again.'),
      );
    } finally {
      setPromoLoading(false);
    }
  }

  async function removePromo() {
    setPromoLoading(true);
    setPromoError('');
    try {
      await clearPromoFromCart();
    } catch (err) {
      setPromoError(customerErrorMessage(err, 'Could not remove that promo code.'));
    } finally {
      setPromoLoading(false);
    }
  }

  // An empty cart got the full two-column layout: a promo-code box with
  // nothing to discount, an order summary of KSH 0.00, and a "Proceed to
  // Checkout" button that led to a checkout with nothing in it. Give it a
  // single panel and one obvious way forward instead.
  //
  // Gated on `loading` because both carts arrive asynchronously — the guest
  // cart from localStorage after mount, the account cart from the API — so
  // `items` is briefly empty for a customer who has one.
  if (items.length === 0 && loading) return <CartSkeleton key="loading" title="Shopping Cart" />;
  if (items.length === 0 && loadFailed) {
    return (
      <LoadFailedState
        key="failed"
        title="Shopping Cart"
        heading="We could not load your cart"
        description="Your items are safe. Please check your connection and try again."
        onRetry={reload}
      />
    );
  }
  if (items.length === 0 && waitingLines.length === 0) {
    return <EmptyCartState key="empty" notice={<UnpaidOrderNotice />} />;
  }

  return (
    <div key="cart" className="min-h-screen bg-white">
      {lensItem && <ChangeLensesDialog item={lensItem} onClose={() => setLensItem(null)} />}
      <div className="mx-auto w-full max-w-[1440px] px-6 pb-[100px] pt-[20px] lg:px-[100px]">
        <div className="flex flex-col items-start gap-9 lg:flex-row lg:gap-[54px]">
          {/* Left Column - Cart Items */}
          <div className="flex w-full min-w-0 shrink-0 flex-col lg:w-[736px]">
            {/* Header */}
            <div className="mb-[27px] flex flex-col gap-[9px]">
              <h1
                className="text-brand-blue m-0"
                style={{
                  fontFamily: 'var(--font-poppins), sans-serif',
                  fontSize: '36px',
                  lineHeight: '46.8px',
                  fontWeight: 700,
                }}
              >
                Shopping Cart
              </h1>
              <p
                className="m-0 text-[#464652]"
                style={{
                  fontFamily: 'var(--font-montserrat), sans-serif',
                  fontSize: '18px',
                  lineHeight: '27px',
                  fontWeight: 400,
                }}
              >
                You have {items.length} {items.length === 1 ? 'item' : 'items'} in your bag.
              </p>
            </div>

            {loadFailed && (
              <CartNotice
                text="We could not load the cart in your account, so these items may not be up to date."
                onRetry={reload}
                busy={loading}
              />
            )}
            {waitingLines.length > 0 && (
              <CartNotice
                text={`Not in your account cart yet: ${waitingLines.join(', ')}. We kept ${
                  waitingLines.length === 1 ? 'it' : 'them'
                } on this device.`}
                onRetry={reload}
                busy={loading}
                onDismiss={dropWaitingLines}
              />
            )}

            <div className="flex flex-col gap-[27px]">
              {items.map((item) => (
                <div
                  key={item.id}
                  aria-busy={Boolean(updatingLines[item.id] || removingLines[item.id])}
                  className="box-border flex w-full flex-col gap-[18px] rounded-[36px] border-[1.13px] border-[rgba(199,197,212,0.3)] bg-white p-[18px] sm:flex-row sm:gap-[27px] sm:p-[27px]"
                  style={{ boxShadow: '0px 1.13px 2.25px 0px rgba(0, 0, 0, 0.05)' }}
                >
                  {/* Product Image */}
                  <div className="relative aspect-square w-full shrink-0 overflow-hidden rounded-[26px] bg-[#EEEEF0] sm:h-[180px] sm:w-[180px]">
                    {brokenImages[item.id] ? (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-gray-400">
                        <ImageOffIcon />
                        <span className="text-[12px] font-medium">Image unavailable</span>
                      </div>
                    ) : (
                      <Image
                        src={item.image || PRODUCT_PLACEHOLDER}
                        alt={item.title}
                        fill
                        sizes="(min-width: 640px) 180px, 90vw"
                        className="object-contain"
                        onError={() => setBrokenImages((prev) => ({ ...prev, [item.id]: true }))}
                      />
                    )}
                  </div>

                  {/* Product Info */}
                  <div className="box-border flex min-w-0 flex-1 flex-col justify-between gap-3 sm:h-[180px]">
                    <div className="flex flex-col">
                      {/* Name over price on a phone. Side by side at 375px the
                          27px name wrapped to six lines in a narrow column and
                          the price ran into the card's edge. */}
                      <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                        <div className="flex min-w-0 flex-col">
                          {(item.badge || item.brand) && (
                            <p
                              className="mb-[4px] uppercase text-[#B51A13]"
                              style={{
                                fontFamily: 'var(--font-montserrat), sans-serif',
                                fontSize: '15.75px',
                                lineHeight: '18.9px',
                                fontWeight: 700,
                                letterSpacing: '1.57px',
                              }}
                            >
                              {item.badge || item.brand}
                            </p>
                          )}
                          <h3
                            className="text-brand-blue m-0"
                            style={{
                              fontFamily: 'var(--font-montserrat), sans-serif',
                              fontSize: 'clamp(20px, 5.4vw, 27px)',
                              lineHeight: 1.4,
                              fontWeight: 700,
                            }}
                          >
                            {item.title}
                          </h3>
                        </div>
                        <div className="flex shrink-0 items-end gap-1 whitespace-nowrap">
                          <span
                            className="text-brand-blue mb-[3px]"
                            style={{
                              fontFamily: 'var(--font-montserrat), sans-serif',
                              fontSize: '12px',
                              lineHeight: '37.8px',
                              fontWeight: 700,
                            }}
                          >
                            KES
                          </span>
                          <span
                            className="text-brand-blue"
                            style={{
                              fontFamily: 'var(--font-montserrat), sans-serif',
                              fontSize: '27px',
                              lineHeight: '37.8px',
                              fontWeight: 700,
                            }}
                          >
                            {formatCurrency(Number(item.price))}
                          </span>
                        </div>
                      </div>
                      {item.variant && (
                        <p
                          className="mb-0 mt-[4px] text-[#464652]"
                          style={{
                            fontFamily: 'var(--font-montserrat), sans-serif',
                            fontSize: '18px',
                            lineHeight: '27px',
                            fontWeight: 400,
                          }}
                        >
                          {item.variant}
                        </p>
                      )}
                      <button
                        type="button"
                        onClick={() => setLensItem(item)}
                        disabled={locked || Boolean(removingLines[item.id])}
                        className="text-brand-blue mt-[6px] self-start text-[14px] font-semibold underline underline-offset-2 hover:text-[#1e2361] disabled:opacity-60"
                        style={{ fontFamily: 'var(--font-montserrat), sans-serif' }}
                        aria-label={`Change lenses for ${item.title}`}
                      >
                        Change lenses
                      </button>
                    </div>

                    <div className="mt-auto flex w-full items-center justify-between">
                      {/* Quantity Control */}
                      <div className="box-border flex h-[47.25px] w-[137.25px] items-center justify-between rounded-[11248px] border-[1.13px] border-[rgba(199,197,212,0.2)] bg-[#F3F3F6] px-[9px] py-[4.5px]">
                        <button
                          type="button"
                          onClick={() => updateQuantity(item.id, -1)}
                          disabled={locked || item.quantity <= 1 || removingLines[item.id]}
                          className="text-brand-blue hover:bg-brand-blue/10 flex h-[36px] w-[36px] items-center justify-center rounded-[11248px] bg-white/0 transition-colors disabled:cursor-not-allowed disabled:opacity-40"
                          aria-label={`Decrease quantity for ${item.title}`}
                        >
                          <svg
                            width="12"
                            height="2"
                            viewBox="0 0 12 2"
                            fill="none"
                            xmlns="http://www.w3.org/2000/svg"
                          >
                            <rect width="11.8125" height="1.6875" fill="#2E3192" />
                          </svg>
                        </button>
                        <span
                          className="text-brand-blue text-center"
                          style={{
                            fontFamily: 'var(--font-montserrat), sans-serif',
                            fontSize: '18px',
                            lineHeight: '27px',
                            fontWeight: 400,
                          }}
                        >
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateQuantity(item.id, 1)}
                          disabled={locked || item.quantity >= 100 || removingLines[item.id]}
                          className="text-brand-blue hover:bg-brand-blue/10 flex h-[36px] w-[36px] items-center justify-center rounded-[11248px] bg-white/0 transition-colors disabled:cursor-not-allowed disabled:opacity-40"
                          aria-label={`Increase quantity for ${item.title}`}
                        >
                          <svg
                            width="12"
                            height="12"
                            viewBox="0 0 12 12"
                            fill="none"
                            xmlns="http://www.w3.org/2000/svg"
                          >
                            <path
                              fillRule="evenodd"
                              clipRule="evenodd"
                              d="M6.84375 0.09375H5.15625V5.15625H0.09375V6.84375H5.15625V11.9062H6.84375V6.84375H11.9062V5.15625H6.84375V0.09375Z"
                              fill="#2E3192"
                            />
                          </svg>
                        </button>
                      </div>

                      {/* Remove Button */}
                      <button
                        type="button"
                        onClick={() => removeItem(item.id)}
                        disabled={locked || Boolean(removingLines[item.id])}
                        className="flex items-center gap-[9px] text-[#464652] transition-colors hover:text-red-500 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        <TrashIcon />
                        <span
                          style={{
                            fontFamily: 'var(--font-montserrat), sans-serif',
                            fontSize: '18px',
                            lineHeight: '27px',
                            fontWeight: 400,
                          }}
                        >
                          {removingLines[item.id] ? 'Removing…' : 'Remove'}
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Promo Code Box — only when promo codes are switched on
                (PROMO_CODES_ENABLED; off at launch). */}
            {promoCodesOn && (
              <div
                data-testid="promo-box"
                className="mt-[27px] box-border flex w-full flex-col gap-[13.5px] rounded-[36px] border-[1.13px] border-dashed border-[#C7C5D4] bg-white px-[27px] pb-[27px] pt-[25.88px]"
              >
                <span
                  className="text-brand-blue"
                  style={{
                    fontFamily: 'var(--font-montserrat), sans-serif',
                    fontSize: '15.75px',
                    lineHeight: '18.9px',
                    fontWeight: 700,
                    letterSpacing: '0.79px',
                  }}
                >
                  HAVE A PROMO CODE?
                </span>
                <div className="flex flex-col gap-[18px] sm:flex-row">
                  {promoApplied ? (
                    <div className="box-border flex h-[56.5px] w-full items-center justify-between rounded-[11248px] border border-green-200 bg-green-50 px-4 sm:w-[539.19px]">
                      <span className="text-[15px] font-bold text-green-700">
                        ✓ {promoApplied} applied
                      </span>
                      <button
                        onClick={removePromo}
                        disabled={promoLoading}
                        className="ml-2 text-[14px] font-medium text-gray-400 hover:text-red-500 disabled:opacity-60"
                      >
                        Remove
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="box-border flex h-[56.5px] w-full shrink-0 items-center rounded-[11248px] border-[1.13px] border-[#C7C5D4] bg-[#F3F3F6] px-[27px] sm:w-[539.19px]">
                        <input
                          type="text"
                          value={promoInput}
                          onChange={(e) => setPromoInput(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && applyPromo()}
                          placeholder="Enter code"
                          className="w-full bg-transparent text-[#6B7280] outline-none"
                          style={{
                            fontFamily: 'var(--font-montserrat), sans-serif',
                            fontSize: '18px',
                            lineHeight: '100%',
                            fontWeight: 400,
                          }}
                        />
                      </div>
                      <button
                        onClick={applyPromo}
                        disabled={promoLoading}
                        className="hover:bg-brand-blue-deep bg-brand-blue box-border flex h-[56.25px] w-full shrink-0 items-center justify-center rounded-[11248px] text-white transition-colors disabled:opacity-60 sm:w-[122.56px]"
                        style={{
                          fontFamily: 'var(--font-montserrat), sans-serif',
                          fontSize: '18px',
                          lineHeight: '27px',
                          fontWeight: 400,
                        }}
                      >
                        {promoLoading ? '…' : 'APPLY'}
                      </button>
                    </>
                  )}
                  {promoError && (
                    <p className="mt-2 text-[12px] font-medium text-red-500">{promoError}</p>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Right Column - Order Summary */}
          <div className="w-full shrink-0 lg:w-[450px]">
            <div className="box-border flex flex-col gap-[28px] rounded-[28px] border-[1.13px] border-[rgba(199,197,212,0.3)] bg-white p-5 sm:gap-[36px] sm:rounded-[36px] sm:p-[36px]">
              <h2
                className="text-brand-blue m-0"
                style={{
                  fontFamily: 'var(--font-montserrat), sans-serif',
                  fontSize: '27px',
                  lineHeight: '37.8px',
                  fontWeight: 700,
                }}
              >
                Order Summary
              </h2>

              <div
                className={`flex flex-col gap-[18px] ${repricing ? 'opacity-50' : ''}`}
                aria-busy={repricing}
              >
                <div className="flex items-center justify-between">
                  <span
                    className="text-[#464652]"
                    style={{
                      fontFamily: 'var(--font-montserrat), sans-serif',
                      fontSize: '18px',
                      lineHeight: '27px',
                      fontWeight: 400,
                    }}
                  >
                    Subtotal
                  </span>
                  <span
                    className="text-brand-blue"
                    style={{
                      fontFamily: 'var(--font-montserrat), sans-serif',
                      fontSize: '18px',
                      lineHeight: '27px',
                      fontWeight: 400,
                    }}
                  >
                    KES {formatCurrency(subtotal)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span
                    className="text-[#464652]"
                    style={{
                      fontFamily: 'var(--font-montserrat), sans-serif',
                      fontSize: '18px',
                      lineHeight: '27px',
                      fontWeight: 400,
                    }}
                  >
                    Delivery
                  </span>
                  <span
                    className="text-brand-blue"
                    style={{
                      fontFamily: 'var(--font-montserrat), sans-serif',
                      fontSize: '18px',
                      lineHeight: '27px',
                      fontWeight: 400,
                    }}
                  >
                    {feeStatus === 'loading' ? (
                      <Skeleton className="h-[24px] w-[80px]" />
                    ) : feeStatus === 'failed' ? (
                      'Shown at checkout'
                    ) : shippingKes === 0 ? (
                      'FREE'
                    ) : (
                      `KES ${formatCurrency(shippingKes)}`
                    )}
                  </span>
                </div>
                {items.length > 0 && feeStatus === 'ready' && freeOverKes != null && (
                  <div
                    className="flex flex-col gap-[6px]"
                    style={{ fontFamily: 'var(--font-montserrat), sans-serif' }}
                  >
                    <p className="m-0 text-[14px] text-[#464652]">
                      {remainingForFree > 0
                        ? `Add KES ${formatCurrency(remainingForFree)} more for free delivery.`
                        : 'You qualify for free delivery.'}
                    </p>
                    <div
                      className="h-[6px] w-full overflow-hidden rounded-full bg-[#F3F3F6]"
                      role="progressbar"
                      aria-label="Progress to free delivery"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(
                        Math.min(100, (subtotal / Math.max(1, freeOverKes)) * 100),
                      )}
                    >
                      <div
                        className="bg-brand-blue h-full rounded-full"
                        style={{
                          width: `${Math.min(100, (subtotal / Math.max(1, freeOverKes)) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <span
                    className="text-[#464652]"
                    style={{
                      fontFamily: 'var(--font-montserrat), sans-serif',
                      fontSize: '18px',
                      lineHeight: '27px',
                      fontWeight: 400,
                    }}
                  >
                    VAT (16%)
                  </span>
                  <span
                    className="text-brand-blue"
                    style={{
                      fontFamily: 'var(--font-montserrat), sans-serif',
                      fontSize: '18px',
                      lineHeight: '27px',
                      fontWeight: 400,
                    }}
                  >
                    KES {formatCurrency(estimatedTax)}
                  </span>
                </div>
                {promoDiscount > 0 && (
                  <div className="flex items-center justify-between">
                    <span
                      className="font-medium text-green-600"
                      style={{
                        fontFamily: 'var(--font-montserrat), sans-serif',
                        fontSize: '18px',
                        lineHeight: '27px',
                        fontWeight: 400,
                      }}
                    >
                      Promo ({promoApplied})
                    </span>
                    <span
                      className="font-medium text-green-600"
                      style={{
                        fontFamily: 'var(--font-montserrat), sans-serif',
                        fontSize: '18px',
                        lineHeight: '27px',
                        fontWeight: 400,
                      }}
                    >
                      - KES {formatCurrency(promoDiscount)}
                    </span>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between">
                <span
                  className="text-brand-blue"
                  style={{
                    fontFamily: 'var(--font-montserrat), sans-serif',
                    fontSize: '27px',
                    lineHeight: '37.8px',
                    fontWeight: 700,
                  }}
                >
                  Total
                  {feeStatus !== 'ready' && (
                    <span className="block text-[14px] font-medium leading-[20px]">
                      {' '}
                      before delivery
                    </span>
                  )}
                </span>
                <div className="flex items-end gap-1">
                  <span
                    className="text-brand-blue mb-[4px]"
                    style={{
                      fontFamily: 'var(--font-montserrat), sans-serif',
                      fontSize: '18px',
                      lineHeight: '37.8px',
                      fontWeight: 700,
                    }}
                  >
                    KES
                  </span>
                  <span
                    className="text-brand-blue"
                    style={{
                      fontFamily: 'var(--font-montserrat), sans-serif',
                      fontSize: '27px',
                      lineHeight: '37.8px',
                      fontWeight: 700,
                    }}
                  >
                    {formatCurrency(total)}
                  </span>
                </div>
              </div>

              <Link
                href="/checkout"
                className="bg-brand-blue hover:bg-brand-blue-deep box-border flex h-[60px] w-full items-center justify-center gap-3 whitespace-nowrap rounded-[11248px] px-6 text-white transition-colors sm:h-[76px] sm:gap-[13.5px]"
              >
                <span
                  className="text-[17px] leading-[26px] sm:text-[20.25px] sm:leading-[30.38px]"
                  style={{
                    fontFamily: 'var(--font-poppins), sans-serif',
                    fontWeight: 700,
                  }}
                >
                  Proceed to Checkout
                </span>
                <svg
                  className="h-[18px] w-[18px]"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3"
                  viewBox="0 0 24 24"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M14 5l7 7m0 0l-7 7m7-7H3" />
                </svg>
              </Link>

              <div className="flex flex-col gap-[18px]">
                <div className="flex items-center gap-[13.5px]">
                  <div className="text-brand-blue">
                    <ShieldCheckIcon />
                  </div>
                  <span
                    className="text-[#464652]"
                    style={{
                      fontFamily: 'var(--font-montserrat), sans-serif',
                      fontSize: '13.5px',
                      lineHeight: '16.2px',
                      fontWeight: 500,
                    }}
                  >
                    Secure checkout
                  </span>
                </div>
                <div className="flex items-center gap-[13.5px]">
                  <div className="text-brand-blue">
                    <svg
                      className="text-brand-blue h-5 w-6 lg:h-[18px] lg:w-[25px]"
                      viewBox="0 0 25 18"
                      fill="none"
                      xmlns="http://www.w3.org/2000/svg"
                    >
                      <path
                        d="M5 16C4.16667 16 3.45833 15.7083 2.875 15.125C2.29167 14.5417 2 13.8333 2 13H0V2C0 1.45 0.195833 0.979167 0.5875 0.5875C0.979167 0.195833 1.45 0 2 0H16V4H19L22 8V13H20C20 13.8333 19.7083 14.5417 19.125 15.125C18.5417 15.7083 17.8333 16 17 16C16.1667 16 15.4583 15.7083 14.875 15.125C14.2917 14.5417 14 13.8333 14 13H8C8 13.8333 7.70833 14.5417 7.125 15.125C6.54167 15.7083 5.83333 16 5 16ZM5 14C5.28333 14 5.52083 13.9042 5.7125 13.7125C5.90417 13.5208 6 13.2833 6 13C6 12.7167 5.90417 12.4792 5.7125 12.2875C5.52083 12.0958 5.28333 12 5 12C4.71667 12 4.47917 12.0958 4.2875 12.2875C4.09583 12.4792 4 12.7167 4 13C4 13.2833 4.09583 13.5208 4.2875 13.7125C4.47917 13.9042 4.71667 14 5 14ZM2 11H2.8C3.08333 10.7 3.40833 10.4583 3.775 10.275C4.14167 10.0917 4.55 10 5 10C5.45 10 5.85833 10.0917 6.225 10.275C6.59167 10.4583 6.91667 10.7 7.2 11H14V2H2V11ZM17 14C17.2833 14 17.5208 13.9042 17.7125 13.7125C17.9042 13.5208 18 13.2833 18 13C18 12.7167 17.9042 12.4792 17.7125 12.2875C17.5208 12.0958 17.2833 12 17 12C16.7167 12 16.4792 12.0958 16.2875 12.2875C16.0958 12.4792 16 12.7167 16 13C16 13.2833 16.0958 13.5208 16.2875 13.7125C16.4792 13.9042 16.7167 14 17 14ZM16 9H20.25L18 6H16V9Z"
                        fill="currentColor"
                      />
                    </svg>
                  </div>
                  <span
                    className="text-[#464652]"
                    style={{
                      fontFamily: 'var(--font-montserrat), sans-serif',
                      fontSize: '13.5px',
                      lineHeight: '16.2px',
                      fontWeight: 500,
                    }}
                  >
                    Standard delivery countrywide
                    {deliveryStatus === 'ready' && (
                      <>
                        , KES {formatCurrency(deliverySettings.flatFeeKes)}
                        {deliverySettings.freeOverKes != null &&
                          ` · free over KES ${formatCurrency(deliverySettings.freeOverKes)}`}
                        {deliverySettings.nairobiSameDay && ' · same-day in Nairobi'}
                      </>
                    )}
                  </span>
                </div>
                <div className="flex items-center gap-[13.5px]">
                  <div className="text-brand-blue">
                    <ArrowRotateIcon />
                  </div>
                  <span
                    className="text-[#464652]"
                    style={{
                      fontFamily: 'var(--font-montserrat), sans-serif',
                      fontSize: '13.5px',
                      lineHeight: '16.2px',
                      fontWeight: 500,
                    }}
                  >
                    Damaged or incorrect items put right
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default function Page() {
  return <Cart />;
}
