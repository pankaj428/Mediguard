import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { Compartment, Medicine } from '../types';
import { DatePicker } from './DatePicker';

interface MedicineModalProps {
  compartments: Compartment[];
  editing: Medicine | null;
  onClose: () => void;
  onSave: (payload: {
    name: string;
    batchNumber?: string | null;
    mfgDate: string | null;
    expiryDate: string;
    quantity: number;
    compartmentId: number;
    notes: string | null;
  }) => Promise<void>;
}

export function MedicineModal({ compartments, editing, onClose, onSave }: MedicineModalProps) {
  const [name, setName] = useState(editing?.name ?? '');
  const [batchNumber, setBatchNumber] = useState(editing?.batchNumber ?? '');
  const [mfgDate, setMfgDate] = useState(editing?.mfgDate ?? '');
  const [expiryDate, setExpiryDate] = useState(editing?.expiryDate ?? '');
  const [quantity, setQuantity] = useState(String(editing?.quantity ?? 1));
  const [compartmentId, setCompartmentId] = useState(
    String(editing?.compartmentId ?? compartments[0]?.id ?? '')
  );
  const [notes, setNotes] = useState(editing?.notes ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expiryMissing, setExpiryMissing] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!expiryDate) {
      setExpiryMissing(true);
      setError('Please select an expiry date.');
      return;
    }
    setExpiryMissing(false);
    setError(null);
    setSaving(true);
    try {
      await onSave({
        name: name.trim(),
        batchNumber: batchNumber.trim() || null,
        mfgDate: mfgDate || null,
        expiryDate,
        quantity: Number(quantity),
        compartmentId: Number(compartmentId),
        notes: notes.trim() || null,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save medicine');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-900">
            {editing ? 'Edit Medicine' : 'Add Medicine'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">Medicine Name *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Paracetamol 650mg"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Batch Number <span className="font-normal text-slate-400">(Optional)</span>
              </label>
              <input
                type="text"
                value={batchNumber}
                onChange={(e) => setBatchNumber(e.target.value)}
                placeholder="e.g., PCM-2026-A1"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Quantity *</label>
              <input
                type="number"
                min={1}
                required
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div className="min-w-0">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Mfg Date <span className="font-normal text-slate-400">(Optional)</span>
              </label>
              <DatePicker
                value={mfgDate}
                onChange={setMfgDate}
                placeholder="Pick mfg date"
                presetMode="mfg"
              />
            </div>

            <div className="min-w-0">
              <label className="mb-1 block text-xs font-medium text-slate-700">Expiry Date *</label>
              <DatePicker
                value={expiryDate}
                onChange={(val) => {
                  setExpiryDate(val);
                  if (val) setExpiryMissing(false);
                }}
                placeholder="Pick expiry date"
                required
                hasError={expiryMissing && !expiryDate}
                presetMode="expiry"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Storage Compartment *
              </label>
              <select
                required
                value={compartmentId}
                onChange={(e) => setCompartmentId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              >
                {compartments.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">Notes (Optional)</label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Dosage or storage notes"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
            >
              {saving ? 'Saving...' : editing ? 'Update Medicine' : 'Save Medicine'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
