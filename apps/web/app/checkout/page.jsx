'use client';

import React, { useState, useEffect, useRef } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCart } from '@/context/CartContext';
import EmptyCartState from '@/components/ui/EmptyCartState';
import LoadFailedState from '@/components/ui/LoadFailedState';
import { Skeleton } from '@/components/ui/Skeleton';
import CartSkeleton from '@/components/cart/CartSkeleton';
import FieldMessage, { fieldState } from '@/components/checkout/FieldMessage';
import OrderSentScreen from '@/components/checkout/OrderSentScreen';
import RetryNote from '@/components/checkout/RetryNote';
import UnpaidOrderNotice from '@/components/orders/UnpaidOrderNotice';
import { useAuth } from '@/context/AuthContext';
import { api } from '@/lib/api';
import { formatKesNumber } from '@optex/ui/lib/format';
import { kes } from '@/lib/money';
import { KENYA_COUNTIES } from '@/lib/kenya-counties';
import { splitFullName } from '@/lib/full-name';
// Delivery fee is admin-configurable (migration 0058) and mirrors the server's
// `delivery_fee_kes`: flat fee, free over a threshold, 0 for branch pickup.
// Shared with the cart page. See `lib/delivery.js`.
// SPEC-12 F: delivery zones, pickup stations and same-day (`quoteDelivery`
// mirrors the server's `delivery_quote`; with no zone it is the flat fee).
import { placeLine, quoteDelivery, useDeliveryOptions, useDeliverySettings } from '@/lib/delivery';
import { normalizeKenyanPhone, KENYAN_PHONE_HINT } from '@/lib/phone';
import {
  isPayable,
  paymentErrorMessage,
  paymentState,
  useNow,
  usePaymentsConfig,
} from '@/lib/payments';
import { findLostOrder } from '@/lib/lost-order';
import { MPESA_NOT_SENT, mpesaPromptUnknown, outcomeUnknown } from '@/lib/request-outcome';
import { PRODUCT_PLACEHOLDER } from '@/lib/product-image';
import TestModeBanner from '@/components/payments/TestModeBanner';
import OrderPaymentPanel from '@/components/payments/OrderPaymentPanel';

const CaretUpIcon = () => (
  <svg
    className="h-5 w-5 text-gray-400"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    viewBox="0 0 24 24"
  >
    <path strokeLinecap="round" strokeLinejoin="round" d="M5 15l7-7 7 7" />
  </svg>
);

const CaretDownIcon = () => (
  <svg
    className="h-5 w-5 text-gray-400"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    viewBox="0 0 24 24"
  >
    <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
  </svg>
);

const TruckIcon = () => (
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
);

const DeliveryIcon = () => (
  <svg
    className="text-brand-blue h-5 w-6 lg:h-[18px] lg:w-[23px]"
    viewBox="0 0 23 18"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
  >
    <path
      d="M8.45 11.5C8.85 11.9 9.36667 12.0958 10 12.0875C10.6333 12.0792 11.1 11.85 11.4 11.4L17 3L8.6 8.6C8.15 8.9 7.9125 9.35833 7.8875 9.975C7.8625 10.5917 8.05 11.1 8.45 11.5ZM10 0C10.9833 0 11.9292 0.1375 12.8375 0.4125C13.7458 0.6875 14.6 1.1 15.4 1.65L13.5 2.85C12.95 2.56667 12.3792 2.35417 11.7875 2.2125C11.1958 2.07083 10.6 2 10 2C7.78333 2 5.89583 2.77917 4.3375 4.3375C2.77917 5.89583 2 7.78333 2 10C2 10.7 2.09583 11.3917 2.2875 12.075C2.47917 12.7583 2.75 13.4 3.1 14H16.9C17.2833 13.3667 17.5625 12.7083 17.7375 12.025C17.9125 11.3417 18 10.6333 18 9.9C18 9.3 17.9292 8.71667 17.7875 8.15C17.6458 7.58333 17.4333 7.03333 17.15 6.5L18.35 4.6C18.85 5.38333 19.2458 6.21667 19.5375 7.1C19.8292 7.98333 19.9833 8.9 20 9.85C20.0167 10.8 19.9083 11.7083 19.675 12.575C19.4417 13.4417 19.1 14.2667 18.65 15.05C18.4667 15.35 18.2167 15.5833 17.9 15.75C17.5833 15.9167 17.25 16 16.9 16H3.1C2.75 16 2.41667 15.9167 2.1 15.75C1.78333 15.5833 1.53333 15.35 1.35 15.05C0.916667 14.3 0.583333 13.5042 0.35 12.6625C0.116667 11.8208 0 10.9333 0 10C0 8.61667 0.2625 7.32083 0.7875 6.1125C1.3125 4.90417 2.02917 3.84583 2.9375 2.9375C3.84583 2.02917 4.90833 1.3125 6.125 0.7875C7.34167 0.2625 8.63333 0 10 0Z"
      fill="currentColor"
    />
  </svg>
);

const PaymentIcon = () => (
  <svg
    className="text-brand-blue h-4 w-6 lg:h-[16px] lg:w-[22px]"
    viewBox="0 0 22 16"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
  >
    <path
      d="M13 9C12.1667 9 11.4583 8.70833 10.875 8.125C10.2917 7.54167 10 6.83333 10 6C10 5.16667 10.2917 4.45833 10.875 3.875C11.4583 3.29167 12.1667 3 13 3C13.8333 3 14.5417 3.29167 15.125 3.875C15.7083 4.45833 16 5.16667 16 6C16 6.83333 15.7083 7.54167 15.125 8.125C14.5417 8.70833 13.8333 9 13 9ZM6 12C5.45 12 4.97917 11.8042 4.5875 11.4125C4.19583 11.0208 4 10.55 4 10V2C4 1.45 4.19583 0.979167 4.5875 0.5875C4.97917 0.195833 5.45 0 6 0H20C20.55 0 21.0208 0.195833 21.4125 0.5875C21.8042 0.979167 22 1.45 22 2V10C22 10.55 21.8042 11.0208 21.4125 11.4125C21.0208 11.8042 20.55 12 20 12H6ZM8 10H18C18 9.45 18.1958 8.97917 18.5875 8.5875C18.9792 8.19583 19.45 8 20 8V4C19.45 4 18.9792 3.80417 18.5875 3.4125C18.1958 3.02083 18 2.55 18 2H8C8 2.55 7.80417 3.02083 7.4125 3.4125C7.02083 3.80417 6.55 4 6 4V8C6.55 8 7.02083 8.19583 7.4125 8.5875C7.80417 8.97917 8 9.45 8 10ZM19 16H2C1.45 16 0.979167 15.8042 0.5875 15.4125C0.195833 15.0208 0 14.55 0 14V3H2V14H19V16ZM6 10V2V10Z"
      fill="currentColor"
    />
  </svg>
);

const PAYMENT_METHODS = [
  // Contract C8: cash on delivery is back, offered first whenever
  // `GET /payments/config` lists it.
  {
    id: 'cod',
    label: 'Cash on delivery — pay when your order arrives',
    description: 'Pay the courier in cash, or pay at the branch when you collect',
    value: 'cod',
  },
  {
    id: 'mpesa',
    label: 'M-Pesa',
    description: 'Pay via Safaricom M-Pesa STK Push',
    value: 'mpesa',
  },
  {
    id: 'pesapal',
    label: 'Pesapal',
    description: 'Pay via Pesapal (card, bank, mobile)',
    value: 'pesapal',
  },
];

/** Neither the answer to "Place Order" nor the check after it came back. */
const MAYBE_PLACED = {
  text: 'We could not confirm your order, and it may have gone through. Please look at your orders before you try again.',
  orders: true,
};

const FIELD_IDS = {
  branch: 'pickup-branch',
  station: 'pickup-station',
  firstName: 'checkout-firstName',
  address: 'checkout-address',
  city: 'checkout-city',
  phone: 'checkout-phone',
  county: 'checkout-county',
};

