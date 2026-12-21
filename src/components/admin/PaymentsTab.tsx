import { useCallback, useEffect, useState } from 'react';
import { Pencil } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import type { AppUser } from '../../types.ts';
import { formatRwf, formatShortDate } from '../../types.ts';
import { OrderStatusText } from '../StatusText.tsx';
import { ConfirmDeleteButton } from '../ConfirmDeleteButton.tsx';

interface PaymentRow {
  id: string;
  orderId: string;
  orderNumber: string;
  employeeName: string;
  employeePhone: string;
  method: string;
  amountRwf: number;
  referenceCode: string;
  payerPhone: string;
  status: string;
  submittedAt: string | null;
  verifications: { id: string; verifiedByEmail: string; decision: string; notes: string; verifiedAt: string }[];
}

interface RefundRow {
  id: string;
  orderNumber: string;
  employeeName: string;
  amountRwf: number;
  reason: string;
  status: string;
  processedByEmail: string;
  createdAt: string;
}

export function PaymentsTab({ user }: { user: AppUser }) {
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [refunds, setRefunds] = useState<RefundRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [checkedRef, setCheckedRef] = useState<Record<string, boolean>>({});
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editingPayId, setEditingPayId] = useState<string | null>(null);
  const [payDraft, setPayDraft] = useState({ referenceCode: '', payerPhone: '', method: 'momo_manual' });
  const [editingRefundId, setEditingRefundId] = useState<string | null>(null);
  const [refundDraft, setRefundDraft] = useState({ amountRwf: 0, reason: '', status: 'pending' });

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const res = await authFetch('/api/ops/payments');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to load payments.');
      setPayments(data.payments ?? []);
      setRefunds(data.refunds ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load payments.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const verifyPayment = async (paymentId: string, decision: 'verified' | 'rejected' | 'flagged') => {
    try {
      setBusyId(paymentId);
      setError('');
      const res = await authFetch(`/api/ops/payments/${paymentId}/verify`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          externalRefChecked: Boolean(checkedRef[paymentId]),
          notes: notesById[paymentId] ?? '',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Verification failed.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setBusyId(null);
    }
  };

  const updateRefund = async (refundId: string, status: 'approved' | 'processed' | 'rejected') => {
    try {
      setBusyId(refundId);
      setError('');
      const res = await authFetch(`/api/ops/refunds/${refundId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Refund update failed.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Refund update failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteRefund = async (refundId: string) => {
    try {
      setBusyId(refundId);
      setError('');
      const res = await authFetch(`/api/ops/refunds/${refundId}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Refund delete failed.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Refund delete failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSavePayment = async (paymentId: string) => {
    try {
      setBusyId(paymentId);
      setError('');
      const res = await authFetch(`/api/ops/payments/${paymentId}`, {
        method: 'PATCH',
        body: JSON.stringify(payDraft),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Payment update failed.');
      setEditingPayId(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment update failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveRefund = async (refundId: string) => {
    try {
      setBusyId(refundId);
      setError('');
      const res = await authFetch(`/api/ops/refunds/${refundId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          amountRwf: Number(refundDraft.amountRwf),
          reason: refundDraft.reason,
          status: refundDraft.status,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Refund update failed.');
      setEditingRefundId(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Refund update failed.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-[#E2E5E1] pb-4">
        <h1 className="text-2xl font-bold tracking-tight text-[#141715]">
          Payment Verification & Refunds
        </h1>
        <p className="text-sm text-[#4B544F] mt-0.5">
          Manual MVP reconciliation workflow. Never approve a payment from a screenshot alone—confirm the actual MoMo or bank transaction reference first.
        </p>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#B91C1C]">
          {error}
        </div>
      )}

      {loading ? (
        <div className="py-12 text-center text-sm text-[#6A736E]">Loading payment records…</div>
      ) : (
        <div className="space-y-5">
          <div className="bg-white border border-[#E2E5E1] rounded-2xl overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E2E5E1] text-left text-xs text-[#6A736E] bg-[#F8FAF8]">
                  <th className="py-3 px-4 font-medium">Order</th>
                  <th className="py-3 px-4 font-medium">Reference</th>
                  <th className="py-3 px-4 font-medium text-right">Amount</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium">Verification Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F2EF]">
                {payments.map((p) => {
                  const latest = p.verifications[0];
                  return (
                    <tr key={p.id} className="align-top">
                      <td className="py-3 px-4">
                        <div className="font-mono text-xs font-semibold text-[#141715]">{p.orderNumber}</div>
                        <div className="text-xs text-[#6A736E]">{p.employeeName} · {p.payerPhone}</div>
                      </td>
                      <td className="py-3 px-4">
                        {editingPayId === p.id ? (
                          <div className="space-y-1.5 min-w-[180px]">
                            <input
                              type="text"
                              value={payDraft.referenceCode}
                              onChange={(e) => setPayDraft((d) => ({ ...d, referenceCode: e.target.value }))}
                              placeholder="Reference code"
                              className="w-full min-h-[30px] px-2 rounded border border-[#CFD5D0] text-xs font-mono"
                            />
                            <input
                              type="tel"
                              value={payDraft.payerPhone}
                              onChange={(e) => setPayDraft((d) => ({ ...d, payerPhone: e.target.value }))}
                              placeholder="Payer phone"
                              className="w-full min-h-[30px] px-2 rounded border border-[#CFD5D0] text-xs font-mono"
                            />
                            <select
                              value={payDraft.method}
                              onChange={(e) => setPayDraft((d) => ({ ...d, method: e.target.value }))}
                              className="w-full min-h-[30px] px-2 rounded border border-[#CFD5D0] text-xs"
                            >
                              <option value="momo_manual">MoMo Manual</option>
                              <option value="bank_transfer">Bank Transfer</option>
                              <option value="cash_on_site">Cash on Site</option>
                              <option value="payroll_deduction">Payroll Deduction</option>
                            </select>
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                disabled={busyId === p.id}
                                onClick={() => void handleSavePayment(p.id)}
                                className="min-h-[28px] px-2.5 rounded bg-[#0F4C3A] text-white text-[11px] font-semibold cursor-pointer"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingPayId(null)}
                                className="min-h-[28px] px-2 rounded border border-[#CFD5D0] text-[11px] cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="font-mono text-xs font-semibold text-[#0F4C3A]">
                              {p.referenceCode || 'No reference submitted'}
                            </div>
                            <div className="flex items-center gap-2 text-[11px] text-[#6A736E] uppercase">
                              <span>{p.method.replace(/_/g, ' ')}</span>
                              {user.isOwner && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingPayId(p.id);
                                    setPayDraft({
                                      referenceCode: p.referenceCode || '',
                                      payerPhone: p.payerPhone || '',
                                      method: p.method || 'momo_manual',
                                    });
                                  }}
                                  className="inline-flex items-center gap-0.5 text-[#0F4C3A] normal-case font-medium hover:underline cursor-pointer"
                                >
                                  <Pencil className="w-3 h-3" aria-hidden="true" /> Edit
                                </button>
                              )}
                            </div>
                          </>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs font-bold">
                        {formatRwf(p.amountRwf)}
                      </td>
                      <td className="py-3 px-4">
                        <OrderStatusText status={p.status} />
                        {latest && (
                          <div className="text-[11px] text-[#6A736E] mt-1">
                            By {latest.verifiedByEmail} · {formatShortDate(latest.verifiedAt)}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 min-w-[280px]">
                        {p.status === 'verified' || p.status === 'refunded' ? (
                          <span className="text-xs text-[#15803D]">Verified and reconciled</span>
                        ) : (
                          <div className="space-y-2">
                            <label className="flex items-start gap-2 text-[11px] text-[#37413B] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={Boolean(checkedRef[p.id])}
                                onChange={(e) => setCheckedRef((prev) => ({ ...prev, [p.id]: e.target.checked }))}
                                className="mt-0.5 accent-[#0F4C3A]"
                              />
                              I verified reference in MoMo / bank statement
                            </label>
                            <input
                              type="text"
                              placeholder="Verification note"
                              value={notesById[p.id] ?? ''}
                              onChange={(e) => setNotesById((prev) => ({ ...prev, [p.id]: e.target.value }))}
                              className="w-full min-h-[34px] px-2.5 rounded-lg border border-[#CFD5D0] text-xs"
                            />
                            <div className="flex gap-2">
                              <button
                                type="button"
                                disabled={busyId === p.id}
                                onClick={() => void verifyPayment(p.id, 'verified')}
                                className="min-h-[34px] px-3 rounded-lg bg-[#0F4C3A] text-white text-xs font-semibold cursor-pointer"
                              >
                                Verify Paid
                              </button>
                              <button
                                type="button"
                                disabled={busyId === p.id}
                                onClick={() => void verifyPayment(p.id, 'rejected')}
                                className="min-h-[34px] px-3 rounded-lg border border-[#DC2626] text-[#B91C1C] text-xs font-medium cursor-pointer"
                              >
                                Reject
                              </button>
                            </div>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <section className="bg-white border border-[#E2E5E1] rounded-2xl p-5">
            <h2 className="text-base font-semibold text-[#141715] mb-3">Refund Queue ({refunds.length})</h2>
            {refunds.length === 0 ? (
              <p className="text-xs text-[#6A736E]">No refunds recorded yet.</p>
            ) : (
              <div className="divide-y divide-[#F0F2EF] text-xs">
                {refunds.map((r) => (
                  <div key={r.id} className="py-3 space-y-2">
                    {editingRefundId === r.id ? (
                      <div className="grid sm:grid-cols-4 gap-2 items-center bg-[#F6F7F5] p-3 rounded-xl border border-[#E2E5E1]">
                        <input
                          type="number"
                          min={1}
                          value={refundDraft.amountRwf}
                          onChange={(e) => setRefundDraft((d) => ({ ...d, amountRwf: Number(e.target.value) }))}
                          className="min-h-[34px] px-2.5 rounded-lg border border-[#CFD5D0] bg-white text-xs font-mono"
                        />
                        <input
                          type="text"
                          value={refundDraft.reason}
                          onChange={(e) => setRefundDraft((d) => ({ ...d, reason: e.target.value }))}
                          className="min-h-[34px] px-2.5 rounded-lg border border-[#CFD5D0] bg-white text-xs"
                        />
                        <select
                          value={refundDraft.status}
                          onChange={(e) => setRefundDraft((d) => ({ ...d, status: e.target.value }))}
                          className="min-h-[34px] px-2 rounded-lg border border-[#CFD5D0] bg-white text-xs"
                        >
                          <option value="pending">Pending</option>
                          <option value="approved">Approved</option>
                          <option value="processed">Processed (Refunded)</option>
                          <option value="rejected">Rejected</option>
                        </select>
                        <div className="flex gap-2 justify-end">
                          <button
                            type="button"
                            disabled={busyId === r.id}
                            onClick={() => void handleSaveRefund(r.id)}
                            className="min-h-[34px] px-3 rounded-lg bg-[#0F4C3A] text-white text-xs font-semibold cursor-pointer"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingRefundId(null)}
                            className="min-h-[34px] px-3 rounded-lg border border-[#CFD5D0] bg-white text-xs cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <span className="font-mono font-semibold">{r.orderNumber}</span> · {r.employeeName} ·{' '}
                          <span className="font-mono font-bold">{formatRwf(r.amountRwf)}</span>
                          <div className="text-[#6A736E] mt-0.5">{r.reason}</div>
                        </div>
                        <div className="flex items-center gap-2">
                          <OrderStatusText status={r.status} />
                          {user.isOwner && r.status !== 'processed' && (
                            <button
                              type="button"
                              disabled={busyId === r.id}
                              onClick={() => void updateRefund(r.id, 'processed')}
                              className="min-h-[32px] px-3 rounded-lg bg-[#0F4C3A] text-white text-xs font-semibold cursor-pointer"
                            >
                              Mark Refunded
                            </button>
                          )}
                          {user.isOwner && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingRefundId(r.id);
                                setRefundDraft({
                                  amountRwf: r.amountRwf,
                                  reason: r.reason,
                                  status: r.status,
                                });
                              }}
                              className="min-h-[30px] px-2.5 rounded-md text-[#0F4C3A] hover:bg-[#EFF5F2] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" aria-hidden="true" /> Edit
                            </button>
                          )}
                          {user.isOwner && (
                            <ConfirmDeleteButton
                              label="Delete"
                              disabled={busyId === r.id}
                              onConfirm={() => handleDeleteRefund(r.id)}
                            />
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
