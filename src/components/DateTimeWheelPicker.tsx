import React, { useMemo, useRef, useEffect } from 'react';
import { Clock, AlertTriangle, CheckCircle2, Calendar, Mail } from 'lucide-react';

export interface WheelDateTimeValue {
  expectedDate: string; // YYYY-MM-DD (Kigali)
  shiftStartTime24: string; // HH:mm (24h)
  shiftStartLabel: string; // h:mm AM/PM
  targetArrivalTime: string; // shiftStart - 30 min
  daysAhead: number;
  isInPast: boolean;
  isTightWindow: boolean;
  minutesMargin: number;
  prepMinutesTotal: number;
  totalRequiredMinutes: number;
}

interface DateTimeWheelPickerProps {
  value: { expectedDate: string; shiftStartTime24: string };
  maxPrepMinutes: number;
  onChange: (next: WheelDateTimeValue) => void;
}

const TEAM_SLA_MINUTES = 50;
const PRE_SHIFT_MINUTES = 30;
const ITEM_HEIGHT = 40;

function getKigaliNowParts() {
  const now = new Date();
  const dateStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Kigali',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const timeParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Kigali',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const hour = parseInt(timeParts.find((p) => p.type === 'hour')?.value ?? '12', 10);
  const minute = parseInt(timeParts.find((p) => p.type === 'minute')?.value ?? '0', 10);
  return { now, dateStr, hour, minute };
}