export default function Page() {
  const router = useRouter();
  const {
    items,
    cartView,
    loading: cartLoading,
    loadFailed: cartLoadFailed,
    reload: reloadCart,
    refresh: refreshCart,
    waitingLines,
    updatingLines,
    removingLines,
  } = useCart();
  const { user, loading: authLoading } = useAuth();
  // Effects below key on the id: Supabase issues a new user object on every
  // token refresh, which used to re-run them (and re-prefill the form).
  const userId = user?.id ?? null;
  const paymentsConfig = usePaymentsConfig();
  // Offered methods, in the API's order (COD first when enabled). Until the
  // config arrives the long-standing online methods are shown.
  const offeredMethods = PAYMENT_METHODS.filter((pm) =>
    paymentsConfig.methods.includes(pm.value),
  ).sort(
    (a, b) => paymentsConfig.methods.indexOf(a.value) - paymentsConfig.methods.indexOf(b.value),
  );
  // Once an order exists, checkout turns into its payment screen: the cart is
  // already emptied server-side, and a second "Place order" would create a
  // duplicate. Payment errors stay on this screen instead of being navigated
  // away from.
  const [placed, setPlaced] = useState(null); // { order, reference, error, unsure, recovered }
  // The order exists and its next screen is being fetched: { order, method }.
  const [sent, setSent] = useState(null);
  const now = useNow(Boolean(placed));

  const [activeStep, setActiveStep] = useState(1);
  const [shipping, setShipping] = useState({
    firstName: '',
    lastName: '',
    phone: '',
    address: '',
    city: '',
    county: '',
    postal: '',
  });
  const [paymentMethod, setPaymentMethod] = useState('mpesa');
  const [methodTouched, setMethodTouched] = useState(false);
  // Default to the first offered method (COD when enabled) until the customer
  // picks one themselves.
  useEffect(() => {
    if (!paymentsConfig.loaded || methodTouched) return;
    const first = offeredMethods[0]?.value;
    if (first && first !== paymentMethod) setPaymentMethod(first);
  }, [paymentsConfig.loaded, methodTouched, offeredMethods, paymentMethod]);
  const [loading, setLoading] = useState(false);
  // Asking what became of an order whose answer was lost.
  const [checking, setChecking] = useState(false);
  // About the order as a whole, shown by the button: { text, orders? }.
  const [error, setError] = useState(null);
  // About one field of step 1, shown under it: { field, wrong: [], text }.
  const [problem, setProblem] = useState(null);
  const sendingRef = useRef(false);
  const doubtRef = useRef(false);
  const [brokenImages, setBrokenImages] = useState({});

  // Bring the field to the customer: Place Order is far below it on a phone.
  useEffect(() => {
    if (!problem) return;
    const field = document.getElementById(FIELD_IDS[problem.field]);
    field?.focus({ preventScroll: true });
    field?.scrollIntoView({ block: 'center' });
  }, [problem]);

  // The answer to a tap on Place Order must not need scrolling to.
  const errorRef = useRef(null);
  useEffect(() => {
    if (!error) return;
    errorRef.current?.focus({ preventScroll: true });
    errorRef.current?.scrollIntoView({ block: 'center' });
  }, [error]);

  // The payment screen replaces the form in place, and the customer is at its
  // foot: on a phone they saw the page footer instead of "Check your phone".
  const placedHeadingRef = useRef(null);
  const screen = placed ? 'placed' : sent ? 'sent' : 'form';
  useEffect(() => {
    if (screen === 'form') return;
    window.scrollTo({ top: 0, behavior: 'instant' });
    placedHeadingRef.current?.focus({ preventScroll: true });
  }, [screen]);

  // Back from Pesapal, a browser may show this page exactly as it was left.
  useEffect(() => {
    if (!sent) return undefined;
    const onShow = (e) => {
      if (e.persisted) setPlaced({ order: sent.order, reference: null, error: '' });
    };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, [sent]);

  // P-10: branch pickup. `place_order` has always zero-rated shipping for
  // `deliveryOption: 'pickup'` — this page just hardcoded `'delivery'` and
  // offered no way to choose, so an optician with branches sold no
  // collect-in-store and every customer paid a fee they could have avoided.
  //
  // If the branch list fails, delivery still works, and a note says why
  // collecting is not offered.
  const [deliveryOption, setDeliveryOption] = useState('delivery');
  const [branches, setBranches] = useState([]);
  const [branchesFailed, setBranchesFailed] = useState(false);
  const [branchesRun, setBranchesRun] = useState(0);
  const [pickupBranchId, setPickupBranchId] = useState('');
  const isPickup = deliveryOption === 'pickup';
  const pickupBranch = branches.find((b) => b.id === pickupBranchId) ?? null;
  // SPEC-12 F: courier pickup station and same-day home delivery. Both only
  // appear once the owner configures zones; until then nothing here changes.
  const [pickupStationId, setPickupStationId] = useState('');
  const [sameDay, setSameDay] = useState(false);
  const isStation = deliveryOption === 'station';
  // Collected (branch or station): name and phone, no street address.
  const isCollect = isPickup || isStation;

  // Saved addresses. `selectedAddressId === null` means "typing a new one" —
  // the only state that matters for whether the free-text form or a saved
  // card is driving `shipping`. Starts empty/null so a customer with no
  // saved addresses sees exactly today's plain form, unchanged.
  const [savedAddresses, setSavedAddresses] = useState([]);
  const [selectedAddressId, setSelectedAddressId] = useState(null);
  const [saveAddress, setSaveAddress] = useState(false);
  // Richer profile data (full_name, phone) than the auth session alone
  // carries — see the prefill effect below.
  const [profile, setProfile] = useState(null);
  const [addressesLoaded, setAddressesLoaded] = useState(false);
  const [addressesFailed, setAddressesFailed] = useState(false);
  const [addressesRun, setAddressesRun] = useState(0);
  // What the customer has typed is never replaced by an answer that comes late.
  const typedRef = useRef(false);
  // The account's own name and phone fill gaps, but not in a saved address that
  // was opened for correction.
  const prefillRef = useRef(true);

  function setField(name, value) {
    typedRef.current = true;
    setShipping((s) => ({ ...s, [name]: value }));
    setProblem(null);
  }

  // H-3 FIX: guard on authLoading so we don't redirect while the session is
  // still being resolved (user starts as undefined, not null, during load).
  useEffect(() => {
    if (!authLoading && user === null) router.push('/login?redirect=/checkout');
  }, [authLoading, user, router]);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    api.addresses
      .listMine()
      .then((list) => {
        if (cancelled) return;
        setSavedAddresses(list);
        setAddressesFailed(false);
        const preferred = list.find((a) => a.is_default) ?? list[0];
        if (preferred) {
          if (!typedRef.current) selectSavedAddress(preferred);
        } else {
          // No saved addresses yet — offer to save the one they're about to
          // type, since there's nothing to pick from instead.
          setSaveAddress(true);
        }
      })
      .catch((err) => {
        console.error('Failed to load saved addresses:', err);
        if (!cancelled) setAddressesFailed(true);
      })
      .finally(() => {
        if (!cancelled) setAddressesLoaded(true);
      });
    return () => {
      cancelled = true;
    };
    // Deliberately keyed on the user id alone — `selectSavedAddress` is
    // re-created every render but only ever called with the fetched list here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, addressesRun]);

  // The account's own name/phone from `customers` (`GET /me`), which can
  // differ from — and is more current than — `user.user_metadata`, a value
  // fixed at signup and never updated after. Used below to prefill a blank
  // shipping form.
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    api.account
      .me()
      .then((me) => {
        if (!cancelled) setProfile(me);
      })
      .catch((err) => console.error('Could not load account profile:', err));
    return () => {
      cancelled = true;
    };
  }, [userId]);

  useEffect(() => {
    api.branches
      .list()
      .then((rows) => {
        setBranches(rows ?? []);
        setBranchesFailed(false);
      })
      .catch((err) => {
        console.error('[checkout] branch list failed:', err);
        setBranchesFailed(true);
      });
  }, [branchesRun]);

  // Fill a still-blank shipping form from the account's own details, so a
  // customer with no saved address does not land on a form that looks
  // disconnected from the account they are signed into. Only ever fills a
  // field that is still empty — never overwrites a saved address's values or
  // anything the customer has already typed — and re-runs harmlessly once
  // `profile` resolves after `user.user_metadata` already seeded a first pass.
  useEffect(() => {
    if (!user || !addressesLoaded || selectedAddressId !== null || !prefillRef.current) return;
    const { firstName, lastName } = splitFullName(
      profile?.full_name ?? user.user_metadata?.full_name,
    );
    const phone = profile?.phone ?? '';
    if (!firstName && !lastName && !phone) return;
    setShipping((s) => ({
      ...s,
      firstName: s.firstName || firstName,
      lastName: s.lastName || lastName,
      phone: s.phone || phone,
    }));
    // `user` is read for its signup metadata only; keyed on the id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, profile, addressesLoaded, selectedAddressId]);

  /** Populates the shipping form from a saved address and marks it selected. */
  function selectSavedAddress(addr) {
    setSelectedAddressId(addr.id);
    setProblem(null);
    const [firstName, ...rest] = addr.name.split(' ');
    setShipping({
      firstName: firstName ?? '',
      lastName: rest.join(' '),
      phone: addr.phone,
      address: addr.address,
      city: addr.city,
      county: addr.county,
      postal: addr.postal ?? '',
    });
  }

  /**
   * Switches to a blank free-text form, e.g. for a first-time delivery
   * address. "Blank" still means the account's own name/phone, same as the
   * initial no-saved-addresses case above — a customer adding a second
   * address is not typing their own name again, only the new location.
   */
  function startNewAddress() {
    prefillRef.current = true;
    setSelectedAddressId(null);
    setProblem(null);
    const { firstName, lastName } = splitFullName(
      profile?.full_name ?? user?.user_metadata?.full_name,
    );
    setShipping({
      firstName,
      lastName,
      phone: profile?.phone ?? '',
      address: '',
      city: '',
      county: '',
      postal: '',
    });
  }

  // The promo the customer applied in the cart has to survive to here, and be
  // charged. This page previously did not reference promos at all: it summed
  // the lines, added VAT on the undiscounted subtotal, and submitted an order
  // with no `promoCode` — so a customer who applied a code saw a saving in the
  // cart, no mention of it here, and paid full price.
  //
  // `cartView` is the server's own computation and already has the discount in
  // it, so the summary below now matches what `place_order` will charge. The
  // code itself is sent with the order (see `handlePlaceOrder`); the server
  // revalidates and recomputes it rather than trusting these numbers.
  const localSubtotal = items.reduce((sum, item) => sum + Number(item.price) * item.quantity, 0);
  const subtotal = cartView ? Number(cartView.subtotalKes) : localSubtotal;
  // Only sent while promo codes are switched on (none at launch).
  const promoCode = paymentsConfig.promoCodes ? (cartView?.promo?.code ?? null) : null;
  const promoDiscount = cartView ? Number(cartView.discountKes) : 0;
  const {
    settings: deliverySettings,
    status: settingsStatus,
    reload: reloadSettings,
  } = useDeliverySettings();
  const {
    options: deliveryOptions,
    status: optionsStatus,
    reload: reloadOptions,
  } = useDeliveryOptions();
  const stations = deliveryOptions.stations ?? [];
  const pickupStation = stations.find((s) => s.id === pickupStationId) ?? null;
  // Home delivery to the address county, without same-day (the option card).
  const homeDeliveryFeeKes = quoteDelivery(deliverySettings, deliveryOptions, subtotal, {
    option: 'delivery',
    county: shipping.county,
  }).feeKes;
  const deliveryQuote = quoteDelivery(deliverySettings, deliveryOptions, subtotal, {
    option: deliveryOption,
    county: shipping.county,
    stationId: pickupStationId,
    sameDay,
  });
  const shippingKes = deliveryQuote.feeKes;
  const vat = cartView
    ? Number(cartView.vatKes)
    : +(Math.max(0, localSubtotal - promoDiscount) * 0.16).toFixed(2);
  // Without delivery while that is not known; the label says so.
  const total = +(Math.max(0, subtotal - promoDiscount) + vat + (shippingKes ?? 0)).toFixed(2);

  const deliveryStatuses = [settingsStatus, optionsStatus];
  // 'ready' | 'loading' | 'failed' | 'choose' (no pickup station picked yet).
  // Only at 'ready' may the page say what delivery and the order cost.
  const feeStatus = isPickup
    ? 'ready'
    : deliveryStatuses.includes('failed')
      ? 'failed'
      : deliveryStatuses.includes('loading')
        ? 'loading'
        : shippingKes === null
          ? 'choose'
          : 'ready';
  const homeFeeKnown = settingsStatus === 'ready' && optionsStatus === 'ready';
  const cartChanging =
    Object.keys(updatingLines).length > 0 || Object.keys(removingLines).length > 0;

  const recipientName = `${shipping.firstName} ${shipping.lastName}`.trim();

  /** What is wrong with step 1, or null. The limits are the API's own. */
  function addressProblem() {
    if (isPickup && !pickupBranch) {
      const text = 'Please choose the branch you want to collect from.';
      return { field: 'branch', wrong: ['branch'], text };
    }
    if (isStation && !pickupStation) {
      const text = 'Please choose the pickup station you want to collect from.';
      return { field: 'station', wrong: ['station'], text };
    }
    // One name is enough: plenty of people go by a single name.
    const wrong = [];
    if (recipientName.length < 2) wrong.push('firstName');
    if (!isCollect && shipping.address.trim().length < 3) wrong.push('address');
    if (!isCollect && shipping.city.trim().length < 2) wrong.push('city');
    if (!shipping.phone?.trim()) wrong.push('phone');
    if (!isCollect && !shipping.county) wrong.push('county');
    if (wrong.length > 0) {
      return {
        field: wrong[0],
        wrong,
        text: isCollect
          ? 'Please give us a name and phone number for collection.'
          : 'Please complete the shipping address fields.',
      };
    }
    // M-Pesa prompts, courier calls and collection SMS all need a reachable
    // Kenyan mobile number, so it is checked before an order exists rather
    // than failing at the STK push afterwards.
    if (!normalizeKenyanPhone(shipping.phone)) {
      return { field: 'phone', wrong: ['phone'], text: KENYAN_PHONE_HINT };
    }
    return null;
  }

  /** Opens step 1 at the field. A saved address is opened as a form to correct. */
  function showProblem(found) {
    setError(null);
    setProblem(found);
    setActiveStep(1);
    if (!isCollect && selectedAddressId !== null) {
      prefillRef.current = false;
      setSelectedAddressId(null);
    }
  }

  function continueTo(step) {
    const found = addressProblem();
    if (found) showProblem(found);
    else setActiveStep(step);
  }

  /** An order exists: go on to its payment, or to the order itself. */
  function carryOn(order) {
    doubtRef.current = false;
    if (isPayable(order)) {
      setPlaced({ order, reference: null, error: '', recovered: true });
    } else {
      setSent({ order, method: 'cod' });
      router.push(`/order-confirmation/${order.id}`);
    }
    void refreshCart();
  }

  async function handlePlaceOrder() {
    if (sendingRef.current) return;
    if (!user) {
      router.push('/login?redirect=/checkout');
      return;
    }
    const found = addressProblem();
    if (found) {
      showProblem(found);
      return;
    }
    if (!offeredMethods.some((pm) => pm.value === paymentMethod)) {
      setError({ text: 'Please choose a payment method.' });
      setActiveStep(3);
      return;
    }

    sendingRef.current = true;
    setLoading(true);
    setProblem(null);
    setError(null);
    try {
      await placeOrder(normalizeKenyanPhone(shipping.phone));
    } finally {
      sendingRef.current = false;
      setLoading(false);
      setChecking(false);
    }
  }

  async function placeOrder(phone) {
    // An earlier try got no answer. Ask what became of it before sending again:
    // a second order is worse than a short wait.
    if (doubtRef.current) {
      setChecking(true);
      const lost = await findLostOrder();
      if (lost.outcome === 'placed') return carryOn(lost.order);
      if (lost.outcome === 'unknown') return setError(MAYBE_PLACED);
      setChecking(false);
    }

    let order;
    try {
      // The server reads the customer's cart from the DB and recomputes every
      // amount. No prices or totals are trusted from the client.
      const result = await api.orders.checkout({
        paymentMethod,
        deliveryOption,
        // SPEC-12 F: the server re-checks both and prices them.
        ...(isStation ? { pickupStationId } : {}),
        ...(deliveryOption === 'delivery' && deliveryQuote.sameDay ? { sameDay: true } : {}),
        // Without this the applied code never reached `place_order` and the
        // customer was billed the undiscounted total.
        ...(promoCode ? { promoCode } : {}),
        // `shippingAddress` is required by the API for every option. For a
        // collection it records where, under the customer's own name and phone.
        // `branches` carries only `name` and one free-text `address`, so the
        // branch name fills city and county and the street detail goes in
        // `address`, where fulfilment reads it.
        shippingAddress: isStation
          ? {
              name: recipientName,
              phone,
              address: `Collect at ${pickupStation.provider} ${pickupStation.name} — ${pickupStation.address}`,
              city: pickupStation.name,
              county: pickupStation.zoneName,
            }
          : isPickup
            ? {
                name: recipientName,
                phone,
                address: pickupBranch.address
                  ? `Collect at Optex ${pickupBranch.name} — ${pickupBranch.address}`
                  : `Collect at Optex ${pickupBranch.name}`,
                city: pickupBranch.name,
                county: pickupBranch.name,
              }
            : {
                name: recipientName,
                phone,
                address: shipping.address,
                city: shipping.city,
                county: shipping.county,
                postal: shipping.postal || undefined,
              },
      });
      order = result.order;
    } catch (err) {
      console.error('checkout error:', err);
      const lostAnswer = outcomeUnknown(err);
      if (lostAnswer) doubtRef.current = true;
      if (doubtRef.current) {
        setChecking(true);
        const lost = await findLostOrder({ settleMs: lostAnswer ? 3000 : 0 });
        if (lost.outcome === 'placed') return carryOn(lost.order);
        if (lost.outcome === 'unknown') return setError(MAYBE_PLACED);
      }
      setError({
        text: paymentErrorMessage(err, 'Your order was not placed. Please try again.'),
        orders: err?.code === 'TOO_MANY_PENDING_ORDERS',
      });
      return undefined;
    }

    // From here the order exists. Say so at once: `place_order` has emptied the
    // cart, and this page used to answer with "Your cart is empty".
    doubtRef.current = false;
    setSent({ order, method: paymentMethod });
    void refreshCart();

    // Save the address for next time, if asked. Never for a collection: that
    // address is a shop's. A failure here must not get in the way of the order.
    const saving =
      !isCollect && selectedAddressId === null && saveAddress
        ? api.addresses
            .create({
              name: recipientName,
              phone: shipping.phone,
              address: shipping.address,
              city: shipping.city,
              county: shipping.county,
              postal: shipping.postal || undefined,
              // The first saved address becomes the default.
              isDefault: savedAddresses.length === 0,
            })
            .catch((err) => console.error('Could not save address for next time:', err))
        : null;

    if (paymentMethod === 'mpesa') {
      // Then stay on the payment screen: it waits with a countdown, and keeps
      // an error next to a "Pay again" control.
      try {
        const push = await api.payments.mpesaStkPush({ orderId: order.id, phone });
        setPlaced({ order, reference: push.checkoutRequestId, error: '' });
      } catch (err) {
        const unsure = mpesaPromptUnknown(err);
        setPlaced({
          order,
          reference: null,
          unsure,
          error: unsure ? '' : paymentErrorMessage(err, MPESA_NOT_SENT),
        });
      }
      return undefined;
    }

    if (paymentMethod === 'pesapal') {
      try {
        const init = await api.payments.pesapalInitiate({ orderId: order.id });
        if (init.redirectUrl) {
          await saving;
          window.location.href = init.redirectUrl;
          return undefined;
        }
        setPlaced({ order, reference: null, error: 'Pesapal did not return a payment page.' });
      } catch (err) {
        setPlaced({
          order,
          reference: null,
          error: paymentErrorMessage(
            err,
            'Could not start the Pesapal payment. Please try again below.',
          ),
        });
      }
      return undefined;
    }

    router.push(`/order-confirmation/${order.id}`);
    return undefined;
  }

  if (placed) {
    const timeUp = paymentState(placed.order, now) === 'expired';
    return (
      <div key="placed" className="min-h-screen bg-[#F8F9FA] pb-16 pt-8 lg:pt-[50px]">
        <div className="mx-auto max-w-2xl space-y-5 px-4">
          <TestModeBanner />
          <div className="rounded-[24px] border border-gray-100 bg-white p-6 shadow-sm sm:p-10">
            <p className="text-[12px] font-bold uppercase tracking-widest text-gray-400">
              Order {placed.order.orderNumber}
            </p>
            <h1
              ref={placedHeadingRef}
              tabIndex={-1}
              className="text-brand-blue mt-2 text-[26px] font-black leading-tight outline-none"
            >
              {timeUp ? 'Payment not completed' : 'Complete your payment'}
            </h1>
            <p className="mb-6 mt-2 text-[14px] text-gray-500">
              {timeUp ? (
                'We did not receive a payment for this order in time.'
              ) : (
                <>
                  {placed.recovered
                    ? 'The connection dropped, but your order went through. It is waiting for payment of '
                    : 'Your order has been placed and is waiting for payment of '}
                  <strong className="text-gray-800">
                    {kes(placed.order.totalKes, { precise: true })}
                  </strong>
                  .
                </>
              )}
            </p>
            <OrderPaymentPanel
              order={placed.order}
              initialReference={placed.reference}
              initialError={placed.error}
              initialUnsure={Boolean(placed.unsure)}
              onOrderChange={(detail) => setPlaced((p) => (p ? { ...p, order: detail } : p))}
              onPaid={() => router.push(`/order-confirmation/${placed.order.id}`)}
            />
            <Link
              href={`/order-confirmation/${placed.order.id}`}
              className="text-brand-blue mt-6 inline-block text-[14px] font-bold underline"
            >
              View order
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (sent) return <OrderSentScreen key="sent" order={sent.order} method={sent.method} />;

  if (authLoading || !user || cartLoading) {
    return <CartSkeleton key="loading" title="Checkout" label="Loading your checkout" />;
  }

  if (cartLoadFailed) {
    return (
      <LoadFailedState
        key="failed"
        title="Checkout"
        heading="We could not load your cart"
        description="Your items are safe, and nothing has been ordered. Please check your connection and try again."
        onRetry={reloadCart}
      />
    );
  }

  // A customer can land here with nothing to check out: a stale tab, a cart
  // cleared in another tab, a bookmark, or a reload of the payment screen. In
  // that last case an order is waiting, and the notice leads to it.
  if (items.length === 0) {
    return (
      <EmptyCartState
        key="empty"
        title="Checkout"
        heading="Nothing to check out yet"
        description="Your cart is empty. Add something from the shop, then come back here to complete your order."
        notice={<UnpaidOrderNotice />}
      />
    );
  }

  return (
    <div
      key="form"
      className="min-h-screen bg-[#F8F9FA] pb-10 pt-8 lg:bg-white lg:pb-[50px] lg:pt-[50px]"
    >
      <div className="mx-auto flex w-full max-w-[1440px] flex-col px-6 lg:px-[100px]">
        <TestModeBanner className="mb-6" />
        {waitingLines.length > 0 && (
          <p
            role="alert"
            className="mb-6 rounded-xl border border-amber-200 bg-amber-50 px-5 py-4 text-[14px] text-amber-900"
          >
            Not part of this order yet: {waitingLines.join(', ')}.{' '}
            <Link href="/cart" className="font-bold underline">
              Open your cart to add {waitingLines.length === 1 ? 'it' : 'them'}
            </Link>
          </p>
        )}

        <div className="flex flex-col gap-8 lg:flex-row lg:gap-[32px]">
          {/* Left Column (Header + Steps) */}
          <div className="flex flex-col lg:w-[747px]">
            {/* Section Header */}
            <div className="mb-[36px] flex flex-col gap-[9px]">
              <h1
                className="text-brand-blue"
                style={{
                  fontFamily: 'var(--font-poppins), sans-serif',
                  fontWeight: 700,
                  fontSize: '32px',
                  lineHeight: '40px',
                }}
              >
                Checkout
              </h1>
              <p
                className="text-[#464652]"
                style={{
                  fontFamily: 'var(--font-montserrat), sans-serif',
                  fontSize: '18px',
                  fontWeight: 400,
                  lineHeight: '27px',
                }}
              >
                Please complete each step to finalize your order.
              </p>
            </div>

            {/* Steps */}
            <div className="flex flex-col gap-[18px]">
              {/* Step 1 — Shipping Address */}
              <div
                className={`overflow-hidden bg-white transition-all`}
                style={{
                  borderRadius: '36px',
                  border: '1.13px solid #F1F5F9',
                  boxShadow:
                    activeStep === 1 ? '0px 11.25px 33.75px 0px rgba(45, 50, 140, 0.05)' : 'none',
                }}
              >
                <div
                  className="flex cursor-pointer items-center justify-between p-[20px] lg:p-[27px]"
                  onClick={() => setActiveStep(1)}
                  role="button"
                  tabIndex={0}
                  aria-expanded={activeStep === 1}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActiveStep(1);
                    }
                  }}
                >
                  <div className="flex items-center gap-[18px]">
                    <div
                      className={`flex h-[36px] w-[36px] items-center justify-center rounded-full text-[18px]`}
                      style={{
                        fontFamily: 'var(--font-montserrat), sans-serif',
                        backgroundColor: activeStep === 1 ? '#2E3192' : 'transparent',
                        color: activeStep === 1 ? '#FFFFFF' : '#767683',
                        border: activeStep === 1 ? 'none' : '2.25px solid #C7C5D4',
                      }}
                    >
                      1
                    </div>
                    <div className="flex items-center gap-[9px]">
                      <TruckIcon />
                      <h3
                        className={`${activeStep === 1 ? 'text-brand-blue' : 'text-brand-blue'}`}
                        style={{
                          fontFamily: 'var(--font-montserrat), sans-serif',
                          fontSize: '18px',
                          fontWeight: 400,
                          lineHeight: '27px',
                        }}
                      >
                        Shipping Address
                      </h3>
                    </div>
                  </div>
                  {activeStep === 1 ? <CaretUpIcon /> : <CaretDownIcon />}
                </div>

                {activeStep === 1 && (
                  <div className="px-5 pb-6 lg:px-[36px] lg:pb-[36px]">
                    <div className="border-t border-[#F8FAFC] pt-[27px]">
                      <div className="flex flex-col gap-[27px]">
                        {/* P-10: how the order is fulfilled. Only rendered when
                            branches actually loaded — with no branch list
                            there is nothing to collect from, and the page then
                            behaves exactly as it did before this option
                            existed. */}
                        {branchesFailed && (
                          <RetryNote
                            text="We could not load our branches, so collecting at a branch is not offered right now."
                            onRetry={() => setBranchesRun((n) => n + 1)}
                          />
                        )}
                        {addressesFailed && !isCollect && (
                          <RetryNote
                            text="We could not load your saved addresses. You can type one below."
                            onRetry={() => setAddressesRun((n) => n + 1)}
                          />
                        )}
                        {((branches.length > 0 && deliverySettings.pickupInStore) ||
                          stations.length > 0) && (
                          <fieldset className="flex flex-col gap-[12px]">
                            <legend
                              className="text-brand-blue mb-[12px] text-[18px]"
                              style={{
                                fontFamily: 'var(--font-montserrat), sans-serif',
                                lineHeight: '27px',
                              }}
                            >
                              How would you like to receive your order?
                            </legend>
                            <div
                              className={`grid grid-cols-1 gap-[12px] ${
                                stations.length > 0 &&
                                branches.length > 0 &&
                                deliverySettings.pickupInStore
                                  ? 'sm:grid-cols-3'
                                  : 'sm:grid-cols-2'
                              }`}
                            >
                              {[
                                {
                                  value: 'delivery',
                                  title: 'Deliver to me',
                                  detail: `${
                                    !homeFeeKnown
                                      ? ''
                                      : homeDeliveryFeeKes === 0
                                        ? 'Free · '
                                        : `${kes(homeDeliveryFeeKes)} · `
                                  }1–4 business days${
                                    deliverySettings.nairobiSameDay ? ' (same day in Nairobi)' : ''
                                  }`,
                                },
                                // SPEC-12 F: only once the owner has added stations.
                                ...(stations.length > 0
                                  ? [
                                      {
                                        value: 'station',
                                        title: 'Collect at a pickup station',
                                        detail: 'Courier pickup point near you',
                                      },
                                    ]
                                  : []),
                                ...(branches.length > 0 && deliverySettings.pickupInStore
                                  ? [
                                      {
                                        value: 'pickup',
                                        title: 'Collect at a branch',
                                        detail: 'Free · ready when we call you',
                                      },
                                    ]
                                  : []),
                              ].map((option) => (
                                <label
                                  key={option.value}
                                  className={`flex cursor-pointer flex-col gap-[4px] rounded-[18px] border p-[18px] transition-colors ${
                                    deliveryOption === option.value
                                      ? 'border-brand-blue bg-white'
                                      : 'hover:border-brand-blue border-[#C7C5D4]'
                                  }`}
                                >
                                  <span className="flex items-center gap-[10px]">
                                    <input
                                      type="radio"
                                      name="delivery-option"
                                      value={option.value}
                                      checked={deliveryOption === option.value}
                                      onChange={() => {
                                        setDeliveryOption(option.value);
                                        setProblem(null);
                                      }}
                                      className="accent-brand-blue h-[18px] w-[18px]"
                                    />
                                    <span
                                      className="text-brand-blue text-[16px]"
                                      style={{ fontFamily: 'var(--font-montserrat), sans-serif' }}
                                    >
                                      {option.title}
                                    </span>
                                  </span>
                                  <span
                                    className="pl-[28px] text-[14px] text-[#464652]"
                                    style={{ fontFamily: 'var(--font-montserrat), sans-serif' }}
                                  >
                                    {option.detail}
                                  </span>
                                </label>
                              ))}
                            </div>
                          </fieldset>
                        )}

                        {isPickup && (
                          <div className="flex flex-col gap-[9px]">
                            <label
                              htmlFor="pickup-branch"
                              className="text-brand-blue text-[18px]"
                              style={{
                                fontFamily: 'var(--font-montserrat), sans-serif',
                                lineHeight: '27px',
                              }}
                            >
                              Collect from
                            </label>
                            <select
                              id="pickup-branch"
                              value={pickupBranchId}
                              onChange={(e) => {
                                setPickupBranchId(e.target.value);
                                setProblem(null);
                              }}
                              {...fieldState(problem, 'branch')}
                              className="aria-invalid:border-red-600 text-brand-blue focus:border-brand-blue h-[58px] rounded-[18px] border border-[#C7C5D4] bg-white px-[18px] text-[16px] outline-none"
                              style={{ fontFamily: 'var(--font-montserrat), sans-serif' }}
                            >
                              <option value="">Select a branch</option>
                              {branches.map((b) => (
                                <option key={b.id} value={b.id}>
                                  {b.address ? `${b.name} — ${b.address}` : b.name}
                                </option>
                              ))}
                            </select>
                            <FieldMessage problem={problem} field="branch" />
                            <p
                              className="text-[14px] text-[#464652]"
                              style={{ fontFamily: 'var(--font-montserrat), sans-serif' }}
                            >
                              We&apos;ll call you on the number below once your order is ready to
                              collect.
                            </p>
                          </div>
                        )}

                        {isStation && (
                          <div className="flex flex-col gap-[9px]">
                            <label
                              htmlFor="pickup-station"
                              className="text-brand-blue text-[18px]"
                              style={{
                                fontFamily: 'var(--font-montserrat), sans-serif',
                                lineHeight: '27px',
                              }}
                            >
                              Pickup station
                            </label>
                            <select
                              id="pickup-station"
                              value={pickupStationId}
                              onChange={(e) => {
                                setPickupStationId(e.target.value);
                                setProblem(null);
                              }}
                              {...fieldState(problem, 'station')}
                              className="aria-invalid:border-red-600 text-brand-blue focus:border-brand-blue h-[58px] rounded-[18px] border border-[#C7C5D4] bg-white px-[18px] text-[16px] outline-none"
                              style={{ fontFamily: 'var(--font-montserrat), sans-serif' }}
                            >
                              <option value="">Select a pickup station</option>
                              {stations.map((st) => (
                                <option key={st.id} value={st.id}>
                                  {`${st.name} — ${st.address} (${st.provider})`}
                                </option>
                              ))}
                            </select>
                            <FieldMessage problem={problem} field="station" />
                            <p
                              className="text-[14px] text-[#464652]"
                              style={{ fontFamily: 'var(--font-montserrat), sans-serif' }}
                            >
                              {pickupStation
                                ? `${shippingKes === 0 ? 'Free' : kes(shippingKes)} · ${pickupStation.zoneName}. We send your order to the station and text you when it arrives.`
                                : 'We send your order to the station and text you when it arrives.'}
                            </p>
                          </div>
                        )}

                        {!isCollect && savedAddresses.length > 0 && (
                          <div className="flex flex-col gap-[12px]">
                            {savedAddresses.map((addr) => (
                              <label
                                aria-label={
                                  addr.label ? `Saved address: ${addr.label}` : 'Saved address'
                                }
                                key={addr.id}
                                className={`flex cursor-pointer items-start gap-4 rounded-[18px] border p-[18px] transition-colors ${
                                  selectedAddressId === addr.id
                                    ? 'border-brand-blue bg-white'
                                    : 'hover:border-brand-blue border-[#C7C5D4] bg-[#F3F3F6]'
                                }`}
                              >
                                <input
                                  type="radio"
                                  name="savedAddress"
                                  checked={selectedAddressId === addr.id}
                                  onChange={() => selectSavedAddress(addr)}
                                  className="accent-brand-blue mt-1"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-start justify-between gap-3">
                                    <div className="flex items-center gap-2">
                                      {addr.label && (
                                        <span
                                          className="text-brand-blue text-[13px] font-semibold"
                                          style={{
                                            fontFamily: 'var(--font-montserrat), sans-serif',
                                          }}
                                        >
                                          {addr.label}
                                        </span>
                                      )}
                                      {addr.is_default && (
                                        <span
                                          className="text-brand-blue rounded-full bg-[#E8E7F5] px-2 py-0.5 text-[12px] font-medium"
                                          style={{
                                            fontFamily: 'var(--font-montserrat), sans-serif',
                                          }}
                                        >
                                          Default
                                        </span>
                                      )}
                                    </div>
                                    {/* A saved address is otherwise only fixable
                                        from /profile/addresses, which a customer
                                        mid-checkout has no reason to already know
                                        about — surface the fix right where the
                                        wrong details are visible. A nested Link
                                        inside a <label> doesn't trigger the
                                        radio (browsers only forward the click for
                                        the label element itself, not an
                                        interactive descendant), so this can't
                                        double as "select this address" too. */}
                                    <Link
                                      href={`/profile/addresses?edit=${addr.id}&from=/checkout`}
                                      onClick={(e) => e.stopPropagation()}
                                      className="text-brand-blue shrink-0 text-[12px] font-semibold hover:underline"
                                    >
                                      Edit
                                    </Link>
                                  </div>
                                  <p
                                    className="text-brand-blue mt-1 text-[15px]"
                                    style={{ fontFamily: 'var(--font-montserrat), sans-serif' }}
                                  >
                                    {addr.name} &middot; {addr.phone}
                                  </p>
                                  <p
                                    className="text-[14px] text-[#6B7280]"
                                    style={{ fontFamily: 'var(--font-montserrat), sans-serif' }}
                                  >
                                    {addr.address}, {placeLine(addr.city, addr.county)}
                                  </p>
                                </div>
                              </label>
                            ))}
                            <button
                              type="button"
                              onClick={startNewAddress}
                              className={`flex items-center rounded-[18px] border border-dashed p-[18px] text-left transition-colors ${
                                selectedAddressId === null
                                  ? 'border-brand-blue bg-white'
                                  : 'hover:border-brand-blue border-[#C7C5D4]'
                              }`}
                            >
                              <span
                                className="text-brand-blue text-[16px]"
                                style={{ fontFamily: 'var(--font-montserrat), sans-serif' }}
                              >
                                + Add a new address
                              </span>
                            </button>
                          </div>
                        )}

                        {/* Pickup always shows this block: a collection still
                            needs a name and a phone number, just not a street
                            address. The individual address rows below opt
                            themselves out. */}
                        {(isCollect || selectedAddressId === null) && (
                          <>
                            {/* Name Row */}
                            <div className="grid grid-cols-1 gap-[27px] sm:grid-cols-2">
                              <div className="flex flex-col gap-[9px]">
                                <label
                                  htmlFor="checkout-firstName"
                                  className="text-brand-blue text-[18px]"
                                  style={{
                                    fontFamily: 'var(--font-montserrat), sans-serif',
                                    lineHeight: '27px',
                                  }}
                                >
                                  First Name
                                </label>
                                <input
                                  id="checkout-firstName"
                                  type="text"
                                  placeholder="Jane"
                                  value={shipping.firstName}
                                  onChange={(e) => setField('firstName', e.target.value)}
                                  {...fieldState(problem, 'firstName')}
                                  className="aria-invalid:border-red-600 focus:border-brand-blue h-[56.5px] w-full rounded-[18px] border border-[#C7C5D4] bg-[#F3F3F6] px-[18px] text-[18px] text-[#1A1A2E] outline-none transition-colors placeholder:text-[#6B7280] focus:bg-white"
                                  style={{ fontFamily: 'var(--font-montserrat), sans-serif' }}
                                />
                                <FieldMessage problem={problem} field="firstName" />
                              </div>
                              <div className="flex flex-col gap-[9px]">
                                <label
                                  htmlFor="checkout-lastName"
                                  className="text-brand-blue text-[18px]"
                                  style={{
                                    fontFamily: 'var(--font-montserrat), sans-serif',
                                    lineHeight: '27px',
                                  }}
                                >
                                  Last Name
                                </label>
                                <input
                                  id="checkout-lastName"
                                  type="text"
                                  placeholder="Doe"
                                  value={shipping.lastName}
                                  onChange={(e) => setField('lastName', e.target.value)}
                                  className="aria-invalid:border-red-600 focus:border-brand-blue h-[56.5px] w-full rounded-[18px] border border-[#C7C5D4] bg-[#F3F3F6] px-[18px] text-[18px] text-[#1A1A2E] outline-none transition-colors placeholder:text-[#6B7280] focus:bg-white"
                                  style={{ fontFamily: 'var(--font-montserrat), sans-serif' }}
                                />
                              </div>
                            </div>

                            {/* Address Row — delivery only */}
                            <div className={`flex flex-col gap-[9px] ${isCollect ? 'hidden' : ''}`}>
                              <label
                                htmlFor="checkout-address"
                                className="text-brand-blue text-[18px]"
                                style={{
                                  fontFamily: 'var(--font-montserrat), sans-serif',
                                  lineHeight: '27px',
                                }}
                              >
                                Address Line 1
                              </label>
                              <input
                                id="checkout-address"
                                type="text"
                                placeholder="e.g. House 12, Ngong Road"
                                value={shipping.address}
                                onChange={(e) => setField('address', e.target.value)}
                                {...fieldState(problem, 'address')}
                                className="aria-invalid:border-red-600 focus:border-brand-blue h-[56.5px] w-full rounded-[18px] border border-[#C7C5D4] bg-[#F3F3F6] px-[18px] text-[18px] text-[#1A1A2E] outline-none transition-colors placeholder:text-[#6B7280] focus:bg-white"
                                style={{ fontFamily: 'var(--font-montserrat), sans-serif' }}
                              />
                              <FieldMessage problem={problem} field="address" />
                            </div>

                            {/* City/Postcode Row — delivery only */}
                            <div
                              className={`grid grid-cols-1 gap-[27px] sm:grid-cols-2 ${isCollect ? 'hidden' : ''}`}
                            >
                              <div className="flex flex-col gap-[9px]">
                                <label
                                  htmlFor="checkout-city"
                                  className="text-brand-blue text-[18px]"
                                  style={{
                                    fontFamily: 'var(--font-montserrat), sans-serif',
                                    lineHeight: '27px',
                                  }}
                                >
                                  City
                                </label>
                                <input
                                  id="checkout-city"
                                  type="text"
                                  placeholder="e.g. Nairobi"
                                  value={shipping.city}
                                  onChange={(e) => setField('city', e.target.value)}
                                  {...fieldState(problem, 'city')}
                                  className="aria-invalid:border-red-600 focus:border-brand-blue h-[56.5px] w-full rounded-[18px] border border-[#C7C5D4] bg-[#F3F3F6] px-[18px] text-[18px] text-[#1A1A2E] outline-none transition-colors placeholder:text-[#6B7280] focus:bg-white"
                                  style={{ fontFamily: 'var(--font-montserrat), sans-serif' }}
                                />
                                <FieldMessage problem={problem} field="city" />
                              </div>
                              <div className="flex flex-col gap-[9px]">
                                <label
                                  htmlFor="checkout-postal"
                                  className="text-brand-blue text-[18px]"
                                  style={{
                                    fontFamily: 'var(--font-montserrat), sans-serif',
                                    lineHeight: '27px',
                                  }}
                                >
                                  Postal code
                                </label>
                                <input
                                  id="checkout-postal"
                                  type="text"
                                  placeholder="e.g. 00100"
                                  value={shipping.postal}
                                  onChange={(e) => setField('postal', e.target.value)}
                                  className="aria-invalid:border-red-600 focus:border-brand-blue h-[56.5px] w-full rounded-[18px] border border-[#C7C5D4] bg-[#F3F3F6] px-[18px] text-[18px] text-[#1A1A2E] outline-none transition-colors placeholder:text-[#6B7280] focus:bg-white"
                                  style={{ fontFamily: 'var(--font-montserrat), sans-serif' }}
                                />
                              </div>
                            </div>

                            {/* Phone/County Row. Phone is needed either way —
                                it is how we tell someone their collection is
                                ready — so only County drops out for pickup,
                                and the grid collapses to one column so the
                                phone field is not left as a half-width orphan. */}
                            <div
                              className={`grid grid-cols-1 gap-[27px] ${isCollect ? '' : 'sm:grid-cols-2'}`}
                            >
                              <div className="flex flex-col gap-[9px]">
                                <label
                                  htmlFor="checkout-phone"
                                  className="text-brand-blue text-[18px]"
                                  style={{
                                    fontFamily: 'var(--font-montserrat), sans-serif',
                                    lineHeight: '27px',
                                  }}
                                >
                                  Phone Number
                                </label>
                                <input
                                  id="checkout-phone"
                                  type="tel"
                                  placeholder="0712 345 678"
                                  value={shipping.phone}
                                  onChange={(e) => setField('phone', e.target.value)}
                                  {...fieldState(problem, 'phone')}
                                  className="aria-invalid:border-red-600 focus:border-brand-blue h-[56.5px] w-full rounded-[18px] border border-[#C7C5D4] bg-[#F3F3F6] px-[18px] text-[18px] text-[#1A1A2E] outline-none transition-colors placeholder:text-[#6B7280] focus:bg-white"
                                  style={{ fontFamily: 'var(--font-montserrat), sans-serif' }}
                                />
                                <FieldMessage problem={problem} field="phone" />
                              </div>
                              <div
                                className={`flex flex-col gap-[9px] ${isCollect ? 'hidden' : ''}`}
                              >
                                <label
                                  htmlFor="checkout-county"
                                  className="text-brand-blue text-[18px]"
                                  style={{
                                    fontFamily: 'var(--font-montserrat), sans-serif',
                                    lineHeight: '27px',
                                  }}
                                >
                                  County
                                </label>
                                <select
                                  id="checkout-county"
                                  value={shipping.county}
                                  onChange={(e) => setField('county', e.target.value)}
                                  {...fieldState(problem, 'county')}
                                  className="aria-invalid:border-red-600 focus:border-brand-blue h-[56.5px] w-full rounded-[18px] border border-[#C7C5D4] bg-[#F3F3F6] px-[18px] text-[18px] text-[#6B7280] outline-none transition-colors focus:bg-white"
                                  style={{ fontFamily: 'var(--font-montserrat), sans-serif' }}
                                >
                                  <option value="">Select county</option>
                                  {KENYA_COUNTIES.map((c) => (
                                    <option key={c} value={c}>
                                      {c}
                                    </option>
                                  ))}
                                </select>
                                <FieldMessage problem={problem} field="county" />
                              </div>
                            </div>

                            <label
                              className={`text-brand-blue flex items-center gap-[9px] text-[15px] ${isCollect ? 'hidden' : ''}`}
                              style={{ fontFamily: 'var(--font-montserrat), sans-serif' }}
                            >
                              <input
                                type="checkbox"
                                checked={saveAddress}
                                onChange={(e) => setSaveAddress(e.target.checked)}
                                className="accent-brand-blue h-[18px] w-[18px]"
                              />
                              Save this address for next time
                            </label>
                          </>
                        )}

                        {/* Button */}
                        <div className="pt-[9px]">
                          <button
                            type="button"
                            onClick={() => continueTo(2)}
                            className="bg-brand-blue h-[54px] rounded-full px-[36px] text-[18px] text-white transition-colors hover:bg-black"
                            style={{
                              fontFamily: 'var(--font-montserrat), sans-serif',
                              lineHeight: '27px',
                            }}
                          >
                            Continue to Delivery
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Step 2 — Delivery Method */}
              <div
                className={`overflow-hidden bg-white transition-all`}
                style={{
                  borderRadius: '36px',
                  border: '1.13px solid #F1F5F9',
                  boxShadow:
                    activeStep === 2 ? '0px 11.25px 33.75px 0px rgba(45, 50, 140, 0.05)' : 'none',
                }}
              >
                <div
                  className="flex cursor-pointer items-center justify-between p-[20px] lg:p-[27px]"
                  onClick={() => setActiveStep(2)}
                  role="button"
                  tabIndex={0}
                  aria-expanded={activeStep === 2}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActiveStep(2);
                    }
                  }}
                >
                  <div className="flex items-center gap-[18px]">
                    <div
                      className={`flex h-[36px] w-[36px] items-center justify-center rounded-full text-[18px]`}
                      style={{
                        fontFamily: 'var(--font-montserrat), sans-serif',
                        backgroundColor: activeStep === 2 ? '#2E3192' : 'transparent',
                        color: activeStep === 2 ? '#FFFFFF' : '#767683',
                        border: activeStep === 2 ? 'none' : '2.25px solid #C7C5D4',
                      }}
                    >
                      2
                    </div>
                    <div className="flex items-center gap-[9px]">
                      <DeliveryIcon />
                      <h3
                        className={`text-brand-blue`}
                        style={{
                          fontFamily: 'var(--font-montserrat), sans-serif',
                          fontSize: '18px',
                          fontWeight: 400,
                          lineHeight: '27px',
                        }}
                      >
                        Delivery Method
                      </h3>
                    </div>
                  </div>
                  {activeStep === 2 ? <CaretUpIcon /> : <CaretDownIcon />}
                </div>

                {activeStep === 2 && (
                  <div className="px-5 pb-6 lg:px-[36px] lg:pb-[36px]">
                    <div className="border-t border-[#F8FAFC] pt-[27px]">
                      <div className="flex flex-col gap-[27px]">
                        <label
                          aria-label={
                            isPickup
                              ? 'Branch collection'
                              : isStation
                                ? 'Pickup station collection'
                                : 'Standard delivery'
                          }
                          className="focus-within:border-brand-blue flex cursor-pointer items-start gap-4 rounded-[18px] border border-[#C7C5D4] bg-[#F3F3F6] p-[18px] transition-colors focus-within:bg-white"
                        >
                          <input
                            type="radio"
                            name="delivery"
                            defaultChecked
                            className="accent-brand-blue mt-1"
                            readOnly
                          />
                          <div>
                            <p
                              className="text-brand-blue text-[18px]"
                              style={{ fontFamily: 'var(--font-montserrat), sans-serif' }}
                            >
                              {isPickup
                                ? `Branch Collection — free${pickupBranch ? ` at ${pickupBranch.name}` : ''}`
                                : isStation
                                  ? `Pickup Station${
                                      feeStatus !== 'ready'
                                        ? ''
                                        : shippingKes === 0
                                          ? ' — free'
                                          : ` — KES ${formatKesNumber(shippingKes)}`
                                    }${pickupStation ? ` at ${pickupStation.name}` : ''}`
                                  : !homeFeeKnown
                                    ? 'Standard Delivery'
                                    : homeDeliveryFeeKes === 0
                                      ? 'Standard Delivery — free'
                                      : `Standard Delivery — KES ${formatKesNumber(homeDeliveryFeeKes)}`}
                            </p>
                            <p
                              className="mt-0.5 text-[14px] text-[#6B7280]"
                              style={{ fontFamily: 'var(--font-montserrat), sans-serif' }}
                            >
                              {isPickup
                                ? 'We call you when your order is ready to collect'
                                : isStation
                                  ? 'We text you when your order reaches the station'
                                  : '2–5 business days within Nairobi; 3–7 days upcountry'}
                            </p>
                          </div>
                        </label>
                        {/* SPEC-12 F: same-day, only when the address county's
                            zone offers it and it is before the cutoff (Nairobi
                            time). The server re-checks at checkout. */}
                        {deliveryOption === 'delivery' && deliveryQuote.zone?.sameDayAvailable && (
                          <label
                            aria-label="Same-day delivery"
                            className={`flex items-start gap-4 rounded-[18px] border border-[#C7C5D4] p-[18px] ${
                              deliveryQuote.sameDayOffered
                                ? 'cursor-pointer bg-[#F3F3F6]'
                                : 'cursor-not-allowed bg-[#F8FAFC] opacity-70'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={deliveryQuote.sameDay}
                              disabled={!deliveryQuote.sameDayOffered}
                              onChange={(e) => setSameDay(e.target.checked)}
                              className="accent-brand-blue mt-1 h-[18px] w-[18px]"
                            />
                            <span>
                              <span
                                className="text-brand-blue block text-[18px]"
                                style={{ fontFamily: 'var(--font-montserrat), sans-serif' }}
                              >
                                {`Same-day delivery — +KES ${formatKesNumber(
                                  Number(deliveryQuote.zone.sameDayFeeKes ?? 0),
                                )}`}
                              </span>
                              <span
                                className="mt-0.5 block text-[14px] text-[#6B7280]"
                                style={{ fontFamily: 'var(--font-montserrat), sans-serif' }}
                              >
                                {deliveryQuote.sameDayOffered
                                  ? deliveryQuote.zone.sameDayCutoff
                                    ? `Order before ${deliveryQuote.zone.sameDayCutoff} (Nairobi time) to receive it today`
                                    : 'Delivered today'
                                  : deliveryQuote.zone.sameDayCutoff
                                    ? `Closed for today — order before ${deliveryQuote.zone.sameDayCutoff} tomorrow`
                                    : 'Closed for today'}
                              </span>
                            </span>
                          </label>
                        )}
                        <div className="pt-[9px]">
                          <button
                            type="button"
                            onClick={() => continueTo(3)}
                            className="bg-brand-blue h-[54px] rounded-full px-[36px] text-[18px] text-white transition-colors hover:bg-black"
                            style={{
                              fontFamily: 'var(--font-montserrat), sans-serif',
                              lineHeight: '27px',
                            }}
                          >
                            Continue to Payment
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Step 3 — Payment */}
              <div
                className={`overflow-hidden bg-white transition-all`}
                style={{
                  borderRadius: '36px',
                  border: '1.13px solid #F1F5F9',
                  boxShadow:
                    activeStep === 3 ? '0px 11.25px 33.75px 0px rgba(45, 50, 140, 0.05)' : 'none',
                }}
              >
                <div
                  className="flex cursor-pointer items-center justify-between p-[20px] lg:p-[27px]"
                  onClick={() => setActiveStep(3)}
                  role="button"
                  tabIndex={0}
                  aria-expanded={activeStep === 3}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActiveStep(3);
                    }
                  }}
                >
                  <div className="flex items-center gap-[18px]">
                    <div
                      className={`flex h-[36px] w-[36px] items-center justify-center rounded-full text-[18px]`}
                      style={{
                        fontFamily: 'var(--font-montserrat), sans-serif',
                        backgroundColor: activeStep === 3 ? '#2E3192' : 'transparent',
                        color: activeStep === 3 ? '#FFFFFF' : '#767683',
                        border: activeStep === 3 ? 'none' : '2.25px solid #C7C5D4',
                      }}
                    >
                      3
                    </div>
                    <div className="flex items-center gap-[9px]">
                      <PaymentIcon />
                      <h3
                        className={`text-brand-blue`}
                        style={{
                          fontFamily: 'var(--font-montserrat), sans-serif',
                          fontSize: '18px',
                          fontWeight: 400,
                          lineHeight: '27px',
                        }}
                      >
                        Payment Information
                      </h3>
                    </div>
                  </div>
                  {activeStep === 3 ? <CaretUpIcon /> : <CaretDownIcon />}
                </div>

                {activeStep === 3 && (
                  <div className="px-5 pb-6 lg:px-[36px] lg:pb-[36px]">
                    <div className="border-t border-[#F8FAFC] pt-[27px]">
                      <div className="flex flex-col gap-[18px]">
                        {offeredMethods.map((pm) => (
                          <label
                            aria-label={pm.label}
                            key={pm.id}
                            className={`flex cursor-pointer items-start gap-4 rounded-[18px] border p-[18px] transition-colors ${paymentMethod === pm.value ? 'border-brand-blue bg-white' : 'hover:border-brand-blue border-[#C7C5D4] bg-[#F3F3F6]'}`}
                          >
                            <input
                              type="radio"
                              name="payment"
                              value={pm.value}
                              checked={paymentMethod === pm.value}
                              onChange={() => {
                                setPaymentMethod(pm.value);
                                setMethodTouched(true);
                              }}
                              className="accent-brand-blue mt-1"
                            />
                            <div>
                              <p
                                className="text-brand-blue text-[18px]"
                                style={{ fontFamily: 'var(--font-montserrat), sans-serif' }}
                              >
                                {pm.label}
                              </p>
                              <p
                                className="mt-0.5 text-[14px] text-[#6B7280]"
                                style={{ fontFamily: 'var(--font-montserrat), sans-serif' }}
                              >
                                {pm.description}
                              </p>
                            </div>
                          </label>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Order Summary */}
          <div className="w-full flex-shrink-0 lg:w-[461px] lg:flex-1">
            <div
              className="sticky top-28 flex flex-col bg-white p-6 sm:p-8 lg:p-[36px]"
              style={{
                borderRadius: '36px',
                border: '1.13px solid #F8FAFC',
                boxShadow: '0px 11.25px 33.75px 0px rgba(45, 50, 140, 0.05)',
                gap: '35.1px',
              }}
            >
              <h2
                className="text-brand-blue"
                style={{
                  fontFamily: 'var(--font-poppins), sans-serif',
                  fontWeight: 700,
                  fontSize: '32px',
                  lineHeight: '27px',
                  paddingBottom: '18px',
                  borderBottom: '1.13px solid #F1F5F9',
                }}
              >
                Order Summary
              </h2>

              <div className="flex flex-col gap-[27px]">
                {items.map((item, index) => (
                  <div key={`${item.id}-${index}`} className="flex items-start gap-[18px]">
                    <div className="relative h-[90px] w-[90px] flex-shrink-0 rounded-[18px] border-[0.8px] border-[#D4D4D4] bg-[#F5F5F5] p-[0.8px]">
                      <Image
                        src={
                          brokenImages[item.id] || !item.image ? PRODUCT_PLACEHOLDER : item.image
                        }
                        onError={() => setBrokenImages((prev) => ({ ...prev, [item.id]: true }))}
                        alt={item.title}
                        fill
                        sizes="90px"
                        className="rounded-[18px] object-cover mix-blend-multiply"
                      />
                      <span
                        className="absolute -right-2 -top-2 flex h-6 w-6 items-center justify-center rounded-[26843500px] bg-[#E53935] text-[12px] font-bold text-white shadow-sm"
                        style={{ fontFamily: 'var(--font-poppins), sans-serif' }}
                      >
                        {item.quantity}
                      </span>
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col py-1">
                      <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                        <div className="flex min-w-0 flex-col">
                          {item.brand && (
                            <p
                              className="uppercase text-[#E53935]"
                              style={{
                                fontFamily: 'var(--font-montserrat), sans-serif',
                                fontWeight: 400,
                                fontSize: '12px',
                                letterSpacing: '1px',
                              }}
                            >
                              {item.brand}
                            </p>
                          )}
                          <h4
                            className="mt-1 line-clamp-2 text-[#000000]"
                            style={{
                              fontFamily: 'var(--font-poppins), sans-serif',
                              fontWeight: 600,
                              fontSize: '16px',
                              lineHeight: '22px',
                            }}
                          >
                            {item.title}
                          </h4>
                          {item.variant && (
                            <p
                              className="mt-1.5 text-[#717182]"
                              style={{
                                fontFamily: 'var(--font-montserrat), sans-serif',
                                fontWeight: 400,
                                fontSize: '12px',
                              }}
                            >
                              {item.variant}
                            </p>
                          )}
                        </div>
                        <p
                          className="text-brand-blue whitespace-nowrap"
                          style={{
                            fontFamily: 'var(--font-poppins), sans-serif',
                            fontWeight: 700,
                            fontSize: '16px',
                          }}
                        >
                          KES {formatKesNumber(Number(item.price) * item.quantity)}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="space-y-[18px] border-t border-[#F1F5F9] pt-[27px]">
                <div className="flex items-center justify-between">
                  <span
                    className="text-[#464652]"
                    style={{
                      fontFamily: 'var(--font-montserrat), sans-serif',
                      fontWeight: 400,
                      fontSize: '18px',
                      lineHeight: '27px',
                    }}
                  >
                    Subtotal
                  </span>
                  <span
                    className="text-brand-blue"
                    style={{
                      fontFamily: 'var(--font-montserrat), sans-serif',
                      fontWeight: 400,
                      fontSize: '18px',
                      lineHeight: '27px',
                    }}
                  >
                    KES {formatKesNumber(subtotal)}
                  </span>
                </div>
                {promoDiscount > 0 && (
                  <div className="flex items-center justify-between">
                    <span
                      className="text-green-600"
                      style={{
                        fontFamily: 'var(--font-montserrat), sans-serif',
                        fontWeight: 400,
                        fontSize: '18px',
                        lineHeight: '27px',
                      }}
                    >
                      Promo{promoCode ? ` (${promoCode})` : ''}
                    </span>
                    <span
                      className="text-green-600"
                      style={{
                        fontFamily: 'var(--font-montserrat), sans-serif',
                        fontWeight: 400,
                        fontSize: '18px',
                        lineHeight: '27px',
                      }}
                    >
                      - KES {formatKesNumber(promoDiscount)}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <span
                    className="text-[#464652]"
                    style={{
                      fontFamily: 'var(--font-montserrat), sans-serif',
                      fontWeight: 400,
                      fontSize: '18px',
                      lineHeight: '27px',
                    }}
                  >
                    Delivery
                  </span>
                  <span
                    className="text-brand-blue"
                    style={{
                      fontFamily: 'var(--font-montserrat), sans-serif',
                      fontWeight: 400,
                      fontSize: '18px',
                      lineHeight: '27px',
                    }}
                  >
                    {feeStatus === 'loading' ? (
                      <Skeleton className="h-[24px] w-[80px]" />
                    ) : feeStatus === 'failed' ? (
                      'Not known yet'
                    ) : feeStatus === 'choose' ? (
                      'Choose a station'
                    ) : shippingKes === 0 ? (
                      'FREE'
                    ) : (
                      `KES ${formatKesNumber(shippingKes)}`
                    )}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span
                    className="text-[#464652]"
                    style={{
                      fontFamily: 'var(--font-montserrat), sans-serif',
                      fontWeight: 400,
                      fontSize: '18px',
                      lineHeight: '27px',
                    }}
                  >
                    VAT (16%)
                  </span>
                  <span
                    className="text-brand-blue"
                    style={{
                      fontFamily: 'var(--font-montserrat), sans-serif',
                      fontWeight: 400,
                      fontSize: '18px',
                      lineHeight: '27px',
                    }}
                  >
                    KES {formatKesNumber(vat)}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-[#F1F5F9] pt-[27px]">
                <span
                  className="text-brand-blue"
                  style={{
                    fontFamily: 'var(--font-montserrat), sans-serif',
                    fontWeight: 700,
                    fontSize: '27px',
                    lineHeight: '37.8px',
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
                <div
                  className="text-brand-blue flex items-baseline gap-[6px]"
                  style={{ fontFamily: 'var(--font-montserrat), sans-serif' }}
                >
                  <span style={{ fontWeight: 700, fontSize: '18px', lineHeight: '37.8px' }}>
                    KES
                  </span>
                  <span style={{ fontWeight: 700, fontSize: '27px', lineHeight: '37.8px' }}>
                    {formatKesNumber(total)}
                  </span>
                </div>
              </div>

              {feeStatus === 'failed' && (
                <RetryNote
                  text="We could not load the delivery fee, so we cannot show your full total yet."
                  onRetry={() => {
                    reloadSettings();
                    reloadOptions();
                  }}
                />
              )}

              {paymentsConfig.failed && (
                <RetryNote
                  text="We could not check which payment methods are available. Some may be missing, such as cash on delivery."
                  onRetry={paymentsConfig.reload}
                />
              )}

              {problem && (
                <p className="m-0 text-[14px] font-medium text-red-700">
                  Please correct the delivery details marked above before you place your order.
                </p>
              )}

              {error && (
                <div
                  ref={errorRef}
                  tabIndex={-1}
                  role="alert"
                  data-testid="checkout-error"
                  className="rounded-xl border border-red-200 bg-red-50 px-5 py-4 text-[14px] font-medium text-red-700"
                >
                  {error.text}
                  {error.orders && (
                    <>
                      {' '}
                      <Link href="/orders" className="font-bold underline">
                        View your orders
                      </Link>
                    </>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={handlePlaceOrder}
                disabled={
                  loading ||
                  cartChanging ||
                  feeStatus === 'loading' ||
                  feeStatus === 'failed' ||
                  // Until the list arrives, the chosen method is only a guess.
                  (!paymentsConfig.loaded && !methodTouched)
                }
                aria-busy={loading}
                className="bg-brand-blue hover:bg-brand-blue-deep flex h-[78px] w-full items-center justify-center gap-[9px] rounded-[11248px] text-white transition-colors disabled:cursor-not-allowed disabled:opacity-60"
                style={{
                  fontFamily: 'var(--font-montserrat), sans-serif',
                  fontWeight: 400,
                  fontSize: '20.25px',
                  lineHeight: '31.5px',
                }}
              >
                {checking ? 'Checking your order…' : loading ? 'Placing Order…' : 'Place Order'}
                {!loading && (
                  <svg
                    className="ml-1 h-4 w-4"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    viewBox="0 0 24 24"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                  </svg>
                )}
              </button>

              <p
                className="px-4 text-center text-[#464652]"
                style={{
                  fontFamily: 'var(--font-montserrat), sans-serif',
                  fontWeight: 500,
                  fontSize: '13.5px',
                  lineHeight: '16.2px',
                }}
              >
                By placing your order, you agree to our{' '}
                <a
                  href="/terms"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline decoration-solid hover:text-gray-800"
                  style={{ lineHeight: '100%' }}
                >
                  Terms of Service
                </a>{' '}
                and{' '}
                <a
                  href="/privacy"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline decoration-solid hover:text-gray-800"
                  style={{ lineHeight: '100%' }}
                >
                  Privacy Policy
                </a>
                .
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
