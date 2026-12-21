import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Mail,
  MapPin,
  Minus,
  Plus,
  Search,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import type { AppUser, CatalogProduct, CatalogResponse } from '../types.ts';
import { formatRwf, formatShortDate } from '../types.ts';
import { optionalAuthFetch } from '../lib/firebase.ts';
import { buildOrderReminderEmail, type GmailEmailPayload } from '../lib/gmail.ts';
import { OrderStatusText, ProductImageFallback } from './StatusText.tsx';
import {
  DateTimeWheelPicker,
  computeWheelTiming,
  type WheelDateTimeValue,
} from './DateTimeWheelPicker.tsx';
import { GmailConfirmModal } from './GmailConfirmModal.tsx';

interface EmployeePortalProps {
  mode: 'order' | 'track';
  user?: AppUser | null;
  onSwitchMode: (mode: 'order' | 'track') => void;
}

interface OrderConfirmation {
  orderNumber: string;
  lookupCode: string;
  employeeName: string;
  customerEmail?: string;
  locationName: string;
  shiftLabel: string;
  shiftStartTime?: string;
  targetArrivalTime: string;
  expectedDate: string;
  daysAhead?: number;
  prepMinutesTotal?: number;
  totalRequiredMinutes?: number;
  isTightWindow?: boolean;
  depositPlan?: string;
  fulfillmentMethod: string;
  totalAmountRwf: number;
  orderStatus: string;
  paymentStatus: string;
  items: { name: string; quantity: number; unitPriceRwf: number; lineTotalRwf: number }[];
}

interface LookupResult {
  orderNumber: string;
  employeeName: string;
  customerEmail?: string;
  locationName: string;
  shiftLabel: string;
  shiftStartTime?: string;
  targetArrivalTime: string;
  expectedDate: string;
  prepMinutesTotal?: number;
  totalRequiredMinutes?: number;
  isTightWindow?: boolean;
  depositPlan?: string;
  fulfillmentMethod: string;
  totalAmountRwf: number;
  orderStatus: string;
  paymentStatus: string;
  isAtRisk: boolean;
  riskLevel: string;
  createdAt: string;
  items: { name: string; quantity: number; unitPriceRwf: number; lineTotalRwf: number }[];
  payment: { method: string; referenceCode: string; status: string; submittedAt: string | null } | null;
  storage: {
    storageAreaName: string;
    cabinetPosition?: string;
    cabinetImageDataUrl?: string;
    acceptedByPerson: string;
    depositedAt: string;
    collectedAt: string | null;
  } | null;
  updates: { title: string; message: string; createdAt: string }[];
}