function addDaysYmd(baseYmd: string, days: number): string {
  const d = new Date(`${baseYmd}T12:00:00+02:00`);
  d.setUTCDate(d.getUTCDate() + days);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Kigali',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

function formatDayOption(baseYmd: string, daysAhead: number): { dateStr: string; title: string; subtitle: string } {
  const dateStr = addDaysYmd(baseYmd, daysAhead);
  const d = new Date(`${dateStr}T12:00:00+02:00`);
  const shortDate = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Kigali',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }).format(d);

  if (daysAhead === 0) return { dateStr, title: 'Today', subtitle: shortDate };
  if (daysAhead === 1) return { dateStr, title: 'Tomorrow', subtitle: `${shortDate} · 1 day ahead` };
  return { dateStr, title: shortDate, subtitle: `${daysAhead} days ahead` };
}

function format24To12(h24: number, m: number): string {
  const mer = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${mer}`;
}

function subtractMinsLabel(h24: number, m: number, subtract: number): string {
  let total = h24 * 60 + m - subtract;
  while (total < 0) total += 1440;
  total %= 1440;
  return format24To12(Math.floor(total / 60), total % 60);
}

export function computeWheelTiming(
  expectedDate: string,
  shiftStartTime24: string,
  maxPrepMinutes: number,
): WheelDateTimeValue {
  const { now, dateStr: todayStr } = getKigaliNowParts();
  const [hStr, mStr] = shiftStartTime24.split(':');
  const h24 = Math.min(23, Math.max(0, parseInt(hStr || '18', 10)));
  const mins = Math.min(59, Math.max(0, parseInt(mStr || '0', 10)));
  const normalized24 = `${String(h24).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
  const shiftStartDate = new Date(`${expectedDate}T${normalized24}:00+02:00`);
  const targetArrivalDate = new Date(shiftStartDate.getTime() - PRE_SHIFT_MINUTES * 60000);
  const prepMinutesTotal = Math.max(5, Math.round(maxPrepMinutes || 30));
  const totalRequiredMinutes = prepMinutesTotal + TEAM_SLA_MINUTES;
  const readyByDate = new Date(now.getTime() + totalRequiredMinutes * 60000);

  const todayMid = new Date(`${todayStr}T00:00:00+02:00`).getTime();
  const targetMid = new Date(`${expectedDate}T00:00:00+02:00`).getTime();
  const daysAhead = Math.max(0, Math.round((targetMid - todayMid) / 86400000));

  return {
    expectedDate,
    shiftStartTime24: normalized24,
    shiftStartLabel: format24To12(h24, mins),
    targetArrivalTime: subtractMinsLabel(h24, mins, PRE_SHIFT_MINUTES),
    daysAhead,
    isInPast: shiftStartDate.getTime() <= now.getTime(),
    isTightWindow: readyByDate.getTime() > targetArrivalDate.getTime(),
    minutesMargin: Math.round((targetArrivalDate.getTime() - readyByDate.getTime()) / 60000),
    prepMinutesTotal,
    totalRequiredMinutes,
  };
}

interface WheelColumnProps<T extends string | number> {
  label: string;
  options: { value: T; label: string; sub?: string; disabled?: boolean }[];
  selectedValue: T;
  onSelect: (val: T) => void;
  className?: string;
}

function WheelColumn<T extends string | number>({
  label,
  options,
  selectedValue,
  onSelect,
  className = '',
}: WheelColumnProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const scrollTimerRef = useRef<number | null>(null);
  const isProgrammaticRef = useRef(false);

  useEffect(() => {
    const idx = options.findIndex((o) => o.value === selectedValue);
    if (idx >= 0 && containerRef.current) {
      isProgrammaticRef.current = true;
      containerRef.current.scrollTop = idx * ITEM_HEIGHT;
      window.setTimeout(() => {
        isProgrammaticRef.current = false;
      }, 120);
    }
  }, [selectedValue, options.length]);

  const handleScroll = () => {
    if (isProgrammaticRef.current) return;
    if (scrollTimerRef.current) window.clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = window.setTimeout(() => {
      if (!containerRef.current) return;
      const idx = Math.round(containerRef.current.scrollTop / ITEM_HEIGHT);
      const clamped = Math.max(0, Math.min(options.length - 1, idx));
      const opt = options[clamped];
      if (opt && !opt.disabled && opt.value !== selectedValue) {
        onSelect(opt.value);
      }
    }, 80);
  };

  return (
    <div className={`flex flex-col ${className}`}>
      <span className="mb-1 text-center text-[10px] font-semibold uppercase tracking-wider text-stone-500">
        {label}
      </span>
      <div className="relative h-[160px] overflow-hidden rounded-xl border border-stone-200 bg-stone-50">
        {/* Highlight band (iOS wheel center lens) */}
        <div
          className="pointer-events-none absolute inset-x-1 top-1/2 -translate-y-1/2 rounded-lg border border-emerald-200 bg-white shadow-xs"
          style={{ height: ITEM_HEIGHT }}
        />
        {/* Top/bottom fade masks */}
        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-12 bg-gradient-to-b from-stone-50 via-stone-50/80 to-transparent" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-12 bg-gradient-to-t from-stone-50 via-stone-50/80 to-transparent" />

        <div
          ref={containerRef}
          onScroll={handleScroll}
          className="relative z-20 h-full snap-y snap-mandatory overflow-y-auto scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          style={{ paddingTop: 60, paddingBottom: 60 }}
        >
          {options.map((opt) => {
            const active = opt.value === selectedValue;
            return (
              <button
                key={String(opt.value)}
                type="button"
                disabled={opt.disabled}
                onClick={() => {
                  if (opt.disabled) return;
                  onSelect(opt.value);
                }}
                style={{ height: ITEM_HEIGHT }}
                className={`flex w-full snap-center flex-col items-center justify-center px-1 transition-all ${
                  opt.disabled
                    ? 'cursor-not-allowed text-stone-300 line-through'
                    : active
                      ? 'font-bold text-stone-950'
                      : 'text-stone-500 hover:text-stone-800'
                }`}
              >
                <span className="text-xs leading-tight sm:text-[13px]">{opt.label}</span>
                {opt.sub && (
                  <span className={`text-[9px] leading-tight ${active ? 'text-emerald-700 font-semibold' : 'text-stone-400'}`}>
                    {opt.sub}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export const DateTimeWheelPicker: React.FC<DateTimeWheelPickerProps> = ({
  value,
  maxPrepMinutes,
  onChange,
}) => {
  const { dateStr: todayStr, hour: nowHour, minute: nowMin } = getKigaliNowParts();

  const dayOptions = useMemo(
    () =>
      Array.from({ length: 14 }, (_, i) => {
        const info = formatDayOption(todayStr, i);
        return {
          value: info.dateStr,
          label: info.title,
          sub: info.subtitle,
        };
      }),
    [todayStr],
  );

  const [curHStr, curMStr] = value.shiftStartTime24.split(':');
  const curH24 = parseInt(curHStr || '18', 10);
  const curMin = parseInt(curMStr || '0', 10);
  const curMer: 'AM' | 'PM' = curH24 >= 12 ? 'PM' : 'AM';
  const curH12 = curH24 % 12 === 0 ? 12 : curH24 % 12;
  const isToday = value.expectedDate === todayStr;

  const toH24 = (h12: number, mer: 'AM' | 'PM') => {
    if (mer === 'AM') return h12 === 12 ? 0 : h12;
    return h12 === 12 ? 12 : h12 + 12;
  };

  const emit = (nextDate: string, nextH24: number, nextMin: number) => {
    let safeH = nextH24;
    let safeM = nextMin;
    // Clamp away past times when ordering for Today
    if (nextDate === todayStr) {
      const selectedTotal = safeH * 60 + safeM;
      const minTotal = nowHour * 60 + nowMin + 5;
      if (selectedTotal < minTotal) {
        const rounded = Math.ceil(minTotal / 5) * 5;
        if (rounded >= 1440) {
          const tomorrow = addDaysYmd(todayStr, 1);
          onChange(computeWheelTiming(tomorrow, '09:00', maxPrepMinutes));
          return;
        }
        safeH = Math.floor(rounded / 60);
        safeM = rounded % 60;
      }
    }
    const time24 = `${String(safeH).padStart(2, '0')}:${String(safeM).padStart(2, '0')}`;
    onChange(computeWheelTiming(nextDate, time24, maxPrepMinutes));
  };

  const hourOptions = useMemo(
    () =>
      Array.from({ length: 12 }, (_, idx) => {
        const h12 = idx + 1;
        const h24 = toH24(h12, curMer);
        const disabled = isToday && h24 * 60 + 59 < nowHour * 60 + nowMin + 5;
        return { value: h12, label: String(h12).padStart(2, '0'), disabled };
      }),
    [curMer, isToday, nowHour, nowMin],
  );

  const minuteOptions = useMemo(
    () =>
      Array.from({ length: 12 }, (_, idx) => {
        const m = idx * 5;
        const disabled = isToday && curH24 * 60 + m < nowHour * 60 + nowMin + 5;
        return { value: m, label: String(m).padStart(2, '0'), disabled };
      }),
    [curH24, isToday, nowHour, nowMin],
  );

  const merOptions = useMemo(
    () => [
      { value: 'AM' as const, label: 'AM', disabled: isToday && nowHour >= 12 },
      { value: 'PM' as const, label: 'PM', disabled: false },
    ],
    [isToday, nowHour],
  );

  const timing = useMemo(
    () => computeWheelTiming(value.expectedDate, value.shiftStartTime24, maxPrepMinutes),
    [value.expectedDate, value.shiftStartTime24, maxPrepMinutes],
  );

  const dayBadge =
    timing.daysAhead === 0
      ? 'Today'
      : timing.daysAhead === 1
        ? 'Tomorrow (1 day ahead)'
        : `${timing.daysAhead} days ahead`;

  return (
    <div className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Calendar className="h-4 w-4 text-emerald-700" />
          <span className="text-sm font-semibold text-stone-900">Shift &amp; Arrival Window</span>
        </div>
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
            timing.daysAhead > 0
              ? 'bg-sky-50 text-sky-800 border border-sky-200'
              : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
          }`}
        >
          {dayBadge}
        </span>
      </div>

      {/* iPhone-style Wheel Columns */}
      <div className="grid grid-cols-12 gap-2">
        <WheelColumn
          label="Day"
          className="col-span-6"
          options={dayOptions}
          selectedValue={value.expectedDate}
          onSelect={(d) => emit(d, curH24, curMin)}
        />
        <WheelColumn
          label="Hour"
          className="col-span-2"
          options={hourOptions}
          selectedValue={curH12}
          onSelect={(h12) => emit(value.expectedDate, toH24(h12, curMer), curMin)}
        />
        <WheelColumn
          label="Min"
          className="col-span-2"
          options={minuteOptions}
          selectedValue={Math.round(curMin / 5) * 5 === 60 ? 55 : Math.round(curMin / 5) * 5}
          onSelect={(m) => emit(value.expectedDate, curH24, m)}
        />
        <WheelColumn
          label="AM/PM"
          className="col-span-2"
          options={merOptions}
          selectedValue={curMer}
          onSelect={(mer) => emit(value.expectedDate, toH24(curH12, mer), curMin)}
        />
      </div>

      {/* Timing & SLA Calculation Card */}
      <div
        className={`rounded-xl border p-3 text-xs ${
          timing.isTightWindow
            ? 'border-red-300 bg-red-50 text-red-900'
            : 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
        }`}
      >
        <div className="flex items-start gap-2">
          {timing.isTightWindow ? (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
          )}
          <div className="space-y-1 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-1 font-semibold">
              <span>
                Shift {timing.shiftStartLabel} · Arrive by {timing.targetArrivalTime} (30m before)
              </span>
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Clock className="h-3 w-3" />
                {timing.prepMinutesTotal}m prep + 50m SLA = {timing.totalRequiredMinutes}m
              </span>
            </div>

            {timing.isTightWindow ? (
              <p className="text-[11px] leading-relaxed text-red-800">
                <strong>Tight schedule (marked RED):</strong> Required lead time exceeds the 30-minute pre-shift target
                {timing.minutesMargin < 0 ? ` by ${Math.abs(timing.minutesMargin)} min` : ''}. Your order is{' '}
                <strong>still accepted</strong> — we will serve it urgently or deposit it in the{' '}
                <strong>Main Floor Cafeteria Cabinets</strong> with position/photo proof.
              </p>
            ) : (
              <p className="text-[11px] leading-relaxed text-emerald-800">
                On schedule ({timing.minutesMargin} min buffer). Our team has a 50-minute countdown after ordering to
                confirm, dispatch, and deliver before your shift.
              </p>
            )}

            {timing.daysAhead > 0 && (
              <p className="flex items-center gap-1 pt-0.5 text-[11px] font-medium text-sky-800">
                <Mail className="h-3 w-3 shrink-0" />
                Future order ({dayBadge}): add your email at checkout to receive a Gmail order card reminder.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
