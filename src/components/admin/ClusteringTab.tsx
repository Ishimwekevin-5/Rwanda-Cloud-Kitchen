import { useCallback, useEffect, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Copy, Pencil, PhoneCall, RefreshCw } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import type { AppUser } from '../../types.ts';
import { formatRwf, formatShortDate } from '../../types.ts';
import { OrderStatusText, RiskIndicator } from '../StatusText.tsx';
import { ConfirmDeleteButton } from '../ConfirmDeleteButton.tsx';

interface BatchManifestItem {
  allocationId: string;
  orderNumber: string;
  employeeName: string;
  employeePhone: string;
  productName: string;
  quantity: number;
  locationName: string;
  shiftLabel: string;
  paymentStatus: string;
  packagingLabel: string;
  orderStatus: string;
}

interface ProductionBatch {
  id: string;
  batchCode: string;
  restaurantId: string;
  restaurantName: string;
  restaurantPhone: string;
  locationName: string;
  shiftLabel: string;
  serviceDate: string;
  requiredPrepDeadline: string;
  requiredDispatchTime: string;
  requiredArrivalTime: string;
  totalOrders: number;
  totalUnits: number;
  totalAmountRwf: number;
  capacityLimit: number;
  capacityUtilizationPct: number;
  amberThresholdPct: number;
  redThresholdPct: number;
  riskLevel: string;
  confirmationStatus: string;
  estimatedReadyTime: string;
  lastContactedAt: string | null;
  lastContactOutcome: string;
  isDemo: boolean;
  backupRestaurant: { id: string; name: string; phone: string } | null;
  items: { id: string; productName: string; totalQuantity: number; lineTotalRwf: number }[];
  manifest: BatchManifestItem[];
  confirmations: { id: string; outcome: string; channel: string; notes: string; recordedByEmail: string; createdAt: string }[];
  generatedMessage: string;
}

