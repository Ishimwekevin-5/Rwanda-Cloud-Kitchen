import { useState } from 'react';
import { Trash2 } from 'lucide-react';

interface ConfirmDeleteButtonProps {
  label?: string;
  onConfirm: () => Promise<void> | void;
  disabled?: boolean;
  className?: string;
}

export function ConfirmDeleteButton({
  label = 'Delete',
  onConfirm,
  disabled = false,
  className = '',
}: ConfirmDeleteButtonProps) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleConfirm = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      setBusy(true);
      await onConfirm();
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };

  if (confirming) {
    return (
      <span className="inline-flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          disabled={busy || disabled}
          onClick={(e) => void handleConfirm(e)}
          className="min-h-[30px] px-2.5 rounded-md bg-[#B91C1C] text-white text-[11px] font-semibold hover:bg-[#991B1B] disabled:opacity-50 cursor-pointer whitespace-nowrap"
        >
          {busy ? 'Deleting…' : 'Confirm'}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={(e) => {
            e.stopPropagation();
            setConfirming(false);
          }}
          className="min-h-[30px] px-2 rounded-md border border-[#CFD5D0] bg-white text-[#4B544F] text-[11px] font-medium hover:bg-[#F3F5F2] cursor-pointer whitespace-nowrap"
        >
          Cancel
        </button>
      </span>
    );
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        setConfirming(true);
      }}
      className={`min-h-[30px] px-2.5 rounded-md text-[#B91C1C] hover:bg-[#FEF2F2] text-xs font-medium inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer whitespace-nowrap transition-colors ${className}`}
    >
      <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      {label}
    </button>
  );
}
