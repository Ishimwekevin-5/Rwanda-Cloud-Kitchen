import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Pencil, ShieldAlert } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import type { AppUser } from '../../types.ts';
import { formatRwf, formatShortDate } from '../../types.ts';
import { ConfirmDeleteButton } from '../ConfirmDeleteButton.tsx';

interface EmergencyAlert {
  id: string;
  alertCode: string;
  severity: 'amber' | 'red';
  category: string;
  title: string;
  description: string;
  restaurantName: string;
  restaurantPhone: string;
  batchCode: string;
  status: string;
  assignedSupervisorEmail: string;
  acknowledgedAt: string | null;
  acknowledgedByEmail: string;
  resolutionCommitment: string;
  resolutionDeadline: string;
  escalationTime: string | null;
  resolutionDetails: string;
  closedAt: string | null;
  isDemo: boolean;
  createdAt: string;
  affectedOrders: {
    id: string;
    orderNumber: string;
    employeeName: string;
    orderStatus: string;
    totalAmountRwf: number;
  }[];
  reviews: {
    id: string;
    reviewerEmail: string;
    actionType: string;
    commitmentNote: string;
    newEta: string;
    createdAt: string;
  }[];
  backupOptions: { id: string; name: string; phone: string; zone: string; maxBatchCapacity: number }[];
}

