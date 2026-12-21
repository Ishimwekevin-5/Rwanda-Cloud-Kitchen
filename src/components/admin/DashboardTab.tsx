import { useCallback, useEffect, useState } from 'react';
import { authFetch } from '../../lib/firebase.ts';
import { formatRwf, type AppUser } from '../../types.ts';
import { OrderStatusText, RiskIndicator } from '../StatusText.tsx';

interface DashboardData {
  summary: {
    totalOrders: number;
    awaitingPaymentVerification: number;
    awaitingPayment: number;
    paidOrders: number;
    awaitingRestaurantConfirmation: number;
    inPreparation: number;
    readyForDispatch: number;
    dispatched: number;
    delivered: number;
    ordersAtRisk: number;
    emergencyReviews: number;
    redAlerts: number;
    amberAlerts: number;
    totalSalesRwf: number;
    totalFoodCostsRwf: number;
    packagingCostsRwf: number;
    deliveryCostsRwf: number;
    grossContributionRwf: number;
    outstandingRefundsRwf: number;
  };
  restaurantPerformance: {
    id: string;
    name: string;
    orders: number;
    paidOrders: number;
    batches: number;
    confirmedBatches: number;
    salesRwf: number;
    contributionRwf: number;
    atRiskCount: number;
  }[];
  sitePerformance: {
    id: string;
    name: string;
    orders: number;
    paidOrders: number;
    delivered: number;
    salesRwf: number;
  }[];
  shiftPerformance: {
    id: string;
    label: string;
    targetArrivalTime: string;
    orders: number;
    paidOrders: number;
    salesRwf: number;
  }[];
  filters: {
    locations: { id: string; name: string }[];
    shifts: { id: string; label: string; targetArrivalTime: string }[];
    restaurants: { id: string; name: string }[];
  };
  recentOrders: {
    id: string;
    orderNumber: string;
    employeeName: string;
    locationName: string;
    shiftLabel: string;
    restaurantName: string;
    totalAmountRwf: number;
    orderStatus: string;
    paymentStatus: string;
    riskLevel: string;
    isDemo: boolean;
  }[];
}

