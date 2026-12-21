import { useCallback, useEffect, useState } from 'react';
import { Pencil, Camera } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { formatShortDate } from '../../types.ts';
import { OrderStatusText } from '../StatusText.tsx';
import { ConfirmDeleteButton } from '../ConfirmDeleteButton.tsx';

function compressImageToDataUrl(file: File, maxDim = 800, quality = 0.72): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Canvas unavailable.'));
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

interface DeliveryAssignment {
  id: string;
  orderId: string;
  orderNumber: string;
  employeeName: string;
  employeePhone: string;
  fulfillmentMethod: string;
  collectionStatus: string;
  collectedAt: string | null;
}

interface DeliveryBatch {
  id: string;
  deliveryCode: string;
  locationName: string;
  approvedStorageNotes: string;
  shiftLabel: string;
  targetArrivalTime: string;
  status: string;
  assignedDriverName: string;
  assignedDriverPhone: string;
  dispatchedAt: string | null;
  arrivedAt: string | null;
  receivedByName: string;
  storageLocation: string;
  safetyNotes: string;
  isDemo: boolean;
  assignments: DeliveryAssignment[];
}

interface StorageRecord {
  id: string;
  orderNumber: string;
  employeeName: string;
  locationName: string;
  storageAreaName: string;
  cabinetPosition?: string;
  cabinetImageDataUrl?: string;
  acceptedByPerson: string;
  isRefrigerated: boolean;
  temperatureCheckNote: string;
  depositedAt: string;
  collectedAt: string | null;
}

interface EligibleOrder {
  id: string;
  orderNumber: string;
  employeeName: string;
  locationId: string;
  locationName: string;
  shiftId: string;
  shiftLabel: string;
  orderStatus: string;
}