export function EmergenciesTab({ user }: { user: AppUser }) {
  const [alerts, setAlerts] = useState<EmergencyAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [noteById, setNoteById] = useState<Record<string, string>>({});
  const [etaById, setEtaById] = useState<Record<string, string>>({});
  const [backupById, setBackupById] = useState<Record<string, string>>({});
  const [actingId, setActingId] = useState<string | null>(null);

  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newSeverity, setNewSeverity] = useState<'amber' | 'red'>('red');
  const [newCategory, setNewCategory] = useState('food_safety');
  const [newDeadline, setNewDeadline] = useState('Immediate');
  const [editingAlertId, setEditingAlertId] = useState<string | null>(null);
  const [alertDraft, setAlertDraft] = useState({
    severity: 'amber' as 'amber' | 'red',
    category: 'food_safety',
    title: '',
    description: '',
    resolutionDeadline: '',
  });

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const res = await authFetch('/api/ops/emergencies');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to load emergencies.');
      setAlerts(data.alerts ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Load failed.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const performAction = async (
    alertId: string,
    actionType: 'acknowledge' | 'commit' | 'escalate' | 'reassign_approve' | 'resolve',
  ) => {
    try {
      setActingId(alertId);
      setError('');
      const res = await authFetch(`/api/ops/emergencies/${alertId}/action`, {
        method: 'POST',
        body: JSON.stringify({
          actionType,
          commitmentNote: noteById[alertId] ?? '',
          newEta: etaById[alertId] ?? '',
          backupRestaurantId: actionType === 'reassign_approve' ? backupById[alertId] || undefined : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Action failed.');
      setNoteById((p) => ({ ...p, [alertId]: '' }));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setActingId(null);
    }
  };

  const handleRaiseManual = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setError('');
      const res = await authFetch('/api/ops/emergencies', {
        method: 'POST',
        body: JSON.stringify({
          severity: newSeverity,
          category: newCategory,
          title: newTitle,
          description: newDesc,
          resolutionDeadline: newDeadline,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not raise alert.');
      setNewTitle('');
      setNewDesc('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not raise alert.');
    }
  };

  const handleDeleteAlert = async (alertId: string) => {
    try {
      setActingId(alertId);
      setError('');
      const res = await authFetch(`/api/ops/emergencies/${alertId}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not delete alert.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setActingId(null);
    }
  };

  const handleSaveAlert = async (alertId: string) => {
    try {
      setActingId(alertId);
      setError('');
      const res = await authFetch(`/api/ops/emergencies/${alertId}`, {
        method: 'PATCH',
        body: JSON.stringify(alertDraft),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update alert.');
      setEditingAlertId(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setActingId(null);
    }
  };

  const openAlerts = alerts.filter((a) => a.status !== 'resolved');
  const resolvedAlerts = alerts.filter((a) => a.status === 'resolved');

  return (
    <div className="space-y-6">
      <div className="border-b border-[#E2E5E1] pb-4">
        <h1 className="text-2xl font-bold tracking-tight text-[#141715]">
          Triage & Emergency Reviews
        </h1>
        <p className="text-sm text-[#4B544F] mt-0.5">
          Amber and Red alerts stay active until acknowledged, committed to a resolution deadline, and formally closed.
        </p>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#B91C1C]">
          {error}
        </div>
      )}

      {/* Raise Manual Emergency */}
      <form onSubmit={handleRaiseManual} className="bg-white border border-[#E2E5E1] rounded-2xl p-5 space-y-3">
        <h2 className="text-sm font-semibold text-[#141715]">Log Operational or Food-Safety Alert</h2>
        <div className="grid sm:grid-cols-4 gap-3">
          <select
            value={newSeverity}
            onChange={(e) => setNewSeverity(e.target.value as 'amber' | 'red')}
            className="min-h-[40px] px-3 rounded-lg border border-[#CFD5D0] text-xs"
          >
            <option value="red">Red — Emergency</option>
            <option value="amber">Amber — Attention Required</option>
          </select>
          <select
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value)}
            className="min-h-[40px] px-3 rounded-lg border border-[#CFD5D0] text-xs"
          >
            <option value="food_safety">Food safety concern</option>
            <option value="delivery_failure">Delivery failure</option>
            <option value="payment_discrepancy">Payment discrepancy</option>
            <option value="restaurant_rejection">Restaurant rejection</option>
            <option value="deadline_missed">Prep deadline missed</option>
          </select>
          <input
            type="text"
            value={newDeadline}
            onChange={(e) => setNewDeadline(e.target.value)}
            placeholder="Deadline (e.g. 5:00 PM)"
            className="min-h-[40px] px-3 rounded-lg border border-[#CFD5D0] text-xs font-mono"
          />
          <input
            type="text"
            required
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Short issue headline"
            className="min-h-[40px] px-3 rounded-lg border border-[#CFD5D0] text-xs"
          />
        </div>
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            required
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            placeholder="Describe affected orders, issue, and immediate operational risk…"
            className="flex-1 min-h-[40px] px-3 rounded-lg border border-[#CFD5D0] text-xs"
          />
          <button
            type="submit"
            className="min-h-[40px] px-4 rounded-lg bg-[#B91C1C] text-white text-xs font-semibold hover:bg-[#991B1B] whitespace-nowrap cursor-pointer"
          >
            Raise Alert
          </button>
        </div>
      </form>

      {loading ? (
        <div className="py-12 text-center text-sm text-[#6A736E]">Loading emergency alerts…</div>
      ) : (
        <div className="space-y-5">
          {openAlerts.length === 0 ? (
            <div className="p-8 text-center bg-white border border-[#E2E5E1] rounded-2xl text-sm text-[#15803D]">
              All emergency alerts are currently resolved.
            </div>
          ) : (
            openAlerts.map((alert) => {
              const isRed = alert.severity === 'red';
              return (
                <section
                  key={alert.id}
                  className={`rounded-2xl border p-5 space-y-4 ${
                    isRed
                      ? 'bg-[#FEF2F2]/60 border-[#FCA5A5]'
                      : 'bg-[#FFFBEB]/70 border-[#FCD34D]'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-black/10 pb-3">
                    <div>
                      <div className={`inline-flex items-center gap-1.5 text-xs font-bold ${isRed ? 'text-[#B91C1C]' : 'text-[#B45309]'}`}>
                        {isRed ? <ShieldAlert className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
                        {isRed ? 'RED EMERGENCY' : 'AMBER ATTENTION'} · <span className="font-mono">{alert.alertCode}</span>
                        {alert.isDemo && <span className="font-normal">· Demo</span>}
                      </div>
                      <h2 className="text-lg font-bold text-[#141715] mt-1">{alert.title}</h2>
                      <p className="text-sm text-[#37413B] mt-0.5">{alert.description}</p>
                    </div>
                    <div className="text-right text-xs font-mono space-y-0.5 flex flex-col items-end">
                      <div className="font-semibold text-[#141715]">Status: {alert.status.replace(/_/g, ' ')}</div>
                      <div className="text-[#4B544F]">Deadline: {alert.resolutionDeadline || 'Immediate'}</div>
                      <div className="text-[#6A736E]">Opened {formatShortDate(alert.createdAt)}</div>
                      <div className="pt-1 font-sans flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingAlertId(alert.id);
                            setAlertDraft({
                              severity: alert.severity,
                              category: alert.category,
                              title: alert.title,
                              description: alert.description,
                              resolutionDeadline: alert.resolutionDeadline || '',
                            });
                          }}
                          className="min-h-[30px] px-2.5 rounded-md text-[#0F4C3A] hover:bg-white/70 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" /> Edit
                        </button>
                        {user.isOwner && (
                          <ConfirmDeleteButton
                            label="Delete Alert"
                            disabled={actingId === alert.id}
                            onConfirm={() => handleDeleteAlert(alert.id)}
                          />
                        )}
                      </div>
                    </div>
                  </div>

                  {editingAlertId === alert.id && (
                    <div className="bg-white border border-[#E2E5E1] rounded-xl p-3 space-y-2 text-xs">
                      <div className="grid sm:grid-cols-3 gap-2">
                        <select
                          value={alertDraft.severity}
                          onChange={(e) => setAlertDraft((d) => ({ ...d, severity: e.target.value as 'amber' | 'red' }))}
                          className="min-h-[34px] px-2 rounded-lg border border-[#CFD5D0]"
                        >
                          <option value="red">Red — Emergency</option>
                          <option value="amber">Amber — Attention Required</option>
                        </select>
                        <input
                          type="text"
                          value={alertDraft.resolutionDeadline}
                          onChange={(e) => setAlertDraft((d) => ({ ...d, resolutionDeadline: e.target.value }))}
                          placeholder="Deadline"
                          className="min-h-[34px] px-2.5 rounded-lg border border-[#CFD5D0] font-mono"
                        />
                        <input
                          type="text"
                          value={alertDraft.title}
                          onChange={(e) => setAlertDraft((d) => ({ ...d, title: e.target.value }))}
                          placeholder="Alert title"
                          className="min-h-[34px] px-2.5 rounded-lg border border-[#CFD5D0]"
                        />
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <input
                          type="text"
                          value={alertDraft.description}
                          onChange={(e) => setAlertDraft((d) => ({ ...d, description: e.target.value }))}
                          placeholder="Alert description"
                          className="flex-1 min-h-[34px] px-2.5 rounded-lg border border-[#CFD5D0]"
                        />
                        <button
                          type="button"
                          disabled={actingId === alert.id}
                          onClick={() => void handleSaveAlert(alert.id)}
                          className="min-h-[34px] px-3 rounded-lg bg-[#0F4C3A] text-white font-semibold cursor-pointer"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingAlertId(null)}
                          className="min-h-[34px] px-3 rounded-lg border border-[#CFD5D0] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="grid sm:grid-cols-3 gap-4 text-xs">
                    <div>
                      <span className="text-[#6A736E]">Restaurant / Batch</span>
                      <div className="font-semibold text-[#141715] mt-0.5">
                        {alert.restaurantName || 'General'} {alert.batchCode ? `(${alert.batchCode})` : ''}
                      </div>
                    </div>
                    <div>
                      <span className="text-[#6A736E]">Responsible Supervisor</span>
                      <div className="font-semibold text-[#141715] mt-0.5">
                        {alert.assignedSupervisorEmail || 'Unassigned — acknowledgment required'}
                      </div>
                    </div>
                    <div>
                      <span className="text-[#6A736E]">Current Commitment</span>
                      <div className="font-medium text-[#141715] mt-0.5">
                        {alert.resolutionCommitment || 'Pending commitment statement'}
                      </div>
                    </div>
                  </div>

                  {alert.affectedOrders.length > 0 && (
                    <div className="text-xs bg-white/80 rounded-xl border border-black/5 p-3">
                      <div className="font-semibold text-[#141715] mb-1.5">
                        Affected Orders ({alert.affectedOrders.length})
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono">
                        {alert.affectedOrders.map((o) => (
                          <span key={o.id}>
                            {o.orderNumber} · {o.employeeName} ({formatRwf(o.totalAmountRwf)})
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Action Controls */}
                  <div className="space-y-3 pt-2 border-t border-black/10">
                    <div className="grid sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        placeholder="Commitment / resolution details…"
                        value={noteById[alert.id] ?? ''}
                        onChange={(e) => setNoteById((p) => ({ ...p, [alert.id]: e.target.value }))}
                        className="sm:col-span-2 min-h-[40px] px-3 rounded-lg border border-[#CFD5D0] bg-white text-xs"
                      />
                      <input
                        type="text"
                        placeholder="New ETA (e.g. 5:15 PM)"
                        value={etaById[alert.id] ?? ''}
                        onChange={(e) => setEtaById((p) => ({ ...p, [alert.id]: e.target.value }))}
                        className="min-h-[40px] px-3 rounded-lg border border-[#CFD5D0] bg-white text-xs font-mono"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={actingId === alert.id}
                        onClick={() => void performAction(alert.id, 'acknowledge')}
                        className="min-h-[38px] px-3.5 rounded-lg bg-[#141715] text-white text-xs font-semibold cursor-pointer"
                      >
                        Acknowledge & Claim
                      </button>
                      <button
                        type="button"
                        disabled={actingId === alert.id}
                        onClick={() => void performAction(alert.id, 'commit')}
                        className="min-h-[38px] px-3.5 rounded-lg bg-[#0F4C3A] text-white text-xs font-semibold cursor-pointer"
                      >
                        Save Commitment & ETA
                      </button>
                      <button
                        type="button"
                        disabled={actingId === alert.id}
                        onClick={() => void performAction(alert.id, 'escalate')}
                        className="min-h-[38px] px-3.5 rounded-lg border border-[#B91C1C] bg-white text-[#B91C1C] text-xs font-semibold cursor-pointer"
                      >
                        Escalate
                      </button>
                      <button
                        type="button"
                        disabled={actingId === alert.id}
                        onClick={() => void performAction(alert.id, 'resolve')}
                        className="min-h-[38px] px-3.5 rounded-lg bg-[#15803D] text-white text-xs font-semibold cursor-pointer"
                      >
                        Resolve & Close
                      </button>
                    </div>

                    {alert.backupOptions.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 pt-2">
                        <select
                          aria-label="Backup restaurant"
                          value={backupById[alert.id] ?? ''}
                          onChange={(e) => setBackupById((p) => ({ ...p, [alert.id]: e.target.value }))}
                          className="min-h-[38px] px-3 rounded-lg border border-[#CFD5D0] bg-white text-xs"
                        >
                          <option value="">Select backup restaurant…</option>
                          {alert.backupOptions.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name} ({b.zone} · cap {b.maxBatchCapacity})
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={actingId === alert.id || !backupById[alert.id]}
                          onClick={() => void performAction(alert.id, 'reassign_approve')}
                          className="min-h-[38px] px-3.5 rounded-lg border border-[#0F4C3A] bg-white text-[#0F4C3A] text-xs font-semibold disabled:opacity-50 cursor-pointer"
                        >
                          Approve Reassignment
                        </button>
                      </div>
                    )}
                  </div>
                </section>
              );
            })
          )}

          {resolvedAlerts.length > 0 && (
            <section className="bg-white border border-[#E2E5E1] rounded-2xl p-5">
              <h2 className="text-sm font-semibold text-[#141715] mb-3">Resolved History ({resolvedAlerts.length})</h2>
              <div className="divide-y divide-[#F0F2EF] text-xs">
                {resolvedAlerts.map((a) => (
                  <div key={a.id} className="py-2.5 flex flex-wrap justify-between gap-2">
                    <div>
                      <span className="font-mono font-semibold">{a.alertCode}</span> · {a.title}
                      <div className="text-[#4B544F] mt-0.5">{a.resolutionDetails}</div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-[#6A736E] font-mono">{formatShortDate(a.closedAt)}</span>
                      {user.isOwner && (
                        <ConfirmDeleteButton
                          label="Delete"
                          disabled={actingId === a.id}
                          onConfirm={() => handleDeleteAlert(a.id)}
                        />
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