export function EmployeePortal({ mode, user, onSwitchMode }: EmployeePortalProps) {
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [employeeName, setEmployeeName] = useState('');
  const [employeePhone, setEmployeePhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [selectedLocationId, setSelectedLocationId] = useState('');
  const [wheelValue, setWheelValue] = useState<{ expectedDate: string; shiftStartTime24: string }>(() => {
    const now = new Date();
    const todayKigali = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Kigali',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
    const future = new Date(now.getTime() + 120 * 60000);
    const fDate = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Kigali',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(future);
    const fParts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Kigali',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(future);
    const hh = parseInt(fParts.find((p) => p.type === 'hour')?.value ?? '18', 10);
    const mmRaw = parseInt(fParts.find((p) => p.type === 'minute')?.value ?? '0', 10);
    const mm = Math.min(55, Math.ceil(mmRaw / 5) * 5);
    return {
      expectedDate: fDate || todayKigali,
      shiftStartTime24: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`,
    };
  });
  const [fulfillmentMethod, setFulfillmentMethod] = useState<
    'direct_handover' | 'main_floor_cabinets'
  >('direct_handover');
  const [pendingReminderEmail, setPendingReminderEmail] = useState<GmailEmailPayload | null>(null);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [cart, setCart] = useState<Record<string, number>>({});
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [locationError, setLocationError] = useState(false);
  const [confirmation, setConfirmation] = useState<OrderConfirmation | null>(null);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  // Payment submission state
  const [payMethod, setPayMethod] = useState<'mtn_momo' | 'airtel_money' | 'bank_transfer'>('mtn_momo');
  const [payRef, setPayRef] = useState('');
  const [payPhone, setPayPhone] = useState('');
  const [paySubmitting, setPaySubmitting] = useState(false);
  const [payFeedback, setPayFeedback] = useState('');
  const [payError, setPayError] = useState('');

  // Order lookup state
  const [lookupOrderNumber, setLookupOrderNumber] = useState('');
  const [lookupVerification, setLookupVerification] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [lookupResult, setLookupResult] = useState<LookupResult | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        setLoading(true);
        const res = await optionalAuthFetch('/api/public/catalog');
        if (!res.ok) throw new Error('Unable to load menu right now.');
        const data: CatalogResponse = await res.json();
        if (!active) return;
        setCatalog(data);
        // Never pre-select a delivery location; require choosing Remera or Kacyiru at checkout.
        setSelectedLocationId('');
        setLocationError(false);
        setCart({});
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load menu.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [user?.email]);

  const selectedLocation = catalog?.locations.find((l) => l.id === selectedLocationId) ?? null;

  const filteredProducts = useMemo(() => {
    if (!catalog) return [];
    if (categoryFilter === 'all') return catalog.products;
    return catalog.products.filter((p) => p.category === categoryFilter);
  }, [catalog, categoryFilter]);

  const cartLines = useMemo(() => {
    if (!catalog) return [];
    const prodMap = new Map(catalog.products.map((p) => [p.id, p]));
    return Object.entries(cart)
      .filter(([, qty]) => qty > 0)
      .map(([productId, qty]) => {
        const product = prodMap.get(productId);
        return product ? { product, qty, lineTotal: product.priceRwf * qty } : null;
      })
      .filter((x): x is { product: CatalogProduct; qty: number; lineTotal: number } => Boolean(x));
  }, [cart, catalog]);

  const cartCount = cartLines.reduce((s, l) => s + l.qty, 0);
  const cartTotal = cartLines.reduce((s, l) => s + l.lineTotal, 0);
  const maxPrepMinutes = useMemo(() => {
    if (cartLines.length > 0) {
      return Math.max(...cartLines.map((l) => l.product.prepMinutes ?? 30));
    }
    if (catalog?.products.length) {
      return Math.max(...catalog.products.map((p) => p.prepMinutes ?? 30));
    }
    return 30;
  }, [cartLines, catalog]);
  const liveTiming = useMemo(
    () => computeWheelTiming(wheelValue.expectedDate, wheelValue.shiftStartTime24, maxPrepMinutes),
    [wheelValue.expectedDate, wheelValue.shiftStartTime24, maxPrepMinutes],
  );

  const adjustQty = (productId: string, delta: number, maxQty: number) => {
    setCart((prev) => {
      const next = Math.max(0, Math.min(maxQty, (prev[productId] ?? 0) + delta));
      if (next === 0) {
        const copy = { ...prev };
        delete copy[productId];
        return copy;
      }
      return { ...prev, [productId]: next };
    });
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError('');
    if (cartLines.length === 0) {
      setSubmitError('Select at least one meal or drink before confirming.');
      return;
    }
    if (!selectedLocationId) {
      setLocationError(true);
      setSubmitError('Please select a delivery location (Remera or Kacyiru) before confirming your order.');
      return;
    }
    setLocationError(false);
    if (!employeeName.trim() || !employeePhone.trim()) {
      setSubmitError('Enter your name and phone number.');
      return;
    }
    if (liveTiming.isInPast) {
      setSubmitError('Selected date and time is in the past. Pick a present or future shift window.');
      return;
    }
    try {
      setSubmitting(true);
      const res = await optionalAuthFetch('/api/public/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employeeName: employeeName.trim(),
          employeePhone: employeePhone.trim(),
          customerEmail: customerEmail.trim() || undefined,
          locationId: selectedLocationId,
          expectedDate: wheelValue.expectedDate,
          shiftStartTime: wheelValue.shiftStartTime24,
          fulfillmentMethod: liveTiming.isTightWindow ? fulfillmentMethod : fulfillmentMethod,
          items: cartLines.map((l) => ({ productId: l.product.id, quantity: l.qty })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not submit order.');
      setConfirmation(data.order);
      setPayPhone(employeePhone.trim());
      setPayFeedback('');
      setPayError('');
      setCart({});
      setMobileCartOpen(false);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Order failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitPaymentRef = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmation) return;
    setPayError('');
    setPayFeedback('');
    try {
      setPaySubmitting(true);
      const res = await optionalAuthFetch('/api/public/orders/submit-payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderNumber: confirmation.orderNumber,
          verification: confirmation.lookupCode,
          method: payMethod,
          referenceCode: payRef.trim(),
          payerPhone: payPhone.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not submit payment reference.');
      setConfirmation((prev) =>
        prev
          ? {
              ...prev,
              orderStatus: data.orderStatus,
              paymentStatus: data.paymentStatus,
            }
          : prev,
      );
      setPayFeedback(`Reference ${data.referenceCode} submitted. Waiting for supervisor verification before preparation.`);
      setPayRef('');
    } catch (err) {
      setPayError(err instanceof Error ? err.message : 'Payment reference error.');
    } finally {
      setPaySubmitting(false);
    }
  };

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLookupError('');
    setLookupResult(null);
    try {
      setLookupLoading(true);
      const res = await optionalAuthFetch('/api/public/orders/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderNumber: lookupOrderNumber.trim(),
          verification: lookupVerification.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Order not found.');
      setLookupResult(data.order);
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : 'Unable to look up order.');
    } finally {
      setLookupLoading(false);
    }
  };

  const renderOrderSummaryForm = () => (
    <form onSubmit={handlePlaceOrder} className="space-y-4">
      <div>
        <h2 className="text-base font-semibold text-[#141715]">Your Order</h2>
        <p className="text-xs text-[#6A736E] mt-0.5">
          {selectedLocation ? selectedLocation.name : 'Choose delivery site below'} ·{' '}
          {liveTiming.expectedDate} · Shift {liveTiming.shiftStartLabel} (arrive {liveTiming.targetArrivalTime})
        </p>
      </div>

      {cartLines.length === 0 ? (
        <div className="py-8 text-center border border-dashed border-[#D3D9D4] rounded-xl text-sm text-[#6A736E]">
          Tap + on meals or drinks to build your pre-shift order.
        </div>
      ) : (
        <div className="divide-y divide-[#ECEFEA] border-y border-[#ECEFEA]">
          {cartLines.map(({ product, qty, lineTotal }) => (
            <div key={product.id} className="py-3 flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium text-[#141715] truncate">{product.name}</div>
                <div className="text-xs text-[#6A736E] font-mono tabular-nums">
                  {formatRwf(product.priceRwf)} each
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <div className="flex items-center gap-0.5 bg-[#EFF5F2] rounded-lg p-0.5">
                  <button
                    type="button"
                    onClick={() => adjustQty(product.id, -1, product.remainingQty ?? product.maxDailyQty)}
                    className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded-md bg-white text-[#141715] border border-[#DCE1DC] hover:bg-[#F3F5F2] cursor-pointer"
                    aria-label={`Decrease ${product.name}`}
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <span className="w-6 text-center text-xs font-mono font-semibold tabular-nums text-[#0F4C3A]">
                    {qty}
                  </span>
                  <button
                    type="button"
                    disabled={qty >= (product.remainingQty ?? product.maxDailyQty)}
                    onClick={() => adjustQty(product.id, 1, product.remainingQty ?? product.maxDailyQty)}
                    className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded-md bg-[#0F4C3A] text-white hover:bg-[#0A372A] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    aria-label={`Increase ${product.name}`}
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>
                <span className="text-xs sm:text-sm font-semibold font-mono tabular-nums text-[#141715] min-w-[68px] text-right">
                  {formatRwf(lineTotal)}
                </span>
                <button
                  type="button"
                  onClick={() => adjustQty(product.id, -qty, product.remainingQty ?? product.maxDailyQty)}
                  className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-lg text-[#6A736E] hover:bg-[#F3F5F2] hover:text-[#B91C1C] cursor-pointer"
                  aria-label={`Remove ${product.name}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between text-sm">
        <span className="text-[#4B544F]">Total Amount</span>
        <span className="text-lg font-bold font-mono tabular-nums text-[#141715]">
          {formatRwf(cartTotal)}
        </span>
      </div>

      {/* Live Prep + 50-Min Team SLA Summary */}
      <div
        className={`p-3 rounded-xl border text-xs ${
          liveTiming.isTightWindow
            ? 'border-red-300 bg-red-50 text-red-900'
            : 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
        }`}
      >
        <div className="flex items-center justify-between gap-2 font-semibold">
          <span className="inline-flex items-center gap-1.5">
            {liveTiming.isTightWindow ? (
              <AlertTriangle className="w-3.5 h-3.5 text-red-600" />
            ) : (
              <Clock className="w-3.5 h-3.5 text-emerald-700" />
            )}
            {liveTiming.prepMinutesTotal}m prep + 50m team SLA = {liveTiming.totalRequiredMinutes}m
          </span>
          <span className="font-mono text-[11px]">
            {liveTiming.daysAhead === 0
              ? 'Today'
              : liveTiming.daysAhead === 1
                ? '+1 day'
                : `+${liveTiming.daysAhead} days`}
          </span>
        </div>
        {liveTiming.isTightWindow && (
          <p className="mt-1 text-[11px] leading-snug text-red-800">
            Marked <strong>RED (Tight Window)</strong> — still accepted! We will rush delivery or deposit in the <strong>Main Floor Cafeteria Cabinets</strong>.
          </p>
        )}
      </div>

      <div className="space-y-3 pt-2 border-t border-[#E2E5E1]">
        <div
          className={`p-3 rounded-xl border transition-colors ${
            locationError && !selectedLocationId
              ? 'border-[#DC2626] bg-[#FEF2F2]'
              : 'border-[#DCE1DC] bg-[#F8F9F7]'
          }`}
        >
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#141715]">
              <MapPin className={`w-3.5 h-3.5 ${locationError && !selectedLocationId ? 'text-[#B91C1C]' : 'text-[#0F4C3A]'}`} />
              Delivery Location
            </span>
            <span className={`text-[11px] font-medium ${locationError && !selectedLocationId ? 'text-[#B91C1C]' : 'text-[#6A736E]'}`}>
              Required
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {(catalog?.locations ?? []).map((loc) => (
              <button
                key={loc.id}
                type="button"
                onClick={() => {
                  setSelectedLocationId(loc.id);
                  setLocationError(false);
                  if (submitError.toLowerCase().includes('delivery location')) {
                    setSubmitError('');
                  }
                }}
                className={`min-h-[44px] px-3 py-2 text-xs sm:text-sm font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap truncate ${
                  selectedLocationId === loc.id
                    ? 'bg-[#0F4C3A] text-white border-[#0F4C3A]'
                    : locationError && !selectedLocationId
                      ? 'bg-white text-[#141715] border-[#FCA5A5] hover:border-[#DC2626]'
                      : 'bg-white text-[#37413B] border-[#CFD5D0] hover:border-[#0F4C3A]'
                }`}
              >
                {loc.name.replace('CCI ', '')}
              </button>
            ))}
          </div>
          {!selectedLocationId && (
            <p className={`mt-2 text-[11px] ${locationError ? 'text-[#B91C1C] font-medium' : 'text-[#6A736E]'}`}>
              First pick either Remera or Kacyiru to complete checkout.
            </p>
          )}
        </div>

        <div>
          <label htmlFor="emp-name" className="block text-xs font-medium text-[#37413B] mb-1">
            Full Name
          </label>
          <input
            id="emp-name"
            type="text"
            required
            value={employeeName}
            onChange={(e) => setEmployeeName(e.target.value)}
            placeholder="e.g. Aline Mukamana"
            className="w-full min-h-[44px] px-3 rounded-lg border border-[#CFD5D0] bg-white text-sm text-[#141715] focus:border-[#0F4C3A] focus:outline-none"
          />
        </div>
        <div>
          <label htmlFor="emp-phone" className="block text-xs font-medium text-[#37413B] mb-1">
            Phone Number (MoMo / Calls)
          </label>
          <input
            id="emp-phone"
            type="tel"
            required
            value={employeePhone}
            onChange={(e) => setEmployeePhone(e.target.value)}
            placeholder="+250 788 000 000"
            className="w-full min-h-[44px] px-3 rounded-lg border border-[#CFD5D0] bg-white text-sm text-[#141715] font-mono focus:border-[#0F4C3A] focus:outline-none"
          />
        </div>
        <div>
          <label htmlFor="emp-email" className="block text-xs font-medium text-[#37413B] mb-1">
            Email for Order Card &amp; Gmail Reminder {liveTiming.daysAhead > 0 ? '(Recommended for future orders)' : '(Optional)'}
          </label>
          <input
            id="emp-email"
            type="email"
            value={customerEmail}
            onChange={(e) => setCustomerEmail(e.target.value)}
            placeholder="name@company.com"
            className="w-full min-h-[44px] px-3 rounded-lg border border-[#CFD5D0] bg-white text-sm text-[#141715] focus:border-[#0F4C3A] focus:outline-none"
          />
        </div>
        <div>
          <span className="block text-xs font-medium text-[#37413B] mb-1.5">Handover Method</span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setFulfillmentMethod('direct_handover')}
              className={`min-h-[42px] px-3 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                fulfillmentMethod === 'direct_handover'
                  ? 'border-[#0F4C3A] bg-[#EFF5F2] text-[#0F4C3A]'
                  : 'border-[#D7DDD8] bg-white text-[#4B544F] hover:bg-[#F5F7F5]'
              }`}
            >
              Direct Handover
            </button>
            <button
              type="button"
              onClick={() => setFulfillmentMethod('main_floor_cabinets')}
              className={`min-h-[42px] px-2 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                fulfillmentMethod === 'main_floor_cabinets'
                  ? 'border-[#0F4C3A] bg-[#EFF5F2] text-[#0F4C3A]'
                  : 'border-[#D7DDD8] bg-white text-[#4B544F] hover:bg-[#F5F7F5]'
              }`}
            >
              Main Floor Cabinets
            </button>
          </div>
          {fulfillmentMethod === 'main_floor_cabinets' && (
            <p className="mt-2 text-xs text-[#6A736E] leading-relaxed">
              Deposit plan: our delivery person places your order in the <strong>Main Floor Cafeteria Cabinets</strong> and records either the cabinet position or a photo.
            </p>
          )}
        </div>
      </div>

      {submitError && (
        <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">
          {submitError}
        </div>
      )}

      <button
        type="submit"
        disabled={submitting || cartLines.length === 0}
        className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-[#0F4C3A] text-white text-sm font-semibold hover:bg-[#0A372A] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
      >
        {submitting ? 'Submitting Order…' : `Confirm Order · ${formatRwf(cartTotal)}`}
      </button>
      <p className="text-[11px] text-[#6A736E] leading-snug">
        Payment is verified before kitchen preparation begins. No account registration required.
      </p>
    </form>
  );

  if (mode === 'track') {
    return (
      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <div className="mb-6">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#141715]">
            Track Your Order
          </h1>
          <p className="mt-1.5 text-sm text-[#4B544F]">
            Enter your order number along with your phone number or 6-character lookup code. Only your order will be shown.
          </p>
        </div>

        <form onSubmit={handleLookup} className="bg-white border border-[#E2E5E1] rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="lookup-num" className="block text-xs font-medium text-[#37413B] mb-1">
                Order Number
              </label>
              <input
                id="lookup-num"
                type="text"
                required
                value={lookupOrderNumber}
                onChange={(e) => setLookupOrderNumber(e.target.value)}
                placeholder="e.g. RCK-DEMO-1001"
                className="w-full min-h-[44px] px-3 rounded-lg border border-[#CFD5D0] text-sm font-mono uppercase focus:border-[#0F4C3A] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="lookup-ver" className="block text-xs font-medium text-[#37413B] mb-1">
                Phone Number or Lookup Code
              </label>
              <input
                id="lookup-ver"
                type="text"
                required
                value={lookupVerification}
                onChange={(e) => setLookupVerification(e.target.value)}
                placeholder="e.g. +250788101001"
                className="w-full min-h-[44px] px-3 rounded-lg border border-[#CFD5D0] text-sm font-mono focus:border-[#0F4C3A] focus:outline-none"
              />
            </div>
          </div>

          {lookupError && (
            <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">
              {lookupError}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={lookupLoading}
              className="min-h-[44px] px-5 py-2 rounded-lg bg-[#0F4C3A] text-white text-sm font-semibold hover:bg-[#0A372A] inline-flex items-center gap-2 cursor-pointer"
            >
              <Search className="w-4 h-4" />
              {lookupLoading ? 'Checking…' : 'Check Status'}
            </button>
            <button
              type="button"
              onClick={() => onSwitchMode('order')}
              className="min-h-[44px] px-4 py-2 text-sm font-medium text-[#0F4C3A] hover:underline cursor-pointer"
            >
              Place a New Order
            </button>
          </div>
        </form>

        {lookupResult && (
          <div className="mt-6 bg-white border border-[#E2E5E1] rounded-2xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#ECEFEA] pb-4">
              <div>
                <div className="font-mono text-lg font-semibold text-[#141715]">
                  {lookupResult.orderNumber}
                </div>
                <div className="text-xs text-[#6A736E] mt-1">
                  {lookupResult.employeeName} · {lookupResult.locationName} · {lookupResult.shiftLabel}
                </div>
              </div>
              <div className="flex flex-col items-end gap-1">
                <OrderStatusText status={lookupResult.orderStatus} />
                <span className="text-xs text-[#6A736E]">
                  Payment: {lookupResult.paymentStatus}
                </span>
              </div>
            </div>

            <div className="grid sm:grid-cols-3 gap-4 text-sm">
              <div>
                <div className="text-xs text-[#6A736E]">Target Arrival</div>
                <div className="font-semibold font-mono text-[#141715] mt-0.5">
                  {lookupResult.targetArrivalTime || 'Scheduled pre-shift'}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#6A736E]">Handover Method</div>
                <div className="font-medium text-[#141715] mt-0.5 capitalize">
                  {lookupResult.fulfillmentMethod.replace(/_/g, ' ')}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#6A736E]">Total Amount</div>
                <div className="font-bold font-mono tabular-nums text-[#141715] mt-0.5">
                  {formatRwf(lookupResult.totalAmountRwf)}
                </div>
              </div>
            </div>

            {lookupResult.storage && (
              <div className="p-4 rounded-xl bg-[#EFF5F2] border border-[#CDE0D7] text-sm space-y-2">
                <div className="font-semibold text-[#0F4C3A]">Main Floor Cafeteria Cabinets Placement</div>
                <p className="text-xs text-[#314239]">
                  {lookupResult.storage.storageAreaName}
                  {lookupResult.storage.cabinetPosition ? ` · Position: ${lookupResult.storage.cabinetPosition}` : ''}
                  {' · '}Accepted by {lookupResult.storage.acceptedByPerson} · {formatShortDate(lookupResult.storage.depositedAt)}
                </p>
                {lookupResult.storage.cabinetImageDataUrl && (
                  <img
                    src={lookupResult.storage.cabinetImageDataUrl}
                    alt="Placed cabinet position proof"
                    className="w-full max-w-xs rounded-xl border border-[#CDE0D7] object-cover"
                  />
                )}
              </div>
            )}

            <div className="divide-y divide-[#ECEFEA] border-y border-[#ECEFEA]">
              {lookupResult.items.map((item, i) => (
                <div key={`${item.name}-${i}`} className="py-2.5 flex justify-between text-sm">
                  <span className="text-[#141715]">
                    {item.quantity} × {item.name}
                  </span>
                  <span className="font-mono tabular-nums text-[#37413B]">
                    {formatRwf(item.lineTotalRwf)}
                  </span>
                </div>
              ))}
            </div>

            {lookupResult.updates.length > 0 && (
              <div>
                <h3 className="text-xs font-semibold text-[#4B544F] mb-2">Order Updates</h3>
                <div className="space-y-2">
                  {lookupResult.updates.map((u, idx) => (
                    <div key={idx} className="text-xs border-b border-[#F1F3F0] pb-2">
                      <div className="flex justify-between gap-2">
                        <span className="font-semibold text-[#141715]">{u.title}</span>
                        <span className="text-[#6A736E] font-mono">{formatShortDate(u.createdAt)}</span>
                      </div>
                      <p className="text-[#4B544F] mt-0.5">{u.message}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </main>
    );
  }

  if (confirmation) {
    const payInfo = catalog?.paymentInstructions;
    return (
      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <div className="bg-white border border-[#E2E5E1] rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="flex items-start justify-between gap-4 border-b border-[#ECEFEA] pb-5">
            <div>
              <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#15803D]">
                <CheckCircle2 className="w-5 h-5" />
                Order Submitted
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold font-mono tracking-tight text-[#141715] mt-1">
                {confirmation.orderNumber}
              </h1>
              <p className="text-xs text-[#6A736E] mt-1">
                Save your private lookup code: <strong className="font-mono text-[#141715]">{confirmation.lookupCode}</strong>
              </p>
            </div>
            <div className="text-right">
              <div className="text-xs text-[#6A736E]">Total Due</div>
              <div className="text-xl font-bold font-mono tabular-nums text-[#141715]">
                {formatRwf(confirmation.totalAmountRwf)}
              </div>
            </div>
          </div>

          {confirmation.isTightWindow && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-300 text-xs text-red-900 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <div>
                <strong>Marked RED — Tight Delivery Window:</strong> Accepted on an urgent schedule ({confirmation.prepMinutesTotal ?? 30}m prep + 50m team SLA). If needed, your order will be deposited in the <strong>Main Floor Cafeteria Cabinets</strong> with position/photo proof.
              </div>
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-4 text-sm">
            <div>
              <div className="text-xs text-[#6A736E]">Employee</div>
              <div className="font-medium text-[#141715]">{confirmation.employeeName}</div>
            </div>
            <div>
              <div className="text-xs text-[#6A736E]">Location & Shift</div>
              <div className="font-medium text-[#141715]">
                {confirmation.locationName} · {confirmation.shiftLabel}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#6A736E]">Expected Arrival</div>
              <div className="font-semibold font-mono text-[#0F4C3A]">
                {confirmation.targetArrivalTime} ({confirmation.expectedDate})
              </div>
            </div>
            <div>
              <div className="text-xs text-[#6A736E]">Status</div>
              <div className="mt-0.5 flex flex-col gap-0.5">
                <OrderStatusText status={confirmation.orderStatus} />
                <span className="text-xs text-[#6A736E]">Payment: {confirmation.paymentStatus}</span>
              </div>
            </div>
          </div>

          <div className="divide-y divide-[#ECEFEA] border-y border-[#ECEFEA]">
            {confirmation.items.map((item, i) => (
              <div key={i} className="py-2.5 flex justify-between text-sm">
                <span>
                  {item.quantity} × {item.name}
                </span>
                <span className="font-mono tabular-nums">{formatRwf(item.lineTotalRwf)}</span>
              </div>
            ))}
          </div>

          {/* Payment Instructions & Reference Submission */}
          <div className="p-4 sm:p-5 rounded-xl bg-[#F6F7F5] border border-[#DFE4DE] space-y-4">
            <div>
              <h2 className="text-base font-semibold text-[#141715]">Payment Verification Workflow</h2>
              <p className="text-xs text-[#4B544F] mt-1 leading-relaxed">
                {payInfo?.providerNote ||
                  'Send payment to the official RCK MoMo code below, then submit your transaction reference. Kitchen preparation starts only after payment is verified.'}
              </p>
            </div>
            <div className="grid sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 bg-white rounded-lg border border-[#E2E5E1]">
                <div className="text-[#6A736E]">MTN MoMo Pay</div>
                <div className="font-mono font-semibold text-sm text-[#141715] mt-0.5">
                  {payInfo?.mtnMomoCode || '123456'}
                </div>
                <div className="text-[#4B544F] mt-0.5">{payInfo?.mtnMomoName || 'Rwanda Cloud Kitchens'}</div>
              </div>
              <div className="p-3 bg-white rounded-lg border border-[#E2E5E1]">
                <div className="text-[#6A736E]">Airtel Money</div>
                <div className="font-mono font-semibold text-sm text-[#141715] mt-0.5">
                  {payInfo?.airtelMoneyNumber || '+250 730 000 100'}
                </div>
                <div className="text-[#4B544F] mt-0.5">Use {confirmation.orderNumber} as reason</div>
              </div>
            </div>

            {confirmation.paymentStatus === 'Awaiting payment' && (
              <form onSubmit={handleSubmitPaymentRef} className="space-y-3 pt-2">
                <div className="grid sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#37413B] mb-1">Method</label>
                    <select
                      value={payMethod}
                      onChange={(e) => setPayMethod(e.target.value as 'mtn_momo' | 'airtel_money' | 'bank_transfer')}
                      className="w-full min-h-[42px] px-2.5 rounded-lg border border-[#CFD5D0] bg-white text-sm"
                    >
                      <option value="mtn_momo">MTN MoMo</option>
                      <option value="airtel_money">Airtel Money</option>
                      <option value="bank_transfer">Bank Transfer</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#37413B] mb-1">Transaction Reference</label>
                    <input
                      type="text"
                      required
                      value={payRef}
                      onChange={(e) => setPayRef(e.target.value)}
                      placeholder="e.g. MOMO-992104"
                      className="w-full min-h-[42px] px-3 rounded-lg border border-[#CFD5D0] bg-white text-sm font-mono uppercase"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#37413B] mb-1">Payer Phone</label>
                    <input
                      type="tel"
                      required
                      value={payPhone}
                      onChange={(e) => setPayPhone(e.target.value)}
                      className="w-full min-h-[42px] px-3 rounded-lg border border-[#CFD5D0] bg-white text-sm font-mono"
                    />
                  </div>
                </div>
                {payError && <div className="text-xs text-[#B91C1C]">{payError}</div>}
                <button
                  type="submit"
                  disabled={paySubmitting}
                  className="min-h-[44px] px-5 py-2 rounded-lg bg-[#0F4C3A] text-white text-sm font-semibold hover:bg-[#0A372A] cursor-pointer"
                >
                  {paySubmitting ? 'Submitting Reference…' : 'Submit Payment Reference'}
                </button>
              </form>
            )}

            {payFeedback && (
              <div className="p-3 rounded-lg bg-[#ECFDF3] border border-[#BBF7D0] text-xs text-[#15803D] font-medium">
                {payFeedback}
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => {
                setLookupOrderNumber(confirmation.orderNumber);
                setLookupVerification(confirmation.lookupCode);
                setConfirmation(null);
                onSwitchMode('track');
              }}
              className="min-h-[44px] px-5 py-2 rounded-lg bg-[#141715] text-white text-sm font-medium cursor-pointer"
            >
              Track This Order
            </button>
            {confirmation.customerEmail && (
              <button
                type="button"
                onClick={() =>
                  setPendingReminderEmail(
                    buildOrderReminderEmail(
                      {
                        orderNumber: confirmation.orderNumber,
                        employeeName: confirmation.employeeName,
                        locationName: confirmation.locationName,
                        expectedDate: confirmation.expectedDate,
                        shiftStartTime: confirmation.shiftStartTime || confirmation.shiftLabel,
                        targetArrivalTime: confirmation.targetArrivalTime,
                        totalAmountRwf: confirmation.totalAmountRwf,
                        prepMinutesTotal: confirmation.prepMinutesTotal,
                        totalRequiredMinutes: confirmation.totalRequiredMinutes,
                        isTightWindow: confirmation.isTightWindow,
                        depositPlan: confirmation.depositPlan,
                        orderStatus: confirmation.orderStatus,
                        paymentStatus: confirmation.paymentStatus,
                        items: confirmation.items,
                      },
                      confirmation.customerEmail!,
                    ),
                  )
                }
                className="min-h-[44px] px-5 py-2 rounded-lg border border-[#0F4C3A] text-sm font-semibold text-[#0F4C3A] hover:bg-[#EFF5F2] inline-flex items-center gap-2 cursor-pointer"
              >
                <Mail className="w-4 h-4" />
                Send Order Card via Gmail
              </button>
            )}
            <button
              type="button"
              onClick={() => setConfirmation(null)}
              className="min-h-[44px] px-5 py-2 rounded-lg border border-[#CFD5D0] text-sm font-medium text-[#141715] hover:bg-[#F3F5F2] cursor-pointer"
            >
              Place Another Order
            </button>
          </div>
        </div>
        <GmailConfirmModal
          open={Boolean(pendingReminderEmail)}
          email={pendingReminderEmail}
          title="Send Order Card Reminder via Gmail"
          onClose={() => setPendingReminderEmail(null)}
        />
      </main>
    );
  }

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 pb-24 lg:pb-12">
      {/* Compact Hero / Context Header */}
      <section className="mb-6 pb-6 border-b border-[#E2E5E1] flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-[#141715] text-balance">
            Pre-shift workplace meals for CCI Rwanda
          </h1>
          <p className="mt-2 text-sm sm:text-base text-[#4B544F] leading-relaxed">
            Order in under a minute, verify payment before preparation, and collect at CCI Remera or CCI Kacyiru 30 minutes before your shift begins.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onSwitchMode('track')}
          className="self-start lg:self-auto min-h-[44px] px-4 py-2 rounded-lg border border-[#CFD5D0] bg-white text-sm font-medium text-[#141715] hover:bg-[#F3F5F2] inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
        >
          <Search className="w-4 h-4 text-[#0F4C3A]" />
          Track Existing Order
        </button>
      </section>

      {error && (
        <div className="mb-6 p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#B91C1C]">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="bg-white border border-[#E2E5E1] rounded-2xl overflow-hidden animate-pulse">
              <div className="aspect-[4/3] bg-[#E8ECE7]" />
              <div className="p-4 space-y-2">
                <div className="h-4 bg-[#E8ECE7] rounded w-2/3" />
                <div className="h-3 bg-[#E8ECE7] rounded w-full" />
              </div>
            </div>
          ))}
        </div>
      ) : catalog && catalog.products.length === 0 ? (
        <div className="bg-white border border-[#E2E5E1] rounded-2xl p-10 text-center space-y-2">
          <h2 className="text-base font-semibold text-[#141715]">No menu items published yet</h2>
          <p className="text-sm text-[#6A736E]">
            Live locations, shifts, and menu items will appear here once added by the operations team.
          </p>
        </div>
      ) : (
        <div className="grid lg:grid-cols-12 gap-8 items-start">
          {/* Left: Shift, Category, Product Grid */}
          <div className="lg:col-span-8 space-y-6">
            {/* iPhone-Style Date & Time Wheel Picker (Delivery Location is selected at Checkout) */}
            <DateTimeWheelPicker
              value={wheelValue}
              maxPrepMinutes={maxPrepMinutes}
              onChange={(next: WheelDateTimeValue) => {
                setWheelValue({
                  expectedDate: next.expectedDate,
                  shiftStartTime24: next.shiftStartTime24,
                });
              }}
            />

            {/* Category Filter Tabs */}
            <div className="flex items-center gap-1 p-1 bg-[#E9EDE8] rounded-xl w-fit max-w-full overflow-x-auto">
              {[
                { id: 'all', label: 'All Menu' },
                { id: 'meal', label: 'Meals' },
                { id: 'wrap', label: 'Wraps' },
                { id: 'drink', label: 'Drinks' },
                { id: 'side', label: 'Sides' },
              ].map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategoryFilter(cat.id)}
                  className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    categoryFilter === cat.id
                      ? 'bg-white text-[#141715] shadow-sm'
                      : 'text-[#4B544F] hover:text-[#141715]'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            {/* Product Grid */}
            <div className="grid sm:grid-cols-2 gap-5">
              {filteredProducts.map((product) => {
                const qty = cart[product.id] ?? 0;
                const showFallback = !product.imageUrl || brokenImages[product.id];
                return (
                  <article
                    key={product.id}
                    className={`bg-white border border-[#E2E5E1] rounded-2xl overflow-hidden flex flex-col ${
                      !product.isAvailable ? 'opacity-70' : ''
                    }`}
                  >
                    <div className="aspect-[4/3] bg-[#EBEEEA] relative overflow-hidden">
                      {showFallback ? (
                        <ProductImageFallback name={product.name} category={product.category} />
                      ) : (
                        <img
                          src={product.imageUrl}
                          alt={product.name}
                          referrerPolicy="no-referrer"
                          onError={() => setBrokenImages((prev) => ({ ...prev, [product.id]: true }))}
                          className="w-full h-full object-cover"
                        />
                      )}
                    </div>
                    <div className="p-4 flex-1 flex flex-col">
                      <div className="text-xs text-[#6A736E] flex items-center gap-1.5">
                        <span className="truncate">{product.restaurantName}</span>
                        {product.isDailySpecial && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#0F4C3A] font-medium shrink-0">Daily Special</span>
                          </>
                        )}
                        {product.requiresRefrigeration && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="shrink-0">Chilled</span>
                          </>
                        )}
                      </div>
                      <h3 className="mt-1 text-base font-semibold text-[#141715]">
                        {product.name}
                      </h3>
                      <p className="mt-1 text-xs text-[#4B544F] leading-relaxed flex-1">
                        {product.description}
                      </p>

                      <div className="mt-4 pt-3 border-t border-[#ECEFEA] flex items-center justify-between gap-2">
                        <div>
                          <div className="text-base font-bold font-mono tabular-nums text-[#141715]">
                            {formatRwf(product.priceRwf)}
                          </div>
                          {!product.isAvailable ? (
                            <div className="text-[11px] font-medium text-[#B91C1C]">
                              Unavailable{product.unavailableReason ? ` · ${product.unavailableReason}` : ''}
                            </div>
                          ) : (
                            <div className="text-[11px] text-[#6A736E] flex flex-wrap items-center gap-1.5">
                              <span>In stock ({product.remainingQty} left)</span>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1 font-medium text-[#0F4C3A]">
                                <Clock className="w-3 h-3" />
                                Prep {product.prepMinutes ?? 30} min
                              </span>
                            </div>
                          )}
                        </div>

                        {product.isAvailable ? (
                          <div className="flex items-center gap-1 bg-[#EFF5F2] rounded-lg p-1 border border-[#DCE6DF]">
                            <button
                              type="button"
                              disabled={qty === 0}
                              onClick={() => adjustQty(product.id, -1, product.remainingQty)}
                              className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-md bg-white text-[#141715] border border-[#DCE1DC] hover:bg-[#F3F5F2] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                              aria-label={`Decrease quantity for ${product.name}`}
                            >
                              <Minus className="w-4 h-4" />
                            </button>
                            <span
                              className="w-8 text-center text-sm font-mono font-bold tabular-nums text-[#0F4C3A]"
                              aria-live="polite"
                            >
                              {qty}
                            </span>
                            <button
                              type="button"
                              disabled={qty >= product.remainingQty}
                              onClick={() => adjustQty(product.id, 1, product.remainingQty)}
                              className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-md bg-[#0F4C3A] text-white hover:bg-[#0A372A] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                              aria-label={`Increase quantity for ${product.name}`}
                            >
                              <Plus className="w-4 h-4" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled
                            className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#ECEFEA] text-[#6A736E] text-xs font-medium cursor-not-allowed"
                          >
                            Sold Out
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>

          {/* Right: Sticky Desktop Checkout Summary */}
          <aside className="hidden lg:block lg:col-span-4 sticky top-20 bg-white border border-[#E2E5E1] rounded-2xl p-5">
            {renderOrderSummaryForm()}
          </aside>
        </div>
      )}

      {/* Mobile Sticky Bottom Checkout Trigger (<= 15% height cap) */}
      {cartCount > 0 && (
        <div className="lg:hidden fixed bottom-0 left-0 right-0 z-30 p-3 bg-white/95 backdrop-blur-sm border-t border-[#E2E5E1]">
          <button
            type="button"
            onClick={() => setMobileCartOpen(true)}
            className="w-full min-h-[48px] px-4 rounded-xl bg-[#0F4C3A] text-white text-sm font-semibold flex items-center justify-between cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <ShoppingBag className="w-4 h-4" />
              Review Order ({cartCount})
            </span>
            <span className="font-mono tabular-nums">{formatRwf(cartTotal)}</span>
          </button>
        </div>
      )}

      {/* Mobile Checkout Sheet */}
      {mobileCartOpen && (
        <div className="lg:hidden fixed inset-0 z-50 bg-black/45 flex items-end">
          <div className="w-full max-h-[90vh] overflow-y-auto bg-white rounded-t-3xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="w-10 h-1 bg-[#CFD5D0] rounded-full mx-auto" />
              <button
                type="button"
                onClick={() => setMobileCartOpen(false)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg hover:bg-[#F3F5F2] cursor-pointer"
                aria-label="Close order drawer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderOrderSummaryForm()}
          </div>
        </div>
      )}
    </main>
  );
}
