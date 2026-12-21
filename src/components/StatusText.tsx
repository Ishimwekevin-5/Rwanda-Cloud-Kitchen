import { AlertTriangle, CheckCircle2, Clock, ShieldAlert, XCircle } from 'lucide-react';

export function RiskIndicator({ level }: { level: string }) {
  if (level === 'red') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#B91C1C] whitespace-nowrap shrink-0">
        <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
        Red
      </span>
    );
  }
  if (level === 'amber') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#B45309] whitespace-nowrap shrink-0">
        <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
        Amber
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#15803D] whitespace-nowrap shrink-0">
      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
      Normal
    </span>
  );
}

export function OrderStatusText({ status }: { status: string }) {
  const s = status.toLowerCase();
  if (['paid', 'confirmed', 'quality checked', 'packed', 'collected', 'completed', 'verified', 'ready'].includes(s)) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-[#15803D] whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        {status}
      </span>
    );
  }
  if (['at risk', 'rejected', 'cancelled', 'failed', 'escalated'].includes(s)) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#B91C1C] whitespace-nowrap">
        <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        {status}
      </span>
    );
  }
  if (
    ['awaiting payment', 'payment under review', 'under_review', 'pending', 'refund pending', 'delayed', 'no_answer', 'item_unavailable'].includes(s)
  ) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-[#B45309] whitespace-nowrap">
        <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        {status.replace(/_/g, ' ')}
      </span>
    );
  }
  return <span className="text-xs font-medium text-[#37413B] whitespace-nowrap">{status.replace(/_/g, ' ')}</span>;
}

export function ProductImageFallback({ name, category }: { name: string; category: string }) {
  const initials = name
    .split(' ')
    .slice(0, 2)
    .map((w) => w[0] ?? '')
    .join('')
    .toUpperCase();
  return (
    <div className="w-full h-full flex flex-col items-center justify-center bg-[#EBEEEA] text-[#35443C] px-4 text-center">
      <span className="font-mono text-2xl font-semibold tracking-tight text-[#0F4C3A]">{initials}</span>
      <span className="mt-1 text-xs text-[#59645E] capitalize">{category}</span>
    </div>
  );
}