export function ClusteringTab({ user }: { user: AppUser }) {
  const [batches, setBatches] = useState<ProductionBatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [rebuilding, setRebuilding] = useState(false);
  const [error, setError] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedManifest, setExpandedManifest] = useState<Record<string, boolean>>({});
  const [contactOutcome, setContactOutcome] = useState<Record<string, string>>({});
  const [contactEta, setContactEta] = useState<Record<string, string>>({});
  const [contactNotes, setContactNotes] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [editingBatchId, setEditingBatchId] = useState<string | null>(null);
  const [batchDraft, setBatchDraft] = useState({
    requiredPrepDeadline: '',
    requiredDispatchTime: '',
    requiredArrivalTime: '',
    estimatedReadyTime: '',
    capacityLimit: 30,
  });
  const [editingConfId, setEditingConfId] = useState<string | null>(null);
  const [confDraft, setConfDraft] = useState({ outcome: 'confirmed', notes: '' });

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const res = await authFetch('/api/ops/batches');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to load batches.');
      setBatches(data.batches ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Load failed.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRebuild = async () => {
    try {
      setRebuilding(true);
      const res = await authFetch('/api/ops/orders/rebuild-batches', { method: 'POST' });
      if (!res.ok) throw new Error('Rebuild failed.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rebuild error.');
    } finally {
      setRebuilding(false);
    }
  };

  const handleCopy = async (batch: ProductionBatch) => {
    try {
      await navigator.clipboard.writeText(batch.generatedMessage);
      setCopiedId(batch.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setError('Clipboard copy failed. Select and copy the message text manually.');
    }
  };

  const handleRecordOutcome = async (batchId: string) => {
    try {
      setSavingId(batchId);
      setError('');
      const outcome = contactOutcome[batchId] || 'confirmed';
      const res = await authFetch(`/api/ops/batches/${batchId}/contact`, {
        method: 'POST',
        body: JSON.stringify({
          outcome,
          channel: 'phone_call',
          estimatedCompletionTime: contactEta[batchId] ?? '',
          unavailableProductsNote: outcome === 'item_unavailable' ? contactNotes[batchId] ?? '' : '',
          notes: contactNotes[batchId] ?? '',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to save outcome.');
      setContactNotes((p) => ({ ...p, [batchId]: '' }));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSavingId(null);
    }
  };

  const handleDeleteBatch = async (batchId: string) => {
    try {
      setSavingId(batchId);
      setError('');
      const res = await authFetch(`/api/ops/batches/${batchId}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to delete batch.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setSavingId(null);
    }
  };

  const handleDeleteConfirmation = async (confirmationId: string) => {
    try {
      setSavingId(confirmationId);
      setError('');
      const res = await authFetch(`/api/ops/confirmations/${confirmationId}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to delete call log.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setSavingId(null);
    }
  };

  const handleSaveBatch = async (batchId: string) => {
    try {
      setSavingId(batchId);
      setError('');
      const res = await authFetch(`/api/ops/batches/${batchId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...batchDraft,
          capacityLimit: Number(batchDraft.capacityLimit),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to update batch.');
      setEditingBatchId(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setSavingId(null);
    }
  };

  const handleSaveConfirmation = async (confirmationId: string) => {
    try {
      setSavingId(confirmationId);
      setError('');
      const res = await authFetch(`/api/ops/confirmations/${confirmationId}`, {
        method: 'PATCH',
        body: JSON.stringify(confDraft),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to update call log.');
      setEditingConfId(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E2E5E1] pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#141715]">
            Production Clustering & Dispatch Instructions
          </h1>
          <p className="text-sm text-[#4B544F] mt-0.5">
            Paid orders are automatically aggregated by restaurant, CCI site, and shift while preserving every individual employee allocation.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleRebuild()}
          disabled={rebuilding}
          className="min-h-[40px] px-4 rounded-lg bg-[#0F4C3A] text-white text-xs font-semibold hover:bg-[#0A372A] inline-flex items-center gap-2 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${rebuilding ? 'animate-spin' : ''}`} />
          {rebuilding ? 'Recalculating…' : 'Recalculate Batches'}
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#B91C1C]">
          {error}
        </div>
      )}

      {loading ? (
        <div className="py-12 text-center text-sm text-[#6A736E]">Loading clustered production batches…</div>
      ) : batches.length === 0 ? (
        <div className="p-12 text-center bg-white border border-[#E2E5E1] rounded-2xl text-sm text-[#6A736E]">
          No paid orders are clustered yet. Verify an order payment to generate production batches automatically.
        </div>
      ) : (
        <div className="space-y-6">
          {batches.map((batch) => {
            const manifestOpen = Boolean(expandedManifest[batch.id]);
            const utilPct = Math.min(100, batch.capacityUtilizationPct);
            const barColor =
              batch.riskLevel === 'red'
                ? 'bg-[#DC2626]'
                : batch.riskLevel === 'amber'
                  ? 'bg-[#D97706]'
                  : 'bg-[#16A34A]';

            return (
              <section key={batch.id} className="bg-white border border-[#E2E5E1] rounded-2xl p-5 space-y-5">
                {/* Batch Header */}
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#ECEFEA] pb-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#6A736E]">
                      <span className="font-mono font-bold text-[#141715]">{batch.batchCode}</span>
                      <span aria-hidden="true">·</span>
                      <span>{batch.locationName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{batch.shiftLabel}</span>
                      {batch.isDemo && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Demo</span>
                        </>
                      )}
                    </div>
                    <h2 className="text-xl font-bold text-[#141715] mt-1">{batch.restaurantName}</h2>
                    <div className="mt-1 text-xs text-[#4B544F] flex flex-wrap gap-x-3 gap-y-1 font-mono tabular-nums">
                      <span>{batch.totalOrders} orders</span>
                      <span>{batch.totalUnits} units</span>
                      <span>Cost: {formatRwf(batch.totalAmountRwf)}</span>
                      <span>Prep by: {batch.requiredPrepDeadline}</span>
                      <span>Dispatch: {batch.requiredDispatchTime}</span>
                      <span>Arrive: {batch.requiredArrivalTime}</span>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-2">
                    <div className="flex items-center gap-3">
                      <RiskIndicator level={batch.riskLevel} />
                      <OrderStatusText status={batch.confirmationStatus} />
                    </div>
                    <div className="text-xs text-[#6A736E] font-mono">
                      Last contact: {batch.lastContactedAt ? `${formatShortDate(batch.lastContactedAt)} (${batch.lastContactOutcome})` : 'Not contacted yet'}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingBatchId(batch.id);
                          setBatchDraft({
                            requiredPrepDeadline: batch.requiredPrepDeadline,
                            requiredDispatchTime: batch.requiredDispatchTime,
                            requiredArrivalTime: batch.requiredArrivalTime,
                            estimatedReadyTime: batch.estimatedReadyTime || '',
                            capacityLimit: batch.capacityLimit,
                          });
                        }}
                        className="min-h-[30px] px-2.5 rounded-md text-[#0F4C3A] hover:bg-[#EFF5F2] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" aria-hidden="true" /> Edit Batch
                      </button>
                      {user.isOwner && (
                        <ConfirmDeleteButton
                          label="Delete Batch"
                          disabled={savingId === batch.id}
                          onConfirm={() => handleDeleteBatch(batch.id)}
                        />
                      )}
                    </div>
                  </div>
                </div>

                {editingBatchId === batch.id && (
                  <div className="grid sm:grid-cols-6 gap-2 items-end bg-[#F6F7F5] border border-[#E2E5E1] rounded-xl p-3 text-xs">
                    <div>
                      <label className="block text-[11px] text-[#4B544F] mb-1">Prep Deadline</label>
                      <input
                        type="text"
                        value={batchDraft.requiredPrepDeadline}
                        onChange={(e) => setBatchDraft((d) => ({ ...d, requiredPrepDeadline: e.target.value }))}
                        className="w-full min-h-[34px] px-2 rounded border border-[#CFD5D0] bg-white font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#4B544F] mb-1">Dispatch Time</label>
                      <input
                        type="text"
                        value={batchDraft.requiredDispatchTime}
                        onChange={(e) => setBatchDraft((d) => ({ ...d, requiredDispatchTime: e.target.value }))}
                        className="w-full min-h-[34px] px-2 rounded border border-[#CFD5D0] bg-white font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#4B544F] mb-1">Arrival Time</label>
                      <input
                        type="text"
                        value={batchDraft.requiredArrivalTime}
                        onChange={(e) => setBatchDraft((d) => ({ ...d, requiredArrivalTime: e.target.value }))}
                        className="w-full min-h-[34px] px-2 rounded border border-[#CFD5D0] bg-white font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#4B544F] mb-1">Est. Ready</label>
                      <input
                        type="text"
                        value={batchDraft.estimatedReadyTime}
                        onChange={(e) => setBatchDraft((d) => ({ ...d, estimatedReadyTime: e.target.value }))}
                        className="w-full min-h-[34px] px-2 rounded border border-[#CFD5D0] bg-white font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#4B544F] mb-1">Capacity</label>
                      <input
                        type="number"
                        min={1}
                        value={batchDraft.capacityLimit}
                        onChange={(e) => setBatchDraft((d) => ({ ...d, capacityLimit: Number(e.target.value) }))}
                        className="w-full min-h-[34px] px-2 rounded border border-[#CFD5D0] bg-white font-mono"
                      />
                    </div>
                    <div className="flex gap-1.5 justify-end">
                      <button
                        type="button"
                        disabled={savingId === batch.id}
                        onClick={() => void handleSaveBatch(batch.id)}
                        className="min-h-[34px] px-3 rounded-lg bg-[#0F4C3A] text-white font-semibold cursor-pointer"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingBatchId(null)}
                        className="min-h-[34px] px-3 rounded-lg border border-[#CFD5D0] bg-white cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {/* Capacity Bar */}
                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="text-[#4B544F]">
                      Capacity utilization ({batch.totalUnits} / {batch.capacityLimit} units · Amber ≥ {batch.amberThresholdPct}%, Red ≥ {batch.redThresholdPct}%)
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-[#141715]">
                      {batch.capacityUtilizationPct.toFixed(1)}%
                    </span>
                  </div>
                  <div className="h-2 bg-[#ECEFEA] rounded-full overflow-hidden">
                    <div className={`h-full ${barColor} transition-all`} style={{ width: `${utilPct}%` }} />
                  </div>
                  {batch.backupRestaurant && (
                    <p className="text-xs text-[#6A736E] mt-1.5">
                      Configured backup kitchen: <strong className="text-[#141715]">{batch.backupRestaurant.name}</strong> ({batch.backupRestaurant.phone})
                    </p>
                  )}
                </div>

                {/* Quantities + Production Message + Call Controls */}
                <div className="grid lg:grid-cols-12 gap-5">
                  <div className="lg:col-span-5 space-y-4">
                    <div>
                      <h3 className="text-xs font-semibold text-[#4B544F] mb-2">
                        Aggregated Production Quantities
                      </h3>
                      <div className="divide-y divide-[#F0F2EF] border-y border-[#F0F2EF]">
                        {batch.items.map((item) => (
                          <div key={item.id} className="py-2 flex items-center justify-between text-sm">
                            <span className="text-[#141715]">{item.productName}</span>
                            <span className="font-mono font-bold tabular-nums text-[#0F4C3A]">
                              {item.totalQuantity}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Communication & Call Outcome */}
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap gap-2">
                        <a
                          href={`tel:${batch.restaurantPhone.replace(/[^+\d]/g, '')}`}
                          className="min-h-[40px] px-3.5 rounded-lg bg-[#141715] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#2B312E]"
                        >
                          <PhoneCall className="w-3.5 h-3.5" />
                          Call {batch.restaurantPhone}
                        </a>
                        <button
                          type="button"
                          onClick={() => void handleCopy(batch)}
                          className="min-h-[40px] px-3.5 rounded-lg border border-[#CFD5D0] bg-white text-[#141715] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#F3F5F2] cursor-pointer"
                        >
                          {copiedId === batch.id ? <Check className="w-3.5 h-3.5 text-[#15803D]" /> : <Copy className="w-3.5 h-3.5" />}
                          {copiedId === batch.id ? 'Copied!' : 'Copy Production Message'}
                        </button>
                      </div>
                      <p className="text-[11px] text-[#6A736E]">
                        Opens your phone dialer using the verified restaurant number. Log the call outcome below.
                      </p>

                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <select
                          aria-label="Call outcome"
                          value={contactOutcome[batch.id] ?? 'confirmed'}
                          onChange={(e) => setContactOutcome((p) => ({ ...p, [batch.id]: e.target.value }))}
                          className="min-h-[38px] px-2.5 rounded-lg border border-[#CFD5D0] bg-white text-xs"
                        >
                          <option value="confirmed">Confirmed</option>
                          <option value="no_answer">No answer</option>
                          <option value="delayed">Delayed</option>
                          <option value="capacity_insufficient">Capacity insufficient</option>
                          <option value="item_unavailable">Item unavailable</option>
                          <option value="rejected">Rejected</option>
                          <option value="ready">Production ready</option>
                          <option value="escalated">Escalated</option>
                        </select>
                        <input
                          type="text"
                          placeholder="Est. ready (e.g. 5:00 PM)"
                          value={contactEta[batch.id] ?? ''}
                          onChange={(e) => setContactEta((p) => ({ ...p, [batch.id]: e.target.value }))}
                          className="min-h-[38px] px-2.5 rounded-lg border border-[#CFD5D0] text-xs font-mono"
                        />
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          placeholder="Call notes or unavailable item details…"
                          value={contactNotes[batch.id] ?? ''}
                          onChange={(e) => setContactNotes((p) => ({ ...p, [batch.id]: e.target.value }))}
                          className="flex-1 min-h-[38px] px-2.5 rounded-lg border border-[#CFD5D0] text-xs"
                        />
                        <button
                          type="button"
                          disabled={savingId === batch.id}
                          onClick={() => void handleRecordOutcome(batch.id)}
                          className="min-h-[38px] px-3.5 rounded-lg bg-[#0F4C3A] text-white text-xs font-semibold hover:bg-[#0A372A] whitespace-nowrap cursor-pointer"
                        >
                          {savingId === batch.id ? 'Saving…' : 'Log Outcome'}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Generated Structured Message */}
                  <div className="lg:col-span-7">
                    <h3 className="text-xs font-semibold text-[#4B544F] mb-2">
                      Generated Production Instruction
                    </h3>
                    <pre className="p-4 rounded-xl bg-[#F6F7F5] border border-[#E2E5E1] text-xs font-mono text-[#1F2522] whitespace-pre-wrap leading-relaxed">
                      {batch.generatedMessage}
                    </pre>
                  </div>
                </div>

                {/* Expandable Individual Order Manifest */}
                <div className="border-t border-[#ECEFEA] pt-4">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedManifest((p) => ({ ...p, [batch.id]: !p[batch.id] }))
                    }
                    className="min-h-[38px] inline-flex items-center gap-2 text-xs font-semibold text-[#0F4C3A] hover:underline cursor-pointer"
                  >
                    {manifestOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    Individual Order Manifest ({batch.manifest.length} allocations)
                  </button>

                  {manifestOpen && (
                    <div className="mt-3 overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-[#E2E5E1] text-left text-[#6A736E]">
                            <th className="py-2 pr-3 font-medium">Label</th>
                            <th className="py-2 pr-3 font-medium">Order</th>
                            <th className="py-2 pr-3 font-medium">Employee</th>
                            <th className="py-2 pr-3 font-medium">Item</th>
                            <th className="py-2 pr-3 font-medium text-right">Qty</th>
                            <th className="py-2 pr-3 font-medium">Payment</th>
                            <th className="py-2 font-medium">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#F0F2EF]">
                          {batch.manifest.map((m) => (
                            <tr key={m.allocationId}>
                              <td className="py-2 pr-3 font-mono font-semibold text-[#141715]">
                                {m.packagingLabel}
                              </td>
                              <td className="py-2 pr-3 font-mono">{m.orderNumber}</td>
                              <td className="py-2 pr-3">
                                <div className="font-medium text-[#141715]">{m.employeeName}</div>
                                <div className="font-mono text-[#6A736E]">{m.employeePhone}</div>
                              </td>
                              <td className="py-2 pr-3 text-[#141715]">{m.productName}</td>
                              <td className="py-2 pr-3 text-right font-mono font-semibold tabular-nums">
                                {m.quantity}
                              </td>
                              <td className="py-2 pr-3">
                                <OrderStatusText status={m.paymentStatus} />
                              </td>
                              <td className="py-2">
                                <OrderStatusText status={m.orderStatus} />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {batch.confirmations.length > 0 && (
                  <div className="border-t border-[#ECEFEA] pt-4 space-y-2">
                    <h3 className="text-xs font-semibold text-[#4B544F]">
                      Confirmation Call Log ({batch.confirmations.length})
                    </h3>
                    <div className="divide-y divide-[#F0F2EF] text-xs">
                      {batch.confirmations.map((c) => (
                        <div key={c.id} className="py-2">
                          {editingConfId === c.id ? (
                            <div className="flex flex-wrap items-center gap-2 bg-[#F6F7F5] p-2.5 rounded-lg border border-[#E2E5E1]">
                              <select
                                value={confDraft.outcome}
                                onChange={(e) => setConfDraft((d) => ({ ...d, outcome: e.target.value }))}
                                className="min-h-[32px] px-2 rounded border border-[#CFD5D0] bg-white text-xs"
                              >
                                <option value="confirmed">Confirmed</option>
                                <option value="no_answer">No answer</option>
                                <option value="delayed">Delayed</option>
                                <option value="capacity_insufficient">Capacity insufficient</option>
                                <option value="item_unavailable">Item unavailable</option>
                                <option value="rejected">Rejected</option>
                                <option value="ready">Production ready</option>
                                <option value="escalated">Escalated</option>
                              </select>
                              <input
                                type="text"
                                value={confDraft.notes}
                                onChange={(e) => setConfDraft((d) => ({ ...d, notes: e.target.value }))}
                                placeholder="Notes"
                                className="flex-1 min-h-[32px] px-2 rounded border border-[#CFD5D0] bg-white text-xs"
                              />
                              <button
                                type="button"
                                disabled={savingId === c.id}
                                onClick={() => void handleSaveConfirmation(c.id)}
                                className="min-h-[32px] px-2.5 rounded bg-[#0F4C3A] text-white font-semibold cursor-pointer"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingConfId(null)}
                                className="min-h-[32px] px-2.5 rounded border border-[#CFD5D0] bg-white cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <span className="font-mono font-semibold text-[#141715]">
                                  {c.outcome.replace(/_/g, ' ')}
                                </span>
                                <span className="text-[#6A736E]">
                                  {' '}· {c.recordedByEmail} · {formatShortDate(c.createdAt)}
                                </span>
                                {c.notes && <div className="text-[#4B544F] mt-0.5">{c.notes}</div>}
                              </div>
                              {user.isOwner && (
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingConfId(c.id);
                                      setConfDraft({ outcome: c.outcome, notes: c.notes || '' });
                                    }}
                                    className="min-h-[30px] px-2.5 rounded-md text-[#0F4C3A] hover:bg-[#EFF5F2] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" /> Edit
                                  </button>
                                  <ConfirmDeleteButton
                                    label="Remove"
                                    disabled={savingId === c.id}
                                    onConfirm={() => handleDeleteConfirmation(c.id)}
                                  />
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
