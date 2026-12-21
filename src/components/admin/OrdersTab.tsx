import { useCallback, useEffect, useState } from 'react';
import { Search, X, Clock, AlertTriangle, Mail } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import {
  buildOrderReminderEmail,
  buildTeamOrderAlertEmail,
  type GmailEmailPayload,
} from '../../lib/gmail.ts';
import type { AppUser } from '../../types.ts';
import { formatRwf, formatShortDate } from '../../types.ts';
import { OrderStatusText, RiskIndicator } from '../StatusText.tsx';
import { ConfirmDeleteButton } from '../ConfirmDeleteButton.tsx';
import { GmailConfirmModal } from '../GmailConfirmModal.tsx';

const STATUS_OPTIONS = [
  'Submitted',
  'Awaiting payment',
  'Payment under review',
  'Paid',
  'Awaiting restaurant confirmation',
  'Confirmed',
  'Preparing',
  'Quality checked',
  'Packed',
  'Dispatched',
  'Arrived at CCI',
  'Stored',
  'Collected',
  'Completed',
  'At risk',
  'Cancelled',
  'Refund pending',
  'Refunded',
];

interface OrderRow {
  id: string;
  orderNumber: string;
  employeeName: string;
  employeePhone: string;
  customerEmail?: string;
  locationName: string;
  shiftLabel: string;
  shiftStartTime?: string;
  restaurantName: string;
  primaryRestaurantId: string;
  orderStatus: string;
  paymentStatus: string;
  totalAmountRwf: number;
  fulfillmentMethod: string;
  depositPlan?: string;
  targetArrivalTime: string;
  expectedDate: string;
  prepMinutesTotal?: number;
  totalRequiredMinutes?: number;
  teamDeadlineAt?: string | null;
  isTightWindow?: boolean;
  reminderSentAt?: string | null;
  teamAlertSentAt?: string | null;
  internalNotes: string;
  cancelReason: string;
  riskLevel: string;
  isDemo: boolean;
  createdAt: string;
  items: { id: string; productNameSnapshot: string; quantity: number; lineTotalRwf: number }[];
  payment: { id: string; referenceCode: string; status: string; method: string } | null;
}

