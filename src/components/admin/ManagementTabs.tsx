import { useCallback, useEffect, useState } from 'react';
import { Pencil } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import type { AppUser } from '../../types.ts';
import { formatRwf, formatShortDate } from '../../types.ts';
import { ConfirmDeleteButton } from '../ConfirmDeleteButton.tsx';

// --- Restaurants Management ---
export function RestaurantsTab({ user }: { user: AppUser }) {
  const [restaurants, setRestaurants] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [zone, setZone] = useState('Remera');
  const [capacity, setCapacity] = useState(30);
  const [prepMins, setPrepMins] = useState(55);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState({
    name: '',
    primaryPhone: '',
    zone: '',
    operatingHours: '',
    maxBatchCapacity: 30,
    prepLeadMinutes: 55,
    amberThresholdPct: 75,
    redThresholdPct: 95,
  });
  const [editingContactId, setEditingContactId] = useState<string | null>(null);
  const [contactDraft, setContactDraft] = useState({ contactName: '', role: '', phone: '' });

  const load = useCallback(async () => {
    try {
      const res = await authFetch('/api/admin/restaurants');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load restaurants.');
      setRestaurants(data.restaurants ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Load failed.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setError('');
      const res = await authFetch('/api/admin/restaurants', {
        method: 'POST',
        body: JSON.stringify({
          name,
          primaryPhone: phone,
          zone,
          maxBatchCapacity: Number(capacity),
          prepLeadMinutes: Number(prepMins),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Create failed.');
      setName('');
      setPhone('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Create failed.');
    }
  };

  const toggleActive = async (r: any) => {
    try {
      const res = await authFetch(`/api/admin/restaurants/${r.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !r.isActive }),
      });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error || 'Update denied.');
      }
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const handleDeleteRestaurant = async (id: string) => {
    try {
      setError('');
      const res = await authFetch(`/api/admin/restaurants/${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Delete failed.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const handleDeleteContact = async (restaurantId: string, contactId: string) => {
    try {
      setError('');
      const res = await authFetch(`/api/admin/restaurants/${restaurantId}/contacts/${contactId}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Contact delete failed.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Contact delete failed.');
    }
  };

  const handleSaveRestaurant = async (id: string) => {
    try {
      setError('');
      const res = await authFetch(`/api/admin/restaurants/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: draft.name,
          primaryPhone: draft.primaryPhone,
          zone: draft.zone,
          operatingHours: draft.operatingHours,
          maxBatchCapacity: Number(draft.maxBatchCapacity),
          prepLeadMinutes: Number(draft.prepLeadMinutes),
          amberThresholdPct: Number(draft.amberThresholdPct),
          redThresholdPct: Number(draft.redThresholdPct),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Update failed.');
      setEditingId(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const handleSaveContact = async (restaurantId: string, contactId: string) => {
    try {
      setError('');
      const res = await authFetch(`/api/admin/restaurants/${restaurantId}/contacts/${contactId}`, {
        method: 'PATCH',
        body: JSON.stringify(contactDraft),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Contact update failed.');
      setEditingContactId(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Contact update failed.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-[#E2E5E1] pb-4">
        <h1 className="text-2xl font-bold tracking-tight text-[#141715]">Restaurants & Capacity</h1>
        <p className="text-sm text-[#4B544F] mt-0.5">
          Manage verified restaurant phone numbers, prep lead times, capacity limits, Amber/Red thresholds, and backup kitchens.
        </p>
      </div>
      {error && <div className="p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">{error}</div>}

      {user.isOwner && (
        <form onSubmit={handleAdd} className="bg-white border border-[#E2E5E1] rounded-2xl p-5 grid sm:grid-cols-6 gap-3 items-end">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#37413B] mb-1">Restaurant Name</label>
            <input type="text" required value={name} onChange={(e) => setName(e.target.value)} className="w-full min-h-[40px] px-3 rounded-lg border border-[#CFD5D0] text-xs" />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#37413B] mb-1">Verified Phone</label>
            <input type="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+250788..." className="w-full min-h-[40px] px-3 rounded-lg border border-[#CFD5D0] text-xs font-mono" />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#37413B] mb-1">Zone</label>
            <input type="text" value={zone} onChange={(e) => setZone(e.target.value)} className="w-full min-h-[40px] px-3 rounded-lg border border-[#CFD5D0] text-xs" />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#37413B] mb-1">Batch Cap / Lead</label>
            <div className="flex gap-1">
              <input type="number" min={1} value={capacity} onChange={(e) => setCapacity(Number(e.target.value))} className="w-1/2 min-h-[40px] px-2 rounded-lg border border-[#CFD5D0] text-xs font-mono" />
              <input type="number" min={15} value={prepMins} onChange={(e) => setPrepMins(Number(e.target.value))} className="w-1/2 min-h-[40px] px-2 rounded-lg border border-[#CFD5D0] text-xs font-mono" />
            </div>
          </div>
          <button type="submit" className="min-h-[40px] px-4 rounded-lg bg-[#0F4C3A] text-white text-xs font-semibold cursor-pointer">
            Add Restaurant
          </button>
        </form>
      )}

      <div className="bg-white border border-[#E2E5E1] rounded-2xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[#E2E5E1] text-left text-xs text-[#6A736E] bg-[#F8FAF8]">
              <th className="py-3 px-4 font-medium">Restaurant</th>
              <th className="py-3 px-4 font-medium">Verified Phone</th>
              <th className="py-3 px-4 font-medium text-right">Capacity</th>
              <th className="py-3 px-4 font-medium text-right">Thresholds</th>
              <th className="py-3 px-4 font-medium text-right">Lead Time</th>
              <th className="py-3 px-4 font-medium">Status</th>
              {user.isOwner && <th className="py-3 px-4 font-medium text-right">Action</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F0F2EF]">
            {restaurants.map((r) => (
              <tr key={r.id} className="align-top">
                {editingId === r.id ? (
                  <td colSpan={user.isOwner ? 7 : 6} className="p-4 bg-[#F6F7F5]">
                    <div className="grid sm:grid-cols-4 gap-2.5 text-xs">
                      <input
                        type="text"
                        value={draft.name}
                        onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                        placeholder="Restaurant name"
                        className="min-h-[36px] px-2.5 rounded-lg border border-[#CFD5D0] bg-white"
                      />
                      <input
                        type="tel"
                        value={draft.primaryPhone}
                        onChange={(e) => setDraft((d) => ({ ...d, primaryPhone: e.target.value }))}
                        placeholder="Verified phone"
                        className="min-h-[36px] px-2.5 rounded-lg border border-[#CFD5D0] bg-white font-mono"
                      />
                      <input
                        type="text"
                        value={draft.zone}
                        onChange={(e) => setDraft((d) => ({ ...d, zone: e.target.value }))}
                        placeholder="Zone"
                        className="min-h-[36px] px-2.5 rounded-lg border border-[#CFD5D0] bg-white"
                      />
                      <input
                        type="text"
                        value={draft.operatingHours}
                        onChange={(e) => setDraft((d) => ({ ...d, operatingHours: e.target.value }))}
                        placeholder="Hours"
                        className="min-h-[36px] px-2.5 rounded-lg border border-[#CFD5D0] bg-white font-mono"
                      />
                      <div className="flex gap-1.5 items-center">
                        <span className="text-[11px] text-[#4B544F] shrink-0">Cap</span>
                        <input
                          type="number"
                          min={1}
                          value={draft.maxBatchCapacity}
                          onChange={(e) => setDraft((d) => ({ ...d, maxBatchCapacity: Number(e.target.value) }))}
                          className="w-full min-h-[36px] px-2 rounded-lg border border-[#CFD5D0] bg-white font-mono"
                        />
                      </div>
                      <div className="flex gap-1.5 items-center">
                        <span className="text-[11px] text-[#4B544F] shrink-0">Lead (m)</span>
                        <input
                          type="number"
                          min={10}
                          value={draft.prepLeadMinutes}
                          onChange={(e) => setDraft((d) => ({ ...d, prepLeadMinutes: Number(e.target.value) }))}
                          className="w-full min-h-[36px] px-2 rounded-lg border border-[#CFD5D0] bg-white font-mono"
                        />
                      </div>
                      <div className="flex gap-1.5 items-center">
                        <span className="text-[11px] text-[#4B544F] shrink-0">Amber/Red %</span>
                        <input
                          type="number"
                          min={10}
                          max={100}
                          value={draft.amberThresholdPct}
                          onChange={(e) => setDraft((d) => ({ ...d, amberThresholdPct: Number(e.target.value) }))}
                          className="w-1/2 min-h-[36px] px-2 rounded-lg border border-[#CFD5D0] bg-white font-mono"
                        />
                        <input
                          type="number"
                          min={20}
                          max={150}
                          value={draft.redThresholdPct}
                          onChange={(e) => setDraft((d) => ({ ...d, redThresholdPct: Number(e.target.value) }))}
                          className="w-1/2 min-h-[36px] px-2 rounded-lg border border-[#CFD5D0] bg-white font-mono"
                        />
                      </div>
                      <div className="flex gap-2 justify-end">
                        <button
                          type="button"
                          onClick={() => void handleSaveRestaurant(r.id)}
                          className="min-h-[36px] px-3.5 rounded-lg bg-[#0F4C3A] text-white font-semibold cursor-pointer"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="min-h-[36px] px-3 rounded-lg border border-[#CFD5D0] bg-white cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  </td>
                ) : (
                  <>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#141715]">{r.name}</div>
                      <div className="text-xs text-[#6A736E]">{r.zone} · {r.operatingHours}</div>
                      {r.contacts?.length > 0 && (
                        <div className="mt-1.5 space-y-1">
                          {r.contacts.map((c: any) =>
                            editingContactId === c.id ? (
                              <div key={c.id} className="flex flex-wrap items-center gap-1.5 bg-[#F6F7F5] p-2 rounded-lg border border-[#E2E5E1]">
                                <input
                                  type="text"
                                  value={contactDraft.contactName}
                                  onChange={(e) => setContactDraft((d) => ({ ...d, contactName: e.target.value }))}
                                  className="min-h-[28px] px-2 rounded border border-[#CFD5D0] bg-white text-[11px] w-28"
                                />
                                <input
                                  type="text"
                                  value={contactDraft.role}
                                  onChange={(e) => setContactDraft((d) => ({ ...d, role: e.target.value }))}
                                  className="min-h-[28px] px-2 rounded border border-[#CFD5D0] bg-white text-[11px] w-24"
                                />
                                <input
                                  type="tel"
                                  value={contactDraft.phone}
                                  onChange={(e) => setContactDraft((d) => ({ ...d, phone: e.target.value }))}
                                  className="min-h-[28px] px-2 rounded border border-[#CFD5D0] bg-white text-[11px] font-mono w-28"
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleSaveContact(r.id, c.id)}
                                  className="min-h-[28px] px-2 rounded bg-[#0F4C3A] text-white text-[11px] font-semibold cursor-pointer"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingContactId(null)}
                                  className="min-h-[28px] px-2 rounded border border-[#CFD5D0] bg-white text-[11px] cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <div key={c.id} className="flex flex-wrap items-center gap-2 text-[11px] text-[#4B544F]">
                                <span>{c.contactName} ({c.role}) · <span className="font-mono">{c.phone}</span></span>
                                {user.isOwner && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingContactId(c.id);
                                        setContactDraft({ contactName: c.contactName, role: c.role, phone: c.phone });
                                      }}
                                      className="inline-flex items-center gap-0.5 text-[#0F4C3A] font-medium hover:underline cursor-pointer"
                                    >
                                      <Pencil className="w-3 h-3" aria-hidden="true" /> Edit
                                    </button>
                                    <ConfirmDeleteButton
                                      label="Remove"
                                      onConfirm={() => handleDeleteContact(r.id, c.id)}
                                    />
                                  </>
                                )}
                              </div>
                            ),
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs">{r.primaryPhone}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{r.maxBatchCapacity}</td>
                    <td className="py-3 px-4 text-right font-mono text-xs text-[#4B544F]">
                      {r.amberThresholdPct}% / {r.redThresholdPct}%
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs">{r.prepLeadMinutes}m</td>
                    <td className="py-3 px-4">
                      {user.isOwner ? (
                        <button
                          type="button"
                          onClick={() => void toggleActive(r)}
                          className={`text-xs font-semibold cursor-pointer hover:underline ${
                            r.isActive ? 'text-[#15803D]' : 'text-[#B91C1C]'
                          }`}
                        >
                          {r.isActive ? 'Active (deactivate)' : 'Inactive (activate)'}
                        </button>
                      ) : (
                        <span className="text-xs">{r.isActive ? 'Active' : 'Inactive'}</span>
                      )}
                    </td>
                    {user.isOwner && (
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(r.id);
                              setDraft({
                                name: r.name,
                                primaryPhone: r.primaryPhone,
                                zone: r.zone,
                                operatingHours: r.operatingHours,
                                maxBatchCapacity: r.maxBatchCapacity,
                                prepLeadMinutes: r.prepLeadMinutes,
                                amberThresholdPct: r.amberThresholdPct,
                                redThresholdPct: r.redThresholdPct,
                              });
                            }}
                            className="min-h-[30px] px-2.5 rounded-md text-[#0F4C3A] hover:bg-[#EFF5F2] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" aria-hidden="true" /> Edit
                          </button>
                          <ConfirmDeleteButton
                            label="Delete"
                            onConfirm={() => handleDeleteRestaurant(r.id)}
                          />
                        </div>
                      </td>
                    )}
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// --- Menu Management ---
export function MenuTab({ user }: { user: AppUser }) {
  const [products, setProducts] = useState<any[]>([]);
  const [restaurants, setRestaurants] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [restaurantId, setRestaurantId] = useState('');
  const [category, setCategory] = useState<'meal' | 'wrap' | 'drink' | 'side'>('meal');
  const [priceRwf, setPriceRwf] = useState(4000);
  const [costRwf, setCostRwf] = useState(2600);
  const [prepMinutes, setPrepMinutes] = useState(30);
  const [editingProdId, setEditingProdId] = useState<string | null>(null);
  const [prodDraft, setProdDraft] = useState({
    name: '',
    restaurantId: '',
    category: 'meal' as 'meal' | 'wrap' | 'drink' | 'side',
    priceRwf: 4000,
    costRwf: 2600,
    packagingCostRwf: 300,
    maxDailyQty: 50,
    prepMinutes: 30,
    isDailySpecial: false,
    requiresRefrigeration: false,
  });

  const load = useCallback(async () => {
    try {
      const [pRes, rRes] = await Promise.all([
        authFetch('/api/admin/products'),
        authFetch('/api/admin/restaurants'),
      ]);
      const pData = await pRes.json();
      const rData = await rRes.json();
      setProducts(pData.products ?? []);
      setRestaurants(rData.restaurants ?? []);
      if (!restaurantId && rData.restaurants?.length > 0) setRestaurantId(rData.restaurants[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Load failed.');
    }
  }, [restaurantId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setError('');
      const res = await authFetch('/api/admin/products', {
        method: 'POST',
        body: JSON.stringify({
          restaurantId,
          name,
          category,
          priceRwf: Number(priceRwf),
          costRwf: Number(costRwf),
          prepMinutes: Math.max(5, Number(prepMinutes) || 30),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Create failed.');
      setName('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Create failed.');
    }
  };

  const toggleAvailability = async (p: any) => {
    try {
      const res = await authFetch(`/api/admin/products/${p.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          isAvailableToday: !p.isAvailableToday,
          unavailableReason: p.isAvailableToday ? 'Marked unavailable by admin' : '',
        }),
      });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error || 'Update denied.');
      }
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const handleDeleteProduct = async (id: string) => {
    try {
      setError('');
      const res = await authFetch(`/api/admin/products/${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Delete failed.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const handleSaveProduct = async (id: string) => {
    try {
      setError('');
      const payload = user.isOwner
        ? {
            name: prodDraft.name,
            restaurantId: prodDraft.restaurantId,
            category: prodDraft.category,
            priceRwf: Number(prodDraft.priceRwf),
            costRwf: Number(prodDraft.costRwf),
            packagingCostRwf: Number(prodDraft.packagingCostRwf),
            maxDailyQty: Number(prodDraft.maxDailyQty),
            prepMinutes: Math.max(5, Number(prodDraft.prepMinutes) || 30),
            isDailySpecial: prodDraft.isDailySpecial,
            requiresRefrigeration: prodDraft.requiresRefrigeration,
          }
        : {
            prepMinutes: Math.max(5, Number(prodDraft.prepMinutes) || 30),
          };
      const res = await authFetch(`/api/admin/products/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Update failed.');
      setEditingProdId(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-[#E2E5E1] pb-4">
        <h1 className="text-2xl font-bold tracking-tight text-[#141715]">Menu & Availability</h1>
        <p className="text-sm text-[#4B544F] mt-0.5">
          Control visible food & drinks, prices, food costs, and real-time availability. Unavailable items cannot be ordered by employees.
        </p>
      </div>
      {error && <div className="p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">{error}</div>}

      {user.isOwner && (
        <form onSubmit={handleCreate} className="bg-white border border-[#E2E5E1] rounded-2xl p-5 grid sm:grid-cols-6 gap-3 items-end">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#37413B] mb-1">Product Name</label>
            <input type="text" required value={name} onChange={(e) => setName(e.target.value)} className="w-full min-h-[40px] px-3 rounded-lg border border-[#CFD5D0] text-xs" />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#37413B] mb-1">Restaurant</label>
            <select value={restaurantId} onChange={(e) => setRestaurantId(e.target.value)} className="w-full min-h-[40px] px-2 rounded-lg border border-[#CFD5D0] text-xs">
              {restaurants.map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#37413B] mb-1">Category</label>
            <select value={category} onChange={(e) => setCategory(e.target.value as 'meal' | 'wrap' | 'drink' | 'side')} className="w-full min-h-[40px] px-2 rounded-lg border border-[#CFD5D0] text-xs">
              <option value="meal">Meal</option>
              <option value="wrap">Wrap</option>
              <option value="drink">Drink</option>
              <option value="side">Side</option>
            </select>
          </div>
          <div className="flex gap-1">
            <div>
              <label className="block text-xs font-medium text-[#37413B] mb-1">Price</label>
              <input type="number" value={priceRwf} onChange={(e) => setPriceRwf(Number(e.target.value))} className="w-full min-h-[40px] px-2 rounded-lg border border-[#CFD5D0] text-xs font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#37413B] mb-1">Cost</label>
              <input type="number" value={costRwf} onChange={(e) => setCostRwf(Number(e.target.value))} className="w-full min-h-[40px] px-2 rounded-lg border border-[#CFD5D0] text-xs font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#37413B] mb-1">Prep(m)</label>
              <input type="number" min={5} max={300} value={prepMinutes} onChange={(e) => setPrepMinutes(Number(e.target.value))} className="w-full min-h-[40px] px-2 rounded-lg border border-[#CFD5D0] text-xs font-mono" />
            </div>
          </div>
          <button type="submit" className="min-h-[40px] px-4 rounded-lg bg-[#0F4C3A] text-white text-xs font-semibold cursor-pointer">
            Add Product
          </button>
        </form>
      )}

      <div className="bg-white border border-[#E2E5E1] rounded-2xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[#E2E5E1] text-left text-xs text-[#6A736E] bg-[#F8FAF8]">
              <th className="py-3 px-4 font-medium">Product</th>
              <th className="py-3 px-4 font-medium">Restaurant</th>
              <th className="py-3 px-4 font-medium text-right">Price</th>
              <th className="py-3 px-4 font-medium text-right">Food Cost</th>
              <th className="py-3 px-4 font-medium text-right">Margin</th>
              <th className="py-3 px-4 font-medium text-right">Prep Time</th>
              <th className="py-3 px-4 font-medium">Today</th>
              <th className="py-3 px-4 font-medium text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F0F2EF]">
            {products.map((p) => (
              <tr key={p.id}>
                {editingProdId === p.id ? (
                  <td colSpan={8} className="p-4 bg-[#F6F7F5]">
                    <div className="grid sm:grid-cols-6 gap-2.5 text-xs items-end">
                      <input
                        type="text"
                        value={prodDraft.name}
                        onChange={(e) => setProdDraft((d) => ({ ...d, name: e.target.value }))}
                        placeholder="Product name"
                        className="sm:col-span-2 min-h-[36px] px-2.5 rounded-lg border border-[#CFD5D0] bg-white"
                      />
                      <select
                        value={prodDraft.restaurantId}
                        onChange={(e) => setProdDraft((d) => ({ ...d, restaurantId: e.target.value }))}
                        className="min-h-[36px] px-2 rounded-lg border border-[#CFD5D0] bg-white"
                      >
                        {restaurants.map((r) => (
                          <option key={r.id} value={r.id}>{r.name}</option>
                        ))}
                      </select>
                      <select
                        value={prodDraft.category}
                        onChange={(e) => setProdDraft((d) => ({ ...d, category: e.target.value as 'meal' | 'wrap' | 'drink' | 'side' }))}
                        className="min-h-[36px] px-2 rounded-lg border border-[#CFD5D0] bg-white"
                      >
                        <option value="meal">Meal</option>
                        <option value="wrap">Wrap</option>
                        <option value="drink">Drink</option>
                        <option value="side">Side</option>
                      </select>
                      <div className="flex gap-1">
                        <input
                          type="number"
                          value={prodDraft.priceRwf}
                          onChange={(e) => setProdDraft((d) => ({ ...d, priceRwf: Number(e.target.value) }))}
                          title="Price (RWF)"
                          className="w-1/2 min-h-[36px] px-2 rounded-lg border border-[#CFD5D0] bg-white font-mono"
                        />
                        <input
                          type="number"
                          value={prodDraft.costRwf}
                          onChange={(e) => setProdDraft((d) => ({ ...d, costRwf: Number(e.target.value) }))}
                          title="Food cost (RWF)"
                          className="w-1/2 min-h-[36px] px-2 rounded-lg border border-[#CFD5D0] bg-white font-mono"
                        />
                      </div>
                      <div className="flex gap-2 justify-end">
                        <button
                          type="button"
                          onClick={() => void handleSaveProduct(p.id)}
                          className="min-h-[36px] px-3 rounded-lg bg-[#0F4C3A] text-white font-semibold cursor-pointer"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingProdId(null)}
                          className="min-h-[36px] px-3 rounded-lg border border-[#CFD5D0] bg-white cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                      <div className="sm:col-span-6 flex flex-wrap items-center gap-4 pt-1">
                        <label className="inline-flex items-center gap-1.5 text-[#37413B] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={prodDraft.isDailySpecial}
                            onChange={(e) => setProdDraft((d) => ({ ...d, isDailySpecial: e.target.checked }))}
                          />
                          Daily special
                        </label>
                        <label className="inline-flex items-center gap-1.5 text-[#37413B] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={prodDraft.requiresRefrigeration}
                            onChange={(e) => setProdDraft((d) => ({ ...d, requiresRefrigeration: e.target.checked }))}
                          />
                          Chilled / requires refrigeration
                        </label>
                        <label className="inline-flex items-center gap-1.5 text-[#37413B]">
                          Packaging:
                          <input
                            type="number"
                            value={prodDraft.packagingCostRwf}
                            onChange={(e) => setProdDraft((d) => ({ ...d, packagingCostRwf: Number(e.target.value) }))}
                            className="w-20 min-h-[30px] px-2 rounded border border-[#CFD5D0] bg-white font-mono"
                          />
                        </label>
                        <label className="inline-flex items-center gap-1.5 text-[#37413B]">
                          Max daily qty:
                          <input
                            type="number"
                            value={prodDraft.maxDailyQty}
                            onChange={(e) => setProdDraft((d) => ({ ...d, maxDailyQty: Number(e.target.value) }))}
                            className="w-20 min-h-[30px] px-2 rounded border border-[#CFD5D0] bg-white font-mono"
                          />
                        </label>
                        <label className="inline-flex items-center gap-1.5 font-semibold text-[#0F4C3A]">
                          Prep time (min):
                          <input
                            type="number"
                            min={5}
                            max={300}
                            value={prodDraft.prepMinutes}
                            onChange={(e) => setProdDraft((d) => ({ ...d, prepMinutes: Number(e.target.value) }))}
                            className="w-20 min-h-[30px] px-2 rounded border border-[#0F4C3A] bg-white font-mono"
                          />
                        </label>
                      </div>
                    </div>
                  </td>
                ) : (
                  <>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#141715]">{p.name}</div>
                      <div className="text-xs text-[#6A736E] capitalize">
                        {p.category} {p.isDailySpecial && '· Daily Special'} {p.requiresRefrigeration && '· Chilled'}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#4B544F]">{p.restaurantName}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs font-semibold">{formatRwf(p.priceRwf)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-[#6A736E]">{formatRwf(p.costRwf)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-[#0F4C3A]">
                      {formatRwf(p.priceRwf - p.costRwf - p.packagingCostRwf)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs font-semibold text-[#141715]">
                      {p.prepMinutes ?? 30} min
                    </td>
                    <td className="py-3 px-4">
                      {user.isOwner ? (
                        <button
                          type="button"
                          onClick={() => void toggleAvailability(p)}
                          className={`text-xs font-semibold cursor-pointer hover:underline ${
                            p.isAvailableToday ? 'text-[#15803D]' : 'text-[#B91C1C]'
                          }`}
                        >
                          {p.isAvailableToday ? 'Available (mark out)' : 'Unavailable (restore)'}
                        </button>
                      ) : (
                        <span className="text-xs">{p.isAvailableToday ? 'Available' : 'Unavailable'}</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingProdId(p.id);
                            setProdDraft({
                              name: p.name,
                              restaurantId: p.restaurantId,
                              category: p.category,
                              priceRwf: p.priceRwf,
                              costRwf: p.costRwf,
                              packagingCostRwf: p.packagingCostRwf,
                              maxDailyQty: p.maxDailyQty,
                              prepMinutes: p.prepMinutes ?? 30,
                              isDailySpecial: Boolean(p.isDailySpecial),
                              requiresRefrigeration: Boolean(p.requiresRefrigeration),
                            });
                          }}
                          className="min-h-[30px] px-2.5 rounded-md text-[#0F4C3A] hover:bg-[#EFF5F2] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" /> {user.isOwner ? 'Edit' : 'Prep Time'}
                        </button>
                        {user.isOwner && (
                          <ConfirmDeleteButton
                            label="Delete"
                            onConfirm={() => handleDeleteProduct(p.id)}
                          />
                        )}
                      </div>
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// --- Employees Directory ---
export function EmployeesTab({ user }: { user: AppUser }) {
  const [employees, setEmployees] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [editingEmpId, setEditingEmpId] = useState<string | null>(null);
  const [empDraft, setEmpDraft] = useState({ fullName: '', phone: '', isActive: true });

  const load = useCallback(async () => {
    try {
      const res = await authFetch('/api/admin/employees');
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Unable to load employees.');
      setEmployees(d.employees ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load employees.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSaveEmployee = async (id: string) => {
    try {
      setError('');
      const res = await authFetch(`/api/admin/employees/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(empDraft),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Update failed.');
      setEditingEmpId(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const handleDeleteEmployee = async (id: string) => {
    try {
      setError('');
      const res = await authFetch(`/api/admin/employees/${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Delete failed.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="border-b border-[#E2E5E1] pb-4">
        <h1 className="text-2xl font-bold tracking-tight text-[#141715]">Registered Employees</h1>
        <p className="text-sm text-[#4B544F] mt-0.5">Private directory accessible only to authorized operations staff.</p>
      </div>
      {error && <div className="p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">{error}</div>}
      <div className="bg-white border border-[#E2E5E1] rounded-2xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[#E2E5E1] text-left text-xs text-[#6A736E] bg-[#F8FAF8]">
              <th className="py-3 px-4 font-medium">Employee</th>
              <th className="py-3 px-4 font-medium">Phone</th>
              <th className="py-3 px-4 font-medium">Default Site</th>
              <th className="py-3 px-4 font-medium text-right">Orders</th>
              <th className="py-3 px-4 font-medium text-right">Paid Spend</th>
              {user.isOwner && <th className="py-3 px-4 font-medium text-right">Action</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F0F2EF]">
            {employees.map((e) => (
              <tr key={e.id}>
                {editingEmpId === e.id ? (
                  <td colSpan={user.isOwner ? 6 : 5} className="p-3 bg-[#F6F7F5]">
                    <div className="flex flex-wrap items-center gap-2.5 text-xs">
                      <input
                        type="text"
                        value={empDraft.fullName}
                        onChange={(ev) => setEmpDraft((d) => ({ ...d, fullName: ev.target.value }))}
                        placeholder="Full name"
                        className="flex-1 min-h-[34px] px-2.5 rounded-lg border border-[#CFD5D0] bg-white"
                      />
                      <input
                        type="tel"
                        value={empDraft.phone}
                        onChange={(ev) => setEmpDraft((d) => ({ ...d, phone: ev.target.value }))}
                        placeholder="Phone"
                        className="w-40 min-h-[34px] px-2.5 rounded-lg border border-[#CFD5D0] bg-white font-mono"
                      />
                      <label className="inline-flex items-center gap-1.5 text-[#37413B] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={empDraft.isActive}
                          onChange={(ev) => setEmpDraft((d) => ({ ...d, isActive: ev.target.checked }))}
                        />
                        Active
                      </label>
                      <button
                        type="button"
                        onClick={() => void handleSaveEmployee(e.id)}
                        className="min-h-[34px] px-3 rounded-lg bg-[#0F4C3A] text-white font-semibold cursor-pointer"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingEmpId(null)}
                        className="min-h-[34px] px-3 rounded-lg border border-[#CFD5D0] bg-white cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </td>
                ) : (
                  <>
                    <td className="py-3 px-4 font-medium text-[#141715]">
                      {e.fullName} {e.isDemo && <span className="text-xs font-normal text-[#6A736E]">· Demo</span>}
                      {!e.isActive && <span className="text-xs font-normal text-[#B91C1C]"> · Inactive</span>}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-[#4B544F]">{e.phone}</td>
                    <td className="py-3 px-4 text-xs text-[#4B544F]">{e.defaultLocationName || 'CCI Rwanda'}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs">{e.orderCount}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs font-semibold">{formatRwf(e.totalSpentRwf)}</td>
                    {user.isOwner && (
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingEmpId(e.id);
                              setEmpDraft({ fullName: e.fullName, phone: e.phone, isActive: Boolean(e.isActive) });
                            }}
                            className="min-h-[30px] px-2.5 rounded-md text-[#0F4C3A] hover:bg-[#EFF5F2] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" aria-hidden="true" /> Edit
                          </button>
                          <ConfirmDeleteButton
                            label="Delete"
                            onConfirm={() => handleDeleteEmployee(e.id)}
                          />
                        </div>
                      </td>
                    )}
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// --- Supervisors & Roles (Owner Only) ---
export function SupervisorsTab() {
  const [users, setUsers] = useState<any[]>([]);
  const [restaurants, setRestaurants] = useState<any[]>([]);
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState('supervisor');
  const [assignedRestaurantId, setAssignedRestaurantId] = useState('');
  const [error, setError] = useState('');
  const [editingRoleId, setEditingRoleId] = useState<string | null>(null);
  const [roleDraft, setRoleDraft] = useState({
    role: 'supervisor',
    assignedRestaurantId: '',
    isActive: true,
  });

  const load = useCallback(async () => {
    try {
      const res = await authFetch('/api/admin/users-roles');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Owner access required.');
      setUsers(data.users ?? []);
      setRestaurants(data.restaurants ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load roles.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setError('');
      const res = await authFetch('/api/admin/users-roles', {
        method: 'POST',
        body: JSON.stringify({
          email,
          fullName,
          role,
          assignedRestaurantIds: role === 'restaurant_partner' && assignedRestaurantId ? [assignedRestaurantId] : [],
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Assignment failed.');
      setEmail('');
      setFullName('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Assignment failed.');
    }
  };

  const handleDeleteRole = async (roleId: string) => {
    try {
      setError('');
      const res = await authFetch(`/api/admin/users-roles/${roleId}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not remove role.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Remove failed.');
    }
  };

  const handleSaveRole = async (roleId: string) => {
    try {
      setError('');
      const res = await authFetch(`/api/admin/users-roles/${roleId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          role: roleDraft.role,
          isActive: roleDraft.isActive,
          assignedRestaurantIds:
            roleDraft.role === 'restaurant_partner' && roleDraft.assignedRestaurantId
              ? [roleDraft.assignedRestaurantId]
              : [],
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update role.');
      setEditingRoleId(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-[#E2E5E1] pb-4">
        <h1 className="text-2xl font-bold tracking-tight text-[#141715]">Supervisors & Role Access</h1>
        <p className="text-sm text-[#4B544F] mt-0.5">
          Assign supervisor, restaurant partner, or delivery staff permissions. Super Admin ownership remains strictly exclusive to <strong className="font-mono text-[#141715]">Ishimwekevin199@gmail.com</strong>.
        </p>
      </div>
      {error && <div className="p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">{error}</div>}

      <form onSubmit={handleAssign} className="bg-white border border-[#E2E5E1] rounded-2xl p-5 grid sm:grid-cols-5 gap-3 items-end">
        <div>
          <label className="block text-xs font-medium text-[#37413B] mb-1">Google Email</label>
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="w-full min-h-[40px] px-3 rounded-lg border border-[#CFD5D0] text-xs" />
        </div>
        <div>
          <label className="block text-xs font-medium text-[#37413B] mb-1">Full Name</label>
          <input type="text" required value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full min-h-[40px] px-3 rounded-lg border border-[#CFD5D0] text-xs" />
        </div>
        <div>
          <label className="block text-xs font-medium text-[#37413B] mb-1">Operational Role</label>
          <select value={role} onChange={(e) => setRole(e.target.value)} className="w-full min-h-[40px] px-2 rounded-lg border border-[#CFD5D0] text-xs">
            <option value="supervisor">Supervisor</option>
            <option value="restaurant_partner">Restaurant Partner</option>
            <option value="delivery_staff">Delivery Staff</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-[#37413B] mb-1">Restaurant Scope</label>
          <select
            disabled={role !== 'restaurant_partner'}
            value={assignedRestaurantId}
            onChange={(e) => setAssignedRestaurantId(e.target.value)}
            className="w-full min-h-[40px] px-2 rounded-lg border border-[#CFD5D0] text-xs disabled:opacity-50"
          >
            <option value="">All / N/A</option>
            {restaurants.map((r) => (
              <option key={r.id} value={r.id}>{r.name}</option>
            ))}
          </select>
        </div>
        <button type="submit" className="min-h-[40px] px-4 rounded-lg bg-[#0F4C3A] text-white text-xs font-semibold cursor-pointer">
          Grant Role
        </button>
      </form>

      <div className="bg-white border border-[#E2E5E1] rounded-2xl divide-y divide-[#F0F2EF]">
        {users.map((u) => (
          <div key={u.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-sm">
            <div>
              <div className="font-semibold text-[#141715]">
                {u.fullName} {u.isOwnerAccount && <span className="text-xs font-medium text-[#0F4C3A]">· Owner (Super Admin)</span>}
              </div>
              <div className="font-mono text-xs text-[#6A736E]">{u.email}</div>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-[#4B544F] font-mono">
              {u.roles.length === 0 ? (
                <span>employee</span>
              ) : (
                u.roles.map((r: any) =>
                  editingRoleId === r.id ? (
                    <div key={r.id} className="flex flex-wrap items-center gap-2 bg-[#F6F7F5] p-2 rounded-lg border border-[#E2E5E1] font-sans">
                      <select
                        value={roleDraft.role}
                        onChange={(e) => setRoleDraft((d) => ({ ...d, role: e.target.value }))}
                        className="min-h-[30px] px-2 rounded border border-[#CFD5D0] bg-white text-xs"
                      >
                        <option value="supervisor">Supervisor</option>
                        <option value="restaurant_partner">Restaurant Partner</option>
                        <option value="delivery_staff">Delivery Staff</option>
                        <option value="employee">Employee</option>
                      </select>
                      {roleDraft.role === 'restaurant_partner' && (
                        <select
                          value={roleDraft.assignedRestaurantId}
                          onChange={(e) => setRoleDraft((d) => ({ ...d, assignedRestaurantId: e.target.value }))}
                          className="min-h-[30px] px-2 rounded border border-[#CFD5D0] bg-white text-xs"
                        >
                          <option value="">All / N/A</option>
                          {restaurants.map((rest) => (
                            <option key={rest.id} value={rest.id}>{rest.name}</option>
                          ))}
                        </select>
                      )}
                      <label className="inline-flex items-center gap-1 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={roleDraft.isActive}
                          onChange={(e) => setRoleDraft((d) => ({ ...d, isActive: e.target.checked }))}
                        />
                        Active
                      </label>
                      <button
                        type="button"
                        onClick={() => void handleSaveRole(r.id)}
                        className="min-h-[30px] px-2.5 rounded bg-[#0F4C3A] text-white text-xs font-semibold cursor-pointer"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingRoleId(null)}
                        className="min-h-[30px] px-2.5 rounded border border-[#CFD5D0] bg-white text-xs cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <span key={r.id} className="inline-flex items-center gap-1.5">
                      <span>{r.role}{r.isActive ? '' : ' (inactive)'}</span>
                      {r.role !== 'super_admin' && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingRoleId(r.id);
                              setRoleDraft({
                                role: r.role,
                                assignedRestaurantId: r.assignedRestaurantIds?.[0] ?? '',
                                isActive: Boolean(r.isActive),
                              });
                            }}
                            className="min-h-[28px] px-2 rounded-md text-[#0F4C3A] hover:bg-[#EFF5F2] text-xs font-sans font-medium inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" aria-hidden="true" /> Edit
                          </button>
                          <ConfirmDeleteButton
                            label="Remove"
                            onConfirm={() => handleDeleteRole(r.id)}
                          />
                        </>
                      )}
                    </span>
                  ),
                )
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// --- Settings & Demo Data Management ---
export function SettingsTab({ user }: { user: AppUser }) {
  const [locations, setLocations] = useState<any[]>([]);
  const [shifts, setShifts] = useState<any[]>([]);
  const [newLocName, setNewLocName] = useState('');
  const [newOrg, setNewOrg] = useState('CCI Rwanda');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [editingLocId, setEditingLocId] = useState<string | null>(null);
  const [locDraft, setLocDraft] = useState({ name: '', organizationName: '', address: '' });
  const [editingShiftId, setEditingShiftId] = useState<string | null>(null);
  const [shiftDraft, setShiftDraft] = useState({ label: '', targetArrivalTime: '', orderCutoffMinutes: 60 });

  const load = useCallback(async () => {
    try {
      const res = await authFetch('/api/admin/settings');
      const data = await res.json();
      setLocations(data.locations ?? []);
      setShifts(data.shifts ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load settings.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAddLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setError('');
      const res = await authFetch('/api/admin/locations', {
        method: 'POST',
        body: JSON.stringify({ name: newLocName, organizationName: newOrg }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed.');
      setNewLocName('');
      setFeedback('Workplace site added.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed.');
    }
  };

  const handleDeleteLocation = async (id: string) => {
    try {
      setError('');
      setFeedback('');
      const res = await authFetch(`/api/admin/locations/${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not remove location.');
      setFeedback('Workplace site deleted.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const handleDeleteShift = async (id: string) => {
    try {
      setError('');
      setFeedback('');
      const res = await authFetch(`/api/admin/shifts/${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not remove shift.');
      setFeedback('Shift schedule deleted.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const handleSaveLocation = async (id: string) => {
    try {
      setError('');
      setFeedback('');
      const res = await authFetch(`/api/admin/locations/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(locDraft),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update location.');
      setEditingLocId(null);
      setFeedback('Workplace site updated.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const handleSaveShift = async (id: string) => {
    try {
      setError('');
      setFeedback('');
      const res = await authFetch(`/api/admin/shifts/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          label: shiftDraft.label,
          targetArrivalTime: shiftDraft.targetArrivalTime,
          orderCutoffMinutes: Number(shiftDraft.orderCutoffMinutes),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update shift.');
      setEditingShiftId(null);
      setFeedback('Shift schedule updated.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const handleClearDemo = async () => {
    try {
      setError('');
      setFeedback('');
      const res = await authFetch('/api/admin/demo/clear', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed.');
      setFeedback(data.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-[#E2E5E1] pb-4">
        <h1 className="text-2xl font-bold tracking-tight text-[#141715]">System Settings & Locations</h1>
        <p className="text-sm text-[#4B544F] mt-0.5">
          Expand to additional workplaces, configure pre-shift arrival windows, and manage demonstration records.
        </p>
      </div>
      {error && <div className="p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">{error}</div>}
      {feedback && <div className="p-3 rounded-xl bg-[#ECFDF3] border border-[#BBF7D0] text-xs text-[#15803D]">{feedback}</div>}

      <div className="grid lg:grid-cols-2 gap-5">
        <section className="bg-white border border-[#E2E5E1] rounded-2xl p-5 space-y-4">
          <h2 className="text-base font-semibold text-[#141715]">Workplace Locations</h2>
          <div className="divide-y divide-[#F0F2EF] text-sm">
            {locations.map((l) => (
              <div key={l.id} className="py-2.5">
                {editingLocId === l.id ? (
                  <div className="grid sm:grid-cols-3 gap-2 text-xs bg-[#F6F7F5] p-2.5 rounded-lg border border-[#E2E5E1]">
                    <input
                      type="text"
                      value={locDraft.name}
                      onChange={(e) => setLocDraft((d) => ({ ...d, name: e.target.value }))}
                      placeholder="Site name"
                      className="min-h-[34px] px-2.5 rounded border border-[#CFD5D0] bg-white"
                    />
                    <input
                      type="text"
                      value={locDraft.organizationName}
                      onChange={(e) => setLocDraft((d) => ({ ...d, organizationName: e.target.value }))}
                      placeholder="Organization"
                      className="min-h-[34px] px-2.5 rounded border border-[#CFD5D0] bg-white"
                    />
                    <input
                      type="text"
                      value={locDraft.address}
                      onChange={(e) => setLocDraft((d) => ({ ...d, address: e.target.value }))}
                      placeholder="Address"
                      className="min-h-[34px] px-2.5 rounded border border-[#CFD5D0] bg-white"
                    />
                    <div className="sm:col-span-3 flex gap-2 justify-end">
                      <button
                        type="button"
                        onClick={() => void handleSaveLocation(l.id)}
                        className="min-h-[32px] px-3 rounded-lg bg-[#0F4C3A] text-white font-semibold cursor-pointer"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingLocId(null)}
                        className="min-h-[32px] px-3 rounded-lg border border-[#CFD5D0] bg-white cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-[#141715]">{l.name}</div>
                      <div className="text-xs text-[#6A736E]">{l.organizationName} · {l.address || 'Kigali'}</div>
                    </div>
                    {user.isOwner && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingLocId(l.id);
                            setLocDraft({
                              name: l.name,
                              organizationName: l.organizationName,
                              address: l.address || '',
                            });
                          }}
                          className="min-h-[30px] px-2.5 rounded-md text-[#0F4C3A] hover:bg-[#EFF5F2] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" /> Edit
                        </button>
                        <ConfirmDeleteButton
                          label="Delete"
                          onConfirm={() => handleDeleteLocation(l.id)}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
          {user.isOwner && (
            <form onSubmit={handleAddLocation} className="flex flex-wrap gap-2 pt-2 border-t border-[#ECEFEA]">
              <input type="text" required placeholder="New site name" value={newLocName} onChange={(e) => setNewLocName(e.target.value)} className="flex-1 min-h-[38px] px-3 rounded-lg border border-[#CFD5D0] text-xs" />
              <input type="text" required placeholder="Organization" value={newOrg} onChange={(e) => setNewOrg(e.target.value)} className="w-36 min-h-[38px] px-3 rounded-lg border border-[#CFD5D0] text-xs" />
              <button type="submit" className="min-h-[38px] px-4 rounded-lg bg-[#0F4C3A] text-white text-xs font-semibold cursor-pointer">
                Add Site
              </button>
            </form>
          )}
        </section>

        <section className="bg-white border border-[#E2E5E1] rounded-2xl p-5 space-y-4">
          <h2 className="text-base font-semibold text-[#141715]">Shift Schedules & Target Arrivals</h2>
          <div className="divide-y divide-[#F0F2EF] text-sm">
            {shifts.map((s) => (
              <div key={s.id} className="py-2.5">
                {editingShiftId === s.id ? (
                  <div className="grid sm:grid-cols-3 gap-2 text-xs bg-[#F6F7F5] p-2.5 rounded-lg border border-[#E2E5E1]">
                    <input
                      type="text"
                      value={shiftDraft.label}
                      onChange={(e) => setShiftDraft((d) => ({ ...d, label: e.target.value }))}
                      placeholder="Shift label"
                      className="min-h-[34px] px-2.5 rounded border border-[#CFD5D0] bg-white"
                    />
                    <input
                      type="text"
                      value={shiftDraft.targetArrivalTime}
                      onChange={(e) => setShiftDraft((d) => ({ ...d, targetArrivalTime: e.target.value }))}
                      placeholder="Arrival (e.g. 5:30 PM)"
                      className="min-h-[34px] px-2.5 rounded border border-[#CFD5D0] bg-white font-mono"
                    />
                    <input
                      type="number"
                      min={15}
                      max={360}
                      value={shiftDraft.orderCutoffMinutes}
                      onChange={(e) => setShiftDraft((d) => ({ ...d, orderCutoffMinutes: Number(e.target.value) }))}
                      placeholder="Cutoff (mins)"
                      className="min-h-[34px] px-2.5 rounded border border-[#CFD5D0] bg-white font-mono"
                    />
                    <div className="sm:col-span-3 flex gap-2 justify-end">
                      <button
                        type="button"
                        onClick={() => void handleSaveShift(s.id)}
                        className="min-h-[32px] px-3 rounded-lg bg-[#0F4C3A] text-white font-semibold cursor-pointer"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingShiftId(null)}
                        className="min-h-[32px] px-3 rounded-lg border border-[#CFD5D0] bg-white cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="font-medium text-[#141715]">{s.label}</div>
                      <div className="text-xs text-[#6A736E]">Order cutoff: {s.orderCutoffMinutes} min prior</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="font-mono text-xs font-semibold text-[#0F4C3A]">
                        Arrive {s.targetArrivalTime}
                      </div>
                      {user.isOwner && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingShiftId(s.id);
                              setShiftDraft({
                                label: s.label,
                                targetArrivalTime: s.targetArrivalTime,
                                orderCutoffMinutes: s.orderCutoffMinutes,
                              });
                            }}
                            className="min-h-[30px] px-2.5 rounded-md text-[#0F4C3A] hover:bg-[#EFF5F2] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" aria-hidden="true" /> Edit
                          </button>
                          <ConfirmDeleteButton
                            label="Delete"
                            onConfirm={() => handleDeleteShift(s.id)}
                          />
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      </div>

      {user.isOwner && (
        <section className="bg-white border border-[#E2E5E1] rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-[#141715]">Demonstration Dataset Controls</h2>
            <p className="text-xs text-[#4B544F] mt-0.5">
              Remove seeded demo orders, batches, deliveries, alerts, and sample employees before live pilot launch.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleClearDemo()}
            className="min-h-[40px] px-4 rounded-lg border border-[#DC2626] text-[#B91C1C] text-xs font-semibold hover:bg-[#FEF2F2] cursor-pointer"
          >
            Clear Demo Records
          </button>
        </section>
      )}
    </div>
  );
}

// --- Audit Logs (Owner Only) ---
export function AuditLogsTab() {
  const [logs, setLogs] = useState<any[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    void authFetch('/api/admin/audit-logs')
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || 'Owner access required.');
        setLogs(d.auditLogs ?? []);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load audit logs.'));
  }, []);

  return (
    <div className="space-y-5">
      <div className="border-b border-[#E2E5E1] pb-4">
        <h1 className="text-2xl font-bold tracking-tight text-[#141715]">Audit Logs</h1>
        <p className="text-sm text-[#4B544F] mt-0.5">
          Immutable trail of administrative edits, payment verifications, role updates, and emergency resolutions.
        </p>
      </div>
      {error && <div className="p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">{error}</div>}
      <div className="bg-white border border-[#E2E5E1] rounded-2xl overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-[#E2E5E1] text-left text-[#6A736E] bg-[#F8FAF8]">
              <th className="py-3 px-4 font-medium">When</th>
              <th className="py-3 px-4 font-medium">Actor</th>
              <th className="py-3 px-4 font-medium">Action</th>
              <th className="py-3 px-4 font-medium">Entity</th>
              <th className="py-3 px-4 font-medium">Reason</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F0F2EF]">
            {logs.map((l) => (
              <tr key={l.id}>
                <td className="py-2.5 px-4 font-mono text-[#6A736E] whitespace-nowrap">{formatShortDate(l.createdAt)}</td>
                <td className="py-2.5 px-4">
                  <div className="font-mono text-[#141715]">{l.actorEmail}</div>
                  <div className="text-[11px] text-[#6A736E]">{l.actorRole}</div>
                </td>
                <td className="py-2.5 px-4 font-mono font-semibold text-[#0F4C3A]">{l.action}</td>
                <td className="py-2.5 px-4 font-mono text-[#4B544F]">{l.entityType}</td>
                <td className="py-2.5 px-4 text-[#4B544F]">{l.reason || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