export function DeliveriesTab() {
  const [batches, setBatches] = useState<DeliveryBatch[]>([]);
  const [storageRecords, setStorageRecords] = useState<StorageRecord[]>([]);
  const [eligibleOrders, setEligibleOrders] = useState<EligibleOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [driverName, setDriverName] = useState('');
  const [driverPhone, setDriverPhone] = useState('');
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [receivedByMap, setReceivedByMap] = useState<Record<string, string>>({});
  const [storageAreaMap, setStorageAreaMap] = useState<Record<string, string>>({});
  const [cabinetPosMap, setCabinetPosMap] = useState<Record<string, string>>({});
  const [cabinetImgMap, setCabinetImgMap] = useState<Record<string, string>>({});
  const [safetyCheckMap, setSafetyCheckMap] = useState<Record<string, boolean>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editingBatchId, setEditingBatchId] = useState<string | null>(null);
  const [batchDraft, setBatchDraft] = useState({
    assignedDriverName: '',
    assignedDriverPhone: '',
    receivedByName: '',
    storageLocation: '',
    safetyNotes: '',
  });
  const [editingStorageId, setEditingStorageId] = useState<string | null>(null);
  const [storageDraft, setStorageDraft] = useState({
    storageAreaName: '',
    cabinetPosition: '',
    acceptedByPerson: '',
    temperatureCheckNote: '',
    isRefrigerated: false,
  });

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const res = await authFetch('/api/ops/deliveries');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to load deliveries.');
      setBatches(data.deliveryBatches ?? []);
      setStorageRecords(data.storageRecords ?? []);
      setEligibleOrders(data.eligibleOrders ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load deliveries.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreateDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedOrderIds.length === 0) {
      setError('Select at least one eligible order to create a dispatch batch.');
      return;
    }
    const first = eligibleOrders.find((o) => o.id === selectedOrderIds[0]);
    if (!first) return;
    try {
      setError('');
      const res = await authFetch('/api/ops/deliveries', {
        method: 'POST',
        body: JSON.stringify({
          locationId: first.locationId,
          shiftId: first.shiftId,
          assignedDriverName: driverName,
          assignedDriverPhone: driverPhone,
          orderIds: selectedOrderIds,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create dispatch batch.');
      setDriverName('');
      setDriverPhone('');
      setSelectedOrderIds([]);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Create failed.');
    }
  };

  const updateBatchStatus = async (batchId: string, status: string) => {
    try {
      setBusyId(batchId);
      setError('');
      const res = await authFetch(`/api/ops/deliveries/${batchId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status,
          receivedByName: receivedByMap[batchId] ?? undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Update failed.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setBusyId(null);
    }
  };

  const logStorage = async (batchId: string, orderId: string) => {
    const pos = (cabinetPosMap[orderId] ?? '').trim();
    const img = (cabinetImgMap[orderId] ?? '').trim();
    if (!pos && !img) {
      setError(
        'Enter the cabinet position OR capture/upload a photo of where the order was placed in the Main Floor Cafeteria Cabinets.',
      );
      return;
    }
    try {
      setBusyId(orderId);
      setError('');
      const res = await authFetch(`/api/ops/deliveries/${batchId}/store-order`, {
        method: 'POST',
        body: JSON.stringify({
          orderId,
          storageAreaName: storageAreaMap[batchId] || 'Main Floor Cafeteria Cabinets',
          cabinetPosition: pos,
          cabinetImageDataUrl: img,
          acceptedByPerson: receivedByMap[batchId] || 'Site Coordinator',
          safetyConfirmed: Boolean(safetyCheckMap[orderId]),
          isRefrigerated: false,
          notes: 'Deposited in Main Floor Cafeteria Cabinets.',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Storage log failed.');
      setCabinetPosMap((p) => {
        const copy = { ...p };
        delete copy[orderId];
        return copy;
      });
      setCabinetImgMap((p) => {
        const copy = { ...p };
        delete copy[orderId];
        return copy;
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Storage log failed.');
    } finally {
      setBusyId(null);
    }
  };

  const markCollected = async (assignmentId: string, employeeName: string) => {
    try {
      setBusyId(assignmentId);
      const res = await authFetch(`/api/ops/delivery-assignments/${assignmentId}/collect`, {
        method: 'PATCH',
        body: JSON.stringify({ collectionStatus: 'collected', collectedBy: employeeName }),
      });
      if (!res.ok) throw new Error('Could not mark collected.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Collection error.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteBatch = async (batchId: string) => {
    try {
      setBusyId(batchId);
      setError('');
      const res = await authFetch(`/api/ops/deliveries/${batchId}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not delete dispatch batch.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteStorage = async (recordId: string) => {
    try {
      setBusyId(recordId);
      setError('');
      const res = await authFetch(`/api/ops/storage-records/${recordId}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not delete storage record.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveBatch = async (batchId: string) => {
    try {
      setBusyId(batchId);
      setError('');
      const res = await authFetch(`/api/ops/deliveries/${batchId}`, {
        method: 'PATCH',
        body: JSON.stringify(batchDraft),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update dispatch batch.');
      setEditingBatchId(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveStorage = async (recordId: string) => {
    try {
      setBusyId(recordId);
      setError('');
      const res = await authFetch(`/api/ops/storage-records/${recordId}`, {
        method: 'PATCH',
        body: JSON.stringify(storageDraft),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update storage record.');
      setEditingStorageId(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-[#E2E5E1] pb-4">
        <h1 className="text-2xl font-bold tracking-tight text-[#141715]">
          Dispatch, Delivery & Approved Storage
        </h1>
        <p className="text-sm text-[#4B544F] mt-0.5">
          Group pre-shift deliveries by CCI site, record arrival handovers, and track cafeteria storage safety compliance.
        </p>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#B91C1C]">
          {error}
        </div>
      )}

      {/* Create Dispatch Batch */}
      <form onSubmit={handleCreateDispatch} className="bg-white border border-[#E2E5E1] rounded-2xl p-5 space-y-4">
        <h2 className="text-base font-semibold text-[#141715]">Create Dispatch Batch</h2>
        <div className="grid sm:grid-cols-2 gap-3">
          <input
            type="text"
            required
            placeholder="Driver / Rider Name"
            value={driverName}
            onChange={(e) => setDriverName(e.target.value)}
            className="min-h-[40px] px-3 rounded-lg border border-[#CFD5D0] text-xs"
          />
          <input
            type="tel"
            required
            placeholder="Driver Phone (+250…)"
            value={driverPhone}
            onChange={(e) => setDriverPhone(e.target.value)}
            className="min-h-[40px] px-3 rounded-lg border border-[#CFD5D0] text-xs font-mono"
          />
        </div>
        {eligibleOrders.length === 0 ? (
          <p className="text-xs text-[#6A736E]">No paid/ready orders available for a new dispatch batch.</p>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {eligibleOrders.map((o) => {
              const checked = selectedOrderIds.includes(o.id);
              return (
                <label
                  key={o.id}
                  className={`flex items-start gap-2 p-2.5 rounded-lg border text-xs cursor-pointer ${
                    checked ? 'border-[#0F4C3A] bg-[#EFF5F2]' : 'border-[#E2E5E1]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setSelectedOrderIds((prev) =>
                        prev.includes(o.id) ? prev.filter((x) => x !== o.id) : [...prev, o.id],
                      )
                    }
                    className="mt-0.5 accent-[#0F4C3A]"
                  />
                  <div>
                    <div className="font-mono font-semibold text-[#141715]">{o.orderNumber}</div>
                    <div className="text-[#4B544F]">{o.employeeName} · {o.locationName}</div>
                  </div>
                </label>
              );
            })}
          </div>
        )}
        <button
          type="submit"
          disabled={selectedOrderIds.length === 0}
          className="min-h-[40px] px-5 rounded-lg bg-[#0F4C3A] text-white text-xs font-semibold hover:bg-[#0A372A] disabled:opacity-50 cursor-pointer"
        >
          Create Dispatch Batch ({selectedOrderIds.length})
        </button>
      </form>

      {loading ? (
        <div className="py-10 text-center text-sm text-[#6A736E]">Loading deliveries…</div>
      ) : (
        <div className="space-y-5">
          {batches.map((b) => (
            <section key={b.id} className="bg-white border border-[#E2E5E1] rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#ECEFEA] pb-3">
                <div>
                  <div className="font-mono text-xs text-[#6A736E]">
                    <span className="font-bold text-[#141715]">{b.deliveryCode}</span> · {b.locationName} · Target {b.targetArrivalTime}
                    {b.isDemo && ' · Demo'}
                  </div>
                  <div className="text-sm font-semibold text-[#141715] mt-1">
                    Rider: {b.assignedDriverName} ({b.assignedDriverPhone})
                  </div>
                  {b.approvedStorageNotes && (
                    <p className="text-xs text-[#6A736E] mt-1 max-w-2xl">{b.approvedStorageNotes}</p>
                  )}
                </div>
                <div className="flex flex-col items-end gap-1.5">
                  <OrderStatusText status={b.status} />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingBatchId(b.id);
                        setBatchDraft({
                          assignedDriverName: b.assignedDriverName,
                          assignedDriverPhone: b.assignedDriverPhone,
                          receivedByName: b.receivedByName || '',
                          storageLocation: b.storageLocation || '',
                          safetyNotes: b.safetyNotes || '',
                        });
                      }}
                      className="min-h-[30px] px-2.5 rounded-md text-[#0F4C3A] hover:bg-[#EFF5F2] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" /> Edit
                    </button>
                    <ConfirmDeleteButton
                      label="Delete Batch"
                      disabled={busyId === b.id}
                      onConfirm={() => handleDeleteBatch(b.id)}
                    />
                  </div>
                </div>
              </div>

              {editingBatchId === b.id && (
                <div className="grid sm:grid-cols-3 gap-2.5 bg-[#F6F7F5] border border-[#E2E5E1] rounded-xl p-3 text-xs">
                  <input
                    type="text"
                    value={batchDraft.assignedDriverName}
                    onChange={(e) => setBatchDraft((d) => ({ ...d, assignedDriverName: e.target.value }))}
                    placeholder="Driver name"
                    className="min-h-[34px] px-2.5 rounded-lg border border-[#CFD5D0] bg-white"
                  />
                  <input
                    type="tel"
                    value={batchDraft.assignedDriverPhone}
                    onChange={(e) => setBatchDraft((d) => ({ ...d, assignedDriverPhone: e.target.value }))}
                    placeholder="Driver phone"
                    className="min-h-[34px] px-2.5 rounded-lg border border-[#CFD5D0] bg-white font-mono"
                  />
                  <input
                    type="text"
                    value={batchDraft.receivedByName}
                    onChange={(e) => setBatchDraft((d) => ({ ...d, receivedByName: e.target.value }))}
                    placeholder="Received by"
                    className="min-h-[34px] px-2.5 rounded-lg border border-[#CFD5D0] bg-white"
                  />
                  <input
                    type="text"
                    value={batchDraft.storageLocation}
                    onChange={(e) => setBatchDraft((d) => ({ ...d, storageLocation: e.target.value }))}
                    placeholder="Storage location"
                    className="min-h-[34px] px-2.5 rounded-lg border border-[#CFD5D0] bg-white"
                  />
                  <input
                    type="text"
                    value={batchDraft.safetyNotes}
                    onChange={(e) => setBatchDraft((d) => ({ ...d, safetyNotes: e.target.value }))}
                    placeholder="Safety notes"
                    className="min-h-[34px] px-2.5 rounded-lg border border-[#CFD5D0] bg-white"
                  />
                  <div className="flex gap-2 justify-end">
                    <button
                      type="button"
                      disabled={busyId === b.id}
                      onClick={() => void handleSaveBatch(b.id)}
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

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  placeholder="Received by (name & role)"
                  value={receivedByMap[b.id] ?? b.receivedByName ?? ''}
                  onChange={(e) => setReceivedByMap((p) => ({ ...p, [b.id]: e.target.value }))}
                  className="min-h-[38px] px-3 rounded-lg border border-[#CFD5D0] text-xs w-52"
                />
                <input
                  type="text"
                  placeholder="Approved storage shelf"
                  value={storageAreaMap[b.id] ?? b.storageLocation ?? ''}
                  onChange={(e) => setStorageAreaMap((p) => ({ ...p, [b.id]: e.target.value }))}
                  className="min-h-[38px] px-3 rounded-lg border border-[#CFD5D0] text-xs w-56"
                />
                <button
                  type="button"
                  disabled={busyId === b.id}
                  onClick={() => void updateBatchStatus(b.id, 'dispatched')}
                  className="min-h-[38px] px-3 rounded-lg bg-[#141715] text-white text-xs font-semibold cursor-pointer"
                >
                  Mark Dispatched
                </button>
                <button
                  type="button"
                  disabled={busyId === b.id}
                  onClick={() => void updateBatchStatus(b.id, 'arrived')}
                  className="min-h-[38px] px-3 rounded-lg bg-[#0F4C3A] text-white text-xs font-semibold cursor-pointer"
                >
                  Mark Arrived at CCI
                </button>
                <button
                  type="button"
                  disabled={busyId === b.id}
                  onClick={() => void updateBatchStatus(b.id, 'failed')}
                  className="min-h-[38px] px-3 rounded-lg border border-[#DC2626] text-[#B91C1C] text-xs font-medium cursor-pointer"
                >
                  Mark Failed
                </button>
              </div>

              <div className="divide-y divide-[#F0F2EF] border-t border-[#F0F2EF] text-xs">
                {b.assignments.map((a) => (
                  <div key={a.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <span className="font-mono font-semibold text-[#141715]">{a.orderNumber}</span> · {a.employeeName} ({a.employeePhone})
                      <div className="text-[#6A736E] mt-0.5 capitalize">
                        Method: {a.fulfillmentMethod.replace(/_/g, ' ')} · Status: {a.collectionStatus}
                        {a.collectedAt && ` · Collected ${formatShortDate(a.collectedAt)}`}
                      </div>
                    </div>
                    {a.collectionStatus !== 'collected' && (
                      <div className="flex flex-col sm:items-end gap-2 w-full sm:w-auto">
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            placeholder="Cabinet position (e.g. Cabinet B2)"
                            value={cabinetPosMap[a.orderId] ?? ''}
                            onChange={(e) => setCabinetPosMap((p) => ({ ...p, [a.orderId]: e.target.value }))}
                            className="min-h-[34px] px-2.5 rounded-lg border border-[#CFD5D0] text-xs w-52 bg-white"
                          />
                          <label className="min-h-[34px] px-2.5 rounded-lg border border-[#CFD5D0] bg-white text-[11px] font-medium text-[#141715] inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#F5F7F5]">
                            <Camera className="w-3.5 h-3.5 text-[#0F4C3A]" />
                            {cabinetImgMap[a.orderId] ? 'Photo Attached' : 'Take/Upload Photo'}
                            <input
                              type="file"
                              accept="image/*"
                              capture="environment"
                              className="hidden"
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                try {
                                  const dataUrl = await compressImageToDataUrl(file);
                                  setCabinetImgMap((p) => ({ ...p, [a.orderId]: dataUrl }));
                                } catch (err) {
                                  setError(err instanceof Error ? err.message : 'Image upload failed.');
                                }
                              }}
                            />
                          </label>
                          {cabinetImgMap[a.orderId] && (
                            <img
                              src={cabinetImgMap[a.orderId]}
                              alt="Cabinet preview"
                              className="h-9 w-9 rounded-md object-cover border border-[#CFD5D0]"
                            />
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="inline-flex items-center gap-1.5 text-[11px] text-[#4B544F] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(safetyCheckMap[a.orderId])}
                              onChange={(e) => setSafetyCheckMap((p) => ({ ...p, [a.orderId]: e.target.checked }))}
                            />
                            Safe cafeteria cabinet (position or photo added)
                          </label>
                          <button
                            type="button"
                            disabled={busyId === a.orderId}
                            onClick={() => void logStorage(b.id, a.orderId)}
                            className="min-h-[34px] px-3 rounded-lg border border-[#0F4C3A] text-[#0F4C3A] text-xs font-semibold cursor-pointer"
                          >
                            Deposit in Cabinet
                          </button>
                          <button
                            type="button"
                            disabled={busyId === a.id}
                            onClick={() => void markCollected(a.id, a.employeeName)}
                            className="min-h-[34px] px-3 rounded-lg bg-[#15803D] text-white text-xs font-semibold cursor-pointer"
                          >
                            Mark Collected
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          ))}

          {/* Storage Audit Log */}
          <section className="bg-white border border-[#E2E5E1] rounded-2xl p-5">
            <h2 className="text-base font-semibold text-[#141715] mb-3">Approved Cafeteria Storage Records</h2>
            {storageRecords.length === 0 ? (
              <p className="text-xs text-[#6A736E]">No storage deposits logged.</p>
            ) : (
              <div className="divide-y divide-[#F0F2EF] text-xs">
                {storageRecords.map((sr) => (
                  <div key={sr.id} className="py-2.5">
                    {editingStorageId === sr.id ? (
                      <div className="grid sm:grid-cols-5 gap-2 items-center bg-[#F6F7F5] border border-[#E2E5E1] rounded-xl p-3">
                        <input
                          type="text"
                          value={storageDraft.storageAreaName}
                          onChange={(e) => setStorageDraft((d) => ({ ...d, storageAreaName: e.target.value }))}
                          placeholder="Storage area"
                          className="min-h-[34px] px-2.5 rounded-lg border border-[#CFD5D0] bg-white text-xs"
                        />
                        <input
                          type="text"
                          value={storageDraft.cabinetPosition}
                          onChange={(e) => setStorageDraft((d) => ({ ...d, cabinetPosition: e.target.value }))}
                          placeholder="Cabinet position"
                          className="min-h-[34px] px-2.5 rounded-lg border border-[#CFD5D0] bg-white text-xs"
                        />
                        <input
                          type="text"
                          value={storageDraft.acceptedByPerson}
                          onChange={(e) => setStorageDraft((d) => ({ ...d, acceptedByPerson: e.target.value }))}
                          placeholder="Accepted by"
                          className="min-h-[34px] px-2.5 rounded-lg border border-[#CFD5D0] bg-white text-xs"
                        />
                        <input
                          type="text"
                          value={storageDraft.temperatureCheckNote}
                          onChange={(e) => setStorageDraft((d) => ({ ...d, temperatureCheckNote: e.target.value }))}
                          placeholder="Temp note"
                          className="min-h-[34px] px-2.5 rounded-lg border border-[#CFD5D0] bg-white text-xs"
                        />
                        <div className="flex gap-2 justify-end">
                          <button
                            type="button"
                            disabled={busyId === sr.id}
                            onClick={() => void handleSaveStorage(sr.id)}
                            className="min-h-[34px] px-3 rounded-lg bg-[#0F4C3A] text-white text-xs font-semibold cursor-pointer"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingStorageId(null)}
                            className="min-h-[34px] px-3 rounded-lg border border-[#CFD5D0] bg-white text-xs cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap justify-between items-center gap-3">
                        <div className="flex items-start gap-3">
                          {sr.cabinetImageDataUrl && (
                            <img
                              src={sr.cabinetImageDataUrl}
                              alt={`Cabinet placement for ${sr.orderNumber}`}
                              className="w-14 h-14 rounded-lg object-cover border border-[#CFD5D0] shrink-0"
                            />
                          )}
                          <div>
                            <span className="font-mono font-semibold">{sr.orderNumber}</span> · {sr.employeeName} · {sr.storageAreaName} ({sr.locationName})
                            {sr.cabinetPosition && (
                              <span className="ml-1.5 font-semibold text-[#0F4C3A]">
                                · Position: {sr.cabinetPosition}
                              </span>
                            )}
                            <div className="text-[#6A736E] mt-0.5">
                              Accepted by {sr.acceptedByPerson} {sr.isRefrigerated ? '· Refrigerated' : ''} {sr.temperatureCheckNote ? `· ${sr.temperatureCheckNote}` : ''}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <div className="font-mono text-[#6A736E]">
                            {sr.collectedAt ? `Collected ${formatShortDate(sr.collectedAt)}` : `Stored ${formatShortDate(sr.depositedAt)}`}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingStorageId(sr.id);
                              setStorageDraft({
                                storageAreaName: sr.storageAreaName,
                                cabinetPosition: sr.cabinetPosition || '',
                                acceptedByPerson: sr.acceptedByPerson,
                                temperatureCheckNote: sr.temperatureCheckNote || '',
                                isRefrigerated: Boolean(sr.isRefrigerated),
                              });
                            }}
                            className="min-h-[30px] px-2.5 rounded-md text-[#0F4C3A] hover:bg-[#EFF5F2] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" aria-hidden="true" /> Edit
                          </button>
                          <ConfirmDeleteButton
                            label="Delete"
                            disabled={busyId === sr.id}
                            onConfirm={() => handleDeleteStorage(sr.id)}
                          />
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
