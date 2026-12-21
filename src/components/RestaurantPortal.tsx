import { useEffect, useState } from 'react';
import { authFetch } from '../lib/firebase.ts';
import type { AppUser } from '../types.ts';
import { formatRwf } from '../types.ts';
import { OrderStatusText, RiskIndicator } from './StatusText.tsx';

interface RestaurantBatch {
  id: string;
  batchCode: string;
  restaurantName: string;
  locationName: string;
  shiftLabel: string;
  requiredPrepDeadline: string;
  requiredDispatchTime: string;
  requiredArrivalTime: string;
  totalOrders: number;
  totalUnits: number;
  totalAmountRwf: number;
  capacityLimit: number;
  capacityUtilizationPct: number;
  riskLevel: string;
  confirmationStatus: string;
  estimatedReadyTime: string;
  items: { id: string; productName: string; totalQuantity: number }[];
  manifest: { packagingLabel: string; productName: string; quantity: number }[];
}

export function RestaurantPortal({ user, onSignIn }: { user: AppUser | null; onSignIn: () => void }) {
  const [batches, setBatches] = useState<RestaurantBatch[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [etaByBatch, setEtaByBatch] = useState<Record<string, string>>({});
  const [noteByBatch, setNoteByBatch] = useState<Record<string, string>>({});
  const [submittingId, setSubmittingId] = useState<string | null>(null);

  const loadBatches = async () => {
    try {
      setLoading(true);
      setError('');
      const res = await authFetch('/api/restaurant/batches');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Access denied.');
      setBatches(data.batches ?? []);
      setMessage(data.message ?? '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load kitchen batches.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user?.canAccessStaffPortals) {
      void loadBatches();
    }
  }, [user]);

  const respond = async (batchId: string, outcome: string) => {
    try {
      setSubmittingId(batchId);
      setError('');
      const res = await authFetch(`/api/restaurant/batches/${batchId}/respond`, {
        method: 'POST',
        body: JSON.stringify({
          outcome,
          estimatedCompletionTime: etaByBatch[batchId] ?? '',
          unavailableProductsNote: outcome === 'item_unavailable' ? noteByBatch[batchId] ?? '' : '',
          notes: noteByBatch[batchId] ?? '',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update batch.');
      await loadBatches();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setSubmittingId(null);
    }
  };

  if (!user) {
    return (
      <main className="max-w-xl mx-auto px-4 py-16 text-center">
        <div className="bg-white border border-[#E2E5E1] rounded-2xl p-8 space-y-4">
          <h1 className="text-2xl font-bold text-[#141715]">Kitchen Partner Portal</h1>
          <p className="text-sm text-[#4B544F]">
            Sign in with your assigned Google account to view your production batches, confirm readiness, or report unavailable dishes.
          </p>
          <button
            type="button"
            onClick={onSignIn}
            className="min-h-[44px] px-6 rounded-lg bg-[#0F4C3A] text-white text-sm font-semibold hover:bg-[#0A372A] cursor-pointer"
          >
            Sign In with Google
          </button>
        </div>
      </main>
    );
  }

  if (!user.canAccessStaffPortals) {
    return (
      <main className="max-w-xl mx-auto px-4 py-16 text-center">
        <div className="bg-white border border-[#FCA5A5] rounded-2xl p-8 space-y-3">
          <h1 className="text-xl font-bold text-[#141715]">Access Denied</h1>
          <p className="text-sm text-[#4B544F]">
            Only the owner account and authorized supervisors can access the Kitchen Portal.
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E2E5E1] pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#141715]">
            Kitchen Production Batches
          </h1>
          <p className="text-sm text-[#4B544F] mt-1">
            Scoped strictly to your assigned restaurant{user.primaryRole === 'super_admin' || user.primaryRole === 'supervisor' ? ' (operations preview shows all active batches)' : ''}.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadBatches()}
          className="min-h-[40px] px-4 rounded-lg border border-[#CFD5D0] bg-white text-xs font-medium hover:bg-[#F3F5F2] cursor-pointer"
        >
          Refresh Batches
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#B91C1C]">
          {error}
        </div>
      )}

      {message && (
        <div className="p-4 rounded-xl bg-white border border-[#E2E5E1] text-sm text-[#4B544F]">
          {message}
        </div>
      )}

      {loading ? (
        <div className="p-12 text-center text-sm text-[#6A736E]">Loading assigned production batches…</div>
      ) : batches.length === 0 ? (
        <div className="p-12 text-center bg-white border border-[#E2E5E1] rounded-2xl text-sm text-[#6A736E]">
          No production batches are currently assigned.
        </div>
      ) : (
        <div className="space-y-5">
          {batches.map((batch) => (
            <section key={batch.id} className="bg-white border border-[#E2E5E1] rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#ECEFEA] pb-4">
                <div>
                  <div className="flex items-center gap-2 text-xs text-[#6A736E]">
                    <span className="font-mono font-semibold text-[#141715]">{batch.batchCode}</span>
                    <span aria-hidden="true">·</span>
                    <span>{batch.restaurantName}</span>
                    <span aria-hidden="true">·</span>
                    <span>{batch.locationName}</span>
                  </div>
                  <h2 className="text-lg font-semibold text-[#141715] mt-1">
                    {batch.shiftLabel} · Prep by {batch.requiredPrepDeadline}
                  </h2>
                  <p className="text-xs text-[#4B544F] mt-0.5 font-mono tabular-nums">
                    {batch.totalOrders} orders · {batch.totalUnits} total units · {formatRwf(batch.totalAmountRwf)} · Capacity {batch.capacityUtilizationPct.toFixed(0)}%
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <RiskIndicator level={batch.riskLevel} />
                  <OrderStatusText status={batch.confirmationStatus} />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <h3 className="text-xs font-semibold text-[#4B544F] mb-2">Required Quantities</h3>
                  <ul className="divide-y divide-[#F0F2EF] text-sm">
                    {batch.items.map((item) => (
                      <li key={item.id} className="py-2 flex justify-between">
                        <span className="text-[#141715]">{item.productName}</span>
                        <span className="font-mono font-bold tabular-nums text-[#0F4C3A]">
                          × {item.totalQuantity}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      placeholder="Est. ready (e.g. 4:50 PM)"
                      value={etaByBatch[batch.id] ?? batch.estimatedReadyTime ?? ''}
                      onChange={(e) => setEtaByBatch((p) => ({ ...p, [batch.id]: e.target.value }))}
                      className="min-h-[40px] px-3 rounded-lg border border-[#CFD5D0] text-xs font-mono"
                    />
                    <input
                      type="text"
                      placeholder="Notes / unavailable items"
                      value={noteByBatch[batch.id] ?? ''}
                      onChange={(e) => setNoteByBatch((p) => ({ ...p, [batch.id]: e.target.value }))}
                      className="min-h-[40px] px-3 rounded-lg border border-[#CFD5D0] text-xs"
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={submittingId === batch.id}
                      onClick={() => void respond(batch.id, 'confirmed')}
                      className="min-h-[38px] px-3.5 rounded-lg bg-[#0F4C3A] text-white text-xs font-semibold hover:bg-[#0A372A] cursor-pointer"
                    >
                      Accept Batch
                    </button>
                    <button
                      type="button"
                      disabled={submittingId === batch.id}
                      onClick={() => void respond(batch.id, 'ready')}
                      className="min-h-[38px] px-3.5 rounded-lg bg-[#15803D] text-white text-xs font-semibold cursor-pointer"
                    >
                      Mark Ready
                    </button>
                    <button
                      type="button"
                      disabled={submittingId === batch.id}
                      onClick={() => void respond(batch.id, 'item_unavailable')}
                      className="min-h-[38px] px-3.5 rounded-lg border border-[#D97706] text-[#B45309] text-xs font-medium cursor-pointer"
                    >
                      Report Unavailable
                    </button>
                    <button
                      type="button"
                      disabled={submittingId === batch.id}
                      onClick={() => void respond(batch.id, 'rejected')}
                      className="min-h-[38px] px-3.5 rounded-lg border border-[#DC2626] text-[#B91C1C] text-xs font-medium cursor-pointer"
                    >
                      Reject Batch
                    </button>
                  </div>
                </div>
              </div>
            </section>
          ))}
        </div>
      )}
    </main>
  );
}