export function OrdersTab({ user }: { user: AppUser }) {
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [restaurants, setRestaurants] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('');
  const [selected, setSelected] = useState<OrderRow | null>(null);

  const [editStatus, setEditStatus] = useState('');
  const [editEmployeeName, setEditEmployeeName] = useState('');
  const [editEmployeePhone, setEditEmployeePhone] = useState('');
  const [editFulfillment, setEditFulfillment] = useState<
    'direct_handover' | 'approved_storage' | 'main_floor_cabinets'
  >('direct_handover');
  const [editNotes, setEditNotes] = useState('');
  const [editCancelReason, setEditCancelReason] = useState('');
  const [editReassignId, setEditReassignId] = useState('');
  const [createRefund, setCreateRefund] = useState(false);
  const [saving, setSaving] = useState(false);
  const [nowMs, setNowMs] = useState(Date.now());
  const [teamRecipients, setTeamRecipients] = useState<string[]>(['ishimwekevin199@gmail.com']);
  const [pendingEmail, setPendingEmail] = useState<{
    email: GmailEmailPayload;
    title: string;
    orderId: string;
    markType: 'reminder' | 'team_alert';
  } | null>(null);

  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  const formatCountdown = (deadlineIso?: string | null) => {
    if (!deadlineIso) return null;
    const diffMs = new Date(deadlineIso).getTime() - nowMs;
    const absSec = Math.floor(Math.abs(diffMs) / 1000);
    const m = Math.floor(absSec / 60);
    const s = absSec % 60;
    return {
      overdue: diffMs < 0,
      urgent: diffMs >= 0 && diffMs < 15 * 60 * 1000,
      label: `${m}m ${String(s).padStart(2, '0')}s`,
    };
  };

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter) params.set('status', statusFilter);
      if (paymentFilter) params.set('paymentStatus', paymentFilter);
      const [ordRes, restRes, setRes] = await Promise.all([
        authFetch(`/api/ops/orders?${params.toString()}`),
        authFetch('/api/admin/restaurants'),
        authFetch('/api/admin/settings'),
      ]);
      const ordData = await ordRes.json();
      const restData = await restRes.json();
      if (!ordRes.ok) throw new Error(ordData.error || 'Unable to load orders.');
      setOrders(ordData.orders ?? []);
      setRestaurants(restData.restaurants ?? []);
      if (setRes.ok) {
        const sData = await setRes.json();
        const found = (sData.settings ?? []).find(
          (s: { settingKey: string; settingValue?: { teamRecipients?: string[] } }) =>
            s.settingKey === 'gmail_team_settings',
        );
        if (Array.isArray(found?.settingValue?.teamRecipients) && found.settingValue.teamRecipients.length > 0) {
          setTeamRecipients(found.settingValue.teamRecipients);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load orders.');
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, paymentFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const openOrder = (order: OrderRow) => {
    setError('');
    setSelected(order);
    setEditStatus(order.orderStatus);
    setEditEmployeeName(order.employeeName);
    setEditEmployeePhone(order.employeePhone);
    setEditFulfillment(
      order.fulfillmentMethod === 'main_floor_cabinets'
        ? 'main_floor_cabinets'
        : order.fulfillmentMethod === 'approved_storage'
          ? 'approved_storage'
          : 'direct_handover',
    );
    setEditNotes(order.internalNotes);
    setEditCancelReason(order.cancelReason);
    setEditReassignId('');
    setCreateRefund(false);
  };

  const handleSave = async () => {
    if (!selected) return;
    try {
      setSaving(true);
      setError('');
      const res = await authFetch(`/api/ops/orders/${selected.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          orderStatus: editStatus,
          employeeName: editEmployeeName.trim() || undefined,
          employeePhone: editEmployeePhone.trim() || undefined,
          fulfillmentMethod: editFulfillment,
          internalNotes: editNotes,
          cancelReason: editCancelReason,
          reassignRestaurantId: editReassignId || undefined,
          createRefundOnCancel: createRefund,
          reason: editCancelReason || 'Operational update',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Update failed.');
      setSelected(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteOrder = async (orderId: string) => {
    try {
      setSaving(true);
      setError('');
      const res = await authFetch(`/api/ops/orders/${orderId}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Delete failed.');
      setSelected(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="border-b border-[#E2E5E1] pb-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#141715]">Order Management</h1>
          <p className="text-sm text-[#4B544F] mt-0.5">
            Search, inspect, edit, reassign, or cancel any order with full audit logging.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-[#6A736E] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Order ID, name, phone, kitchen…"
              className="min-h-[38px] pl-9 pr-3 rounded-lg border border-[#CFD5D0] bg-white text-xs w-56"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="min-h-[38px] px-3 rounded-lg border border-[#CFD5D0] bg-white text-xs"
          >
            <option value="">All Statuses</option>
            {STATUS_OPTIONS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value)}
            className="min-h-[38px] px-3 rounded-lg border border-[#CFD5D0] bg-white text-xs"
          >
            <option value="">All Payments</option>
            <option value="Awaiting payment">Awaiting payment</option>
            <option value="Payment under review">Payment under review</option>
            <option value="Paid">Paid</option>
            <option value="Rejected">Rejected</option>
            <option value="Refund pending">Refund pending</option>
            <option value="Refunded">Refunded</option>
          </select>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#B91C1C]">
          {error}
        </div>
      )}

      <div className="bg-white border border-[#E2E5E1] rounded-2xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[#E2E5E1] text-left text-xs text-[#6A736E] bg-[#F8FAF8]">
              <th className="py-3 px-4 font-medium">Order</th>
              <th className="py-3 px-4 font-medium">Employee</th>
              <th className="py-3 px-4 font-medium">Site / Shift</th>
              <th className="py-3 px-4 font-medium">Restaurant</th>
              <th className="py-3 px-4 font-medium">Payment</th>
              <th className="py-3 px-4 font-medium">Status</th>
              <th className="py-3 px-4 font-medium">Risk</th>
              <th className="py-3 px-4 font-medium text-right">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F0F2EF]">
            {loading ? (
              <tr>
                <td colSpan={8} className="py-10 text-center text-xs text-[#6A736E]">
                  Loading orders…
                </td>
              </tr>
            ) : orders.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-10 text-center text-xs text-[#6A736E]">
                  No matching orders found.
                </td>
              </tr>
            ) : (
              orders.map((o) => {
                const cd = formatCountdown(o.teamDeadlineAt);
                const done = ['Collected', 'Completed', 'Cancelled', 'Refunded'].includes(o.orderStatus);
                return (
                <tr
                  key={o.id}
                  onClick={() => openOrder(o)}
                  className={`hover:bg-[#F5F8F6] cursor-pointer transition-colors ${
                    o.isTightWindow ? 'bg-red-50/70' : ''
                  }`}
                >
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-1.5 font-mono text-xs font-semibold text-[#0F4C3A]">
                      <span>{o.orderNumber}</span>
                      {o.isTightWindow && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-red-100 px-1.5 py-0.5 font-sans text-[10px] font-bold text-red-800">
                          <AlertTriangle className="w-2.5 h-2.5" /> RED
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#6A736E]">
                      {formatShortDate(o.createdAt)} {o.isDemo && '· Demo'}
                    </div>
                    {cd && !done && (
                      <div
                        className={`mt-0.5 inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                          cd.overdue
                            ? 'bg-red-100 text-red-800'
                            : cd.urgent
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-emerald-50 text-emerald-800'
                        }`}
                      >
                        <Clock className="w-2.5 h-2.5" />
                        {cd.overdue ? `SLA -${cd.label}` : `50m SLA: ${cd.label}`}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-4">
                    <div className="text-xs font-medium text-[#141715]">{o.employeeName}</div>
                    <div className="text-[11px] font-mono text-[#6A736E]">{o.employeePhone}</div>
                  </td>
                  <td className="py-3 px-4 text-xs text-[#4B544F]">
                    <div>{o.locationName}</div>
                    <div className="text-[11px] text-[#6A736E]">
                      {o.expectedDate} · {o.targetArrivalTime} arrival
                    </div>
                  </td>
                  <td className="py-3 px-4 text-xs text-[#141715]">{o.restaurantName}</td>
                  <td className="py-3 px-4">
                    <OrderStatusText status={o.paymentStatus} />
                  </td>
                  <td className="py-3 px-4">
                    <OrderStatusText status={o.orderStatus} />
                  </td>
                  <td className="py-3 px-4">
                    <RiskIndicator level={o.riskLevel} />
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-xs font-semibold">
                    {formatRwf(o.totalAmountRwf)}
                  </td>
                </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Order Detail Modal / Drawer */}
      {selected && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-end">
          <div className="w-full max-w-lg h-full bg-white overflow-y-auto p-6 space-y-5 border-l border-[#E2E5E1]">
            <div className="flex items-start justify-between border-b border-[#ECEFEA] pb-4">
              <div>
                <div className="font-mono text-lg font-bold text-[#141715]">{selected.orderNumber}</div>
                <div className="text-xs text-[#6A736E] mt-0.5">
                  {selected.employeeName} · {selected.employeePhone}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg hover:bg-[#F3F5F2] cursor-pointer"
                aria-label="Close order details"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="divide-y divide-[#F0F2EF] border-y border-[#F0F2EF] text-sm">
              {selected.items.map((item) => (
                <div key={item.id} className="py-2 flex justify-between">
                  <span>
                    {item.quantity} × {item.productNameSnapshot}
                  </span>
                  <span className="font-mono tabular-nums">{formatRwf(item.lineTotalRwf)}</span>
                </div>
              ))}
              <div className="py-2.5 flex justify-between font-bold">
                <span>Total</span>
                <span className="font-mono tabular-nums">{formatRwf(selected.totalAmountRwf)}</span>
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[#37413B] mb-1">Employee Name</label>
                  <input
                    type="text"
                    value={editEmployeeName}
                    onChange={(e) => setEditEmployeeName(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-lg border border-[#CFD5D0] text-sm"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#37413B] mb-1">Employee Phone</label>
                  <input
                    type="tel"
                    value={editEmployeePhone}
                    onChange={(e) => setEditEmployeePhone(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-lg border border-[#CFD5D0] text-sm font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-[#37413B] mb-1">Fulfillment Method</label>
                <select
                  value={editFulfillment}
                  onChange={(e) =>
                    setEditFulfillment(
                      e.target.value as 'direct_handover' | 'approved_storage' | 'main_floor_cabinets',
                    )
                  }
                  className="w-full min-h-[40px] px-3 rounded-lg border border-[#CFD5D0] text-sm"
                >
                  <option value="direct_handover">Direct handover</option>
                  <option value="main_floor_cabinets">Main Floor Cafeteria Cabinets</option>
                  <option value="approved_storage">Approved cafeteria storage</option>
                </select>
              </div>

              {/* Quick Gmail Team Alert / Reminder Card Buttons */}
              <div className="p-3 rounded-xl border border-[#DCE1DC] bg-[#F8FAF8] space-y-2">
                <div className="flex items-center justify-between text-[11px] font-semibold text-[#141715]">
                  <span className="inline-flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-[#0F4C3A]" />
                    Gmail Alerts &amp; Timing
                  </span>
                  <span className="font-mono text-[#6A736E]">
                    {selected.prepMinutesTotal ?? 30}m prep + 50m SLA
                  </span>
                </div>
                {selected.isTightWindow && (
                  <p className="text-[11px] text-red-800 bg-red-50 border border-red-200 rounded-lg p-2">
                    <strong>RED Tight Window:</strong> Prioritize dispatch or deposit in Main Floor Cafeteria Cabinets with position/photo proof.
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setPendingEmail({
                        title: `Send Team Alert for ${selected.orderNumber}`,
                        orderId: selected.id,
                        markType: 'team_alert',
                        email: buildTeamOrderAlertEmail(
                          {
                            orderNumber: selected.orderNumber,
                            employeeName: selected.employeeName,
                            employeePhone: selected.employeePhone,
                            locationName: selected.locationName,
                            expectedDate: selected.expectedDate,
                            shiftStartTime: selected.shiftStartTime || selected.shiftLabel,
                            targetArrivalTime: selected.targetArrivalTime,
                            totalAmountRwf: selected.totalAmountRwf,
                            prepMinutesTotal: selected.prepMinutesTotal,
                            totalRequiredMinutes: selected.totalRequiredMinutes,
                            isTightWindow: selected.isTightWindow,
                            depositPlan: selected.depositPlan,
                            orderStatus: selected.orderStatus,
                            paymentStatus: selected.paymentStatus,
                            items: selected.items.map((i) => ({
                              name: i.productNameSnapshot,
                              quantity: i.quantity,
                              lineTotalRwf: i.lineTotalRwf,
                            })),
                          },
                          teamRecipients,
                        ),
                      })
                    }
                    className="min-h-[34px] px-3 rounded-lg bg-[#0F4C3A] text-white text-[11px] font-semibold cursor-pointer"
                  >
                    Send Team Alert (Gmail)
                  </button>
                  {selected.customerEmail && (
                    <button
                      type="button"
                      onClick={() =>
                        setPendingEmail({
                          title: `Send Reminder Card to ${selected.customerEmail}`,
                          orderId: selected.id,
                          markType: 'reminder',
                          email: buildOrderReminderEmail(
                            {
                              orderNumber: selected.orderNumber,
                              employeeName: selected.employeeName,
                              locationName: selected.locationName,
                              expectedDate: selected.expectedDate,
                              shiftStartTime: selected.shiftStartTime || selected.shiftLabel,
                              targetArrivalTime: selected.targetArrivalTime,
                              totalAmountRwf: selected.totalAmountRwf,
                              prepMinutesTotal: selected.prepMinutesTotal,
                              totalRequiredMinutes: selected.totalRequiredMinutes,
                              isTightWindow: selected.isTightWindow,
                              depositPlan: selected.depositPlan,
                              orderStatus: selected.orderStatus,
                              paymentStatus: selected.paymentStatus,
                              items: selected.items.map((i) => ({
                                name: i.productNameSnapshot,
                                quantity: i.quantity,
                                lineTotalRwf: i.lineTotalRwf,
                              })),
                            },
                            selected.customerEmail!,
                          ),
                        })
                      }
                      className="min-h-[34px] px-3 rounded-lg border border-[#0F4C3A] text-[#0F4C3A] text-[11px] font-semibold cursor-pointer"
                    >
                      Send Reminder Card
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="block font-medium text-[#37413B] mb-1">Update Order Status</label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-lg border border-[#CFD5D0] text-sm"
                >
                  {STATUS_OPTIONS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-medium text-[#37413B] mb-1">Reassign to Restaurant (optional)</label>
                <select
                  value={editReassignId}
                  onChange={(e) => setEditReassignId(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-lg border border-[#CFD5D0] text-sm"
                >
                  <option value="">Keep {selected.restaurantName}</option>
                  {restaurants
                    .filter((r) => r.id !== selected.primaryRestaurantId)
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block font-medium text-[#37413B] mb-1">Internal Operational Notes</label>
                <textarea
                  rows={3}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full p-3 rounded-lg border border-[#CFD5D0] text-xs"
                />
              </div>

              {editStatus === 'Cancelled' && (
                <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] space-y-2">
                  <label className="block font-medium text-[#B91C1C]">Cancellation Reason</label>
                  <input
                    type="text"
                    value={editCancelReason}
                    onChange={(e) => setEditCancelReason(e.target.value)}
                    placeholder="Required reason for audit log"
                    className="w-full min-h-[38px] px-3 rounded-lg border border-[#FCA5A5] bg-white text-xs"
                  />
                  {selected.paymentStatus === 'Paid' && (
                    <label className="inline-flex items-center gap-2 text-[#7F1D1D] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={createRefund}
                        onChange={(e) => setCreateRefund(e.target.checked)}
                      />
                      Create pending refund request ({formatRwf(selected.totalAmountRwf)})
                    </label>
                  )}
                </div>
              )}
            </div>

            {error && (
              <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">
                {error}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave()}
                className="flex-1 min-h-[44px] rounded-lg bg-[#0F4C3A] text-white text-sm font-semibold hover:bg-[#0A372A] cursor-pointer"
              >
                {saving ? 'Saving…' : 'Save Changes'}
              </button>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="min-h-[44px] px-5 rounded-lg border border-[#CFD5D0] text-sm font-medium cursor-pointer"
              >
                Cancel
              </button>
            </div>

            {user.isOwner && (
              <div className="pt-3 border-t border-[#ECEFEA] flex items-center justify-between gap-3">
                <span className="text-xs text-[#6A736E]">Permanently remove this order and rebuild batches.</span>
                <ConfirmDeleteButton
                  label="Delete Order"
                  disabled={saving}
                  onConfirm={() => handleDeleteOrder(selected.id)}
                />
              </div>
            )}
          </div>
        </div>
      )}

      <GmailConfirmModal
        open={Boolean(pendingEmail)}
        email={pendingEmail?.email ?? null}
        title={pendingEmail?.title}
        onClose={() => setPendingEmail(null)}
        onSent={async ({ recipients }) => {
          if (pendingEmail) {
            await authFetch(`/api/ops/orders/${pendingEmail.orderId}/mark-email-sent`, {
              method: 'POST',
              body: JSON.stringify({ type: pendingEmail.markType, recipients }),
            });
            await load();
          }
        }}
      />
    </div>
  );
}