export function DashboardTab({ user, onNavigate }: { user: AppUser; onNavigate: (tab: string) => void }) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [locationId, setLocationId] = useState('');
  const [restaurantId, setRestaurantId] = useState('');
  const [shiftId, setShiftId] = useState('');
  const [date, setDate] = useState('');
  const [includeDemo, setIncludeDemo] = useState(user.isOwner);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const params = new URLSearchParams();
      if (locationId) params.set('locationId', locationId);
      if (restaurantId) params.set('restaurantId', restaurantId);
      if (shiftId) params.set('shiftId', shiftId);
      if (date) params.set('date', date);
      params.set('includeDemo', String(user.isOwner && includeDemo));
      const res = await authFetch(`/api/ops/dashboard?${params.toString()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Unable to load dashboard.');
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Dashboard failed to load.');
    } finally {
      setLoading(false);
    }
  }, [locationId, restaurantId, shiftId, date, includeDemo, user.isOwner]);

  useEffect(() => {
    void load();
  }, [load]);

  const s = data?.summary;

  return (
    <div className="space-y-6">
      {/* Header & Filters */}
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4 border-b border-[#E2E5E1] pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#141715]">Command Center Overview</h1>
          <p className="text-sm text-[#4B544F] mt-0.5">
            Live order flow, batch confirmations, risk alerts, and unit economics in RWF.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter location"
            value={locationId}
            onChange={(e) => setLocationId(e.target.value)}
            className="min-h-[38px] px-3 rounded-lg border border-[#CFD5D0] bg-white text-xs"
          >
            <option value="">All Sites</option>
            {data?.filters.locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter restaurant"
            value={restaurantId}
            onChange={(e) => setRestaurantId(e.target.value)}
            className="min-h-[38px] px-3 rounded-lg border border-[#CFD5D0] bg-white text-xs"
          >
            <option value="">All Restaurants</option>
            {data?.filters.restaurants.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter shift"
            value={shiftId}
            onChange={(e) => setShiftId(e.target.value)}
            className="min-h-[38px] px-3 rounded-lg border border-[#CFD5D0] bg-white text-xs"
          >
            <option value="">All Shifts</option>
            {data?.filters.shifts.map((sh) => (
              <option key={sh.id} value={sh.id}>
                {sh.label}
              </option>
            ))}
          </select>
          <input
            type="date"
            aria-label="Filter date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="min-h-[38px] px-3 rounded-lg border border-[#CFD5D0] bg-white text-xs font-mono"
          />
          {user.isOwner && (
            <label className="inline-flex items-center gap-1.5 text-xs text-[#4B544F] px-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeDemo}
                onChange={(e) => setIncludeDemo(e.target.checked)}
                className="rounded border-[#CFD5D0] accent-[#0F4C3A]"
              />
              Include demo
            </label>
          )}
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#B91C1C]">
          {error}
        </div>
      )}

      {/* Emergency Callout (only shown if open alerts exist) */}
      {s && s.emergencyReviews > 0 && (
        <div className="p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-[#B91C1C]">
              {s.emergencyReviews} unresolved emergency review{s.emergencyReviews === 1 ? '' : 's'} ({s.redAlerts} Red · {s.amberAlerts} Amber)
            </div>
            <p className="text-xs text-[#7F1D1D] mt-0.5">
              Alerts remain open until acknowledged and resolved with documented commitments.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('emergencies')}
            className="min-h-[38px] px-4 rounded-lg bg-[#B91C1C] text-white text-xs font-semibold hover:bg-[#991B1B] cursor-pointer"
          >
            Open Emergencies
          </button>
        </div>
      )}

      {loading && !data ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
            <div key={n} className="h-24 bg-white border border-[#E2E5E1] rounded-xl animate-pulse" />
          ))}
        </div>
      ) : s ? (
        <>
          {/* Operational Fulfillment Strip */}
          <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {[
              { label: 'Total Orders', value: s.totalOrders, nav: 'orders' },
              { label: 'Awaiting Payment Check', value: s.awaitingPaymentVerification, accent: s.awaitingPaymentVerification > 0 ? 'amber' : '', nav: 'payments' },
              { label: 'Paid Orders', value: s.paidOrders, nav: 'orders' },
              { label: 'Awaiting Kitchen Conf.', value: s.awaitingRestaurantConfirmation, nav: 'clustering' },
              { label: 'In Preparation', value: s.inPreparation, nav: 'clustering' },
              { label: 'Ready for Dispatch', value: s.readyForDispatch, nav: 'deliveries' },
              { label: 'Dispatched / Stored', value: s.dispatched, nav: 'deliveries' },
              { label: 'Delivered / Collected', value: s.delivered, nav: 'deliveries' },
              { label: 'Orders At Risk', value: s.ordersAtRisk, accent: s.ordersAtRisk > 0 ? 'red' : '', nav: 'emergencies' },
              { label: 'Open Emergencies', value: s.emergencyReviews, accent: s.emergencyReviews > 0 ? 'red' : '', nav: 'emergencies' },
            ].map((m) => (
              <button
                key={m.label}
                type="button"
                onClick={() => onNavigate(m.nav)}
                className="text-left bg-white border border-[#E2E5E1] rounded-xl p-4 hover:border-[#0F4C3A]/40 transition-colors cursor-pointer"
              >
                <div className="text-xs text-[#6A736E]">{m.label}</div>
                <div
                  className={`mt-1 text-2xl font-bold font-mono tabular-nums ${
                    m.accent === 'red'
                      ? 'text-[#B91C1C]'
                      : m.accent === 'amber'
                        ? 'text-[#B45309]'
                        : 'text-[#141715]'
                  }`}
                >
                  {m.value}
                </div>
              </button>
            ))}
          </section>

          {/* Financial Unit Economics Strip */}
          <section className="bg-white border border-[#E2E5E1] rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h2 className="text-base font-semibold text-[#141715]">Unit Economics (Paid Orders)</h2>
              <a
                href="/api/admin/finance/export"
                onClick={(e) => {
                  e.preventDefault();
                  void authFetch('/api/admin/finance/export')
                    .then((r) => r.text())
                    .then((csv) => {
                      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = 'rck-finance-report.csv';
                      a.click();
                      URL.revokeObjectURL(url);
                    });
                }}
                className="text-xs font-medium text-[#0F4C3A] hover:underline cursor-pointer"
              >
                Download CSV Report
              </a>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-6 gap-4 divide-y lg:divide-y-0 lg:divide-x divide-[#ECEFEA]">
              {[
                { label: 'Total Sales', value: formatRwf(s.totalSalesRwf) },
                { label: 'Food Costs', value: formatRwf(s.totalFoodCostsRwf) },
                { label: 'Packaging Costs', value: formatRwf(s.packagingCostsRwf) },
                { label: 'Delivery Costs', value: formatRwf(s.deliveryCostsRwf) },
                { label: 'Gross Contribution', value: formatRwf(s.grossContributionRwf), highlight: true },
                { label: 'Outstanding Refunds', value: formatRwf(s.outstandingRefundsRwf) },
              ].map((item, idx) => (
                <div key={item.label} className={`${idx > 0 ? 'pt-3 lg:pt-0 lg:pl-4' : ''}`}>
                  <div className="text-xs text-[#6A736E]">{item.label}</div>
                  <div
                    className={`mt-1 text-base font-bold font-mono tabular-nums ${
                      item.highlight ? 'text-[#0F4C3A]' : 'text-[#141715]'
                    }`}
                  >
                    {item.value}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Performance Tables */}
          <div className="grid lg:grid-cols-3 gap-5">
            {/* Restaurant Performance */}
            <section className="lg:col-span-2 bg-white border border-[#E2E5E1] rounded-2xl p-5 overflow-x-auto">
              <h2 className="text-base font-semibold text-[#141715] mb-3">Restaurant Performance</h2>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#E2E5E1] text-left text-xs text-[#6A736E]">
                    <th className="pb-2 font-medium">Restaurant</th>
                    <th className="pb-2 font-medium text-right">Paid Orders</th>
                    <th className="pb-2 font-medium text-right">Batches Conf.</th>
                    <th className="pb-2 font-medium text-right">Sales</th>
                    <th className="pb-2 font-medium text-right">At Risk</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0F2EF]">
                  {data.restaurantPerformance.map((r) => (
                    <tr key={r.id} className="hover:bg-[#F8FAF8]">
                      <td className="py-2.5 font-medium text-[#141715]">{r.name}</td>
                      <td className="py-2.5 text-right font-mono tabular-nums">{r.paidOrders}</td>
                      <td className="py-2.5 text-right font-mono tabular-nums">
                        {r.confirmedBatches}/{r.batches}
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums">{formatRwf(r.salesRwf)}</td>
                      <td className={`py-2.5 text-right font-mono tabular-nums ${r.atRiskCount > 0 ? 'text-[#B91C1C] font-semibold' : 'text-[#6A736E]'}`}>
                        {r.atRiskCount}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            {/* Site Performance */}
            <section className="bg-white border border-[#E2E5E1] rounded-2xl p-5">
              <h2 className="text-base font-semibold text-[#141715] mb-3">Site Performance</h2>
              <div className="divide-y divide-[#F0F2EF]">
                {data.sitePerformance.map((st) => (
                  <div key={st.id} className="py-3 flex items-center justify-between">
                    <div>
                      <div className="text-sm font-semibold text-[#141715]">{st.name}</div>
                      <div className="text-xs text-[#6A736E]">
                        {st.orders} orders · {st.delivered} delivered/stored
                      </div>
                    </div>
                    <div className="text-sm font-mono font-semibold tabular-nums text-[#141715]">
                      {formatRwf(st.salesRwf)}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Shift Performance & Recent Orders */}
          <div className="grid lg:grid-cols-3 gap-5">
            <section className="bg-white border border-[#E2E5E1] rounded-2xl p-5">
              <h2 className="text-base font-semibold text-[#141715] mb-3">Shift Performance</h2>
              <div className="divide-y divide-[#F0F2EF]">
                {data.shiftPerformance.map((sh) => (
                  <div key={sh.id} className="py-3 flex items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-medium text-[#141715]">{sh.label}</div>
                      <div className="text-xs text-[#6A736E]">Target arrival {sh.targetArrivalTime}</div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-mono font-semibold tabular-nums">{sh.orders} orders</div>
                      <div className="text-xs font-mono tabular-nums text-[#6A736E]">{formatRwf(sh.salesRwf)}</div>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="lg:col-span-2 bg-white border border-[#E2E5E1] rounded-2xl p-5 overflow-x-auto">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-base font-semibold text-[#141715]">Recent Orders</h2>
                <button
                  type="button"
                  onClick={() => onNavigate('orders')}
                  className="text-xs font-medium text-[#0F4C3A] hover:underline cursor-pointer"
                >
                  View All Orders
                </button>
              </div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#E2E5E1] text-left text-xs text-[#6A736E]">
                    <th className="pb-2 font-medium">Order</th>
                    <th className="pb-2 font-medium">Site</th>
                    <th className="pb-2 font-medium">Status</th>
                    <th className="pb-2 font-medium">Risk</th>
                    <th className="pb-2 font-medium text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0F2EF]">
                  {data.recentOrders.map((o) => (
                    <tr key={o.id} className="hover:bg-[#F8FAF8]">
                      <td className="py-2.5">
                        <div className="font-mono text-xs font-semibold text-[#141715]">
                          {o.orderNumber} {o.isDemo && <span className="font-sans font-normal text-[#6A736E]">· Demo</span>}
                        </div>
                        <div className="text-xs text-[#6A736E]">{o.employeeName}</div>
                      </td>
                      <td className="py-2.5 text-xs text-[#4B544F]">{o.locationName}</td>
                      <td className="py-2.5">
                        <OrderStatusText status={o.orderStatus} />
                      </td>
                      <td className="py-2.5">
                        <RiskIndicator level={o.riskLevel} />
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-xs font-semibold">
                        {formatRwf(o.totalAmountRwf)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>
        </>
      ) : null}
    </div>
  );
}
