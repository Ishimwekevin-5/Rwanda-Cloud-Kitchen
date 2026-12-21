export const OWNER_EMAIL = 'ishimwekevin199@gmail.com';

export const USER_ROLES = [
  'super_admin',
  'supervisor',
  'restaurant_partner',
  'delivery_staff',
  'employee',
] as const;

export type UserRole = (typeof USER_ROLES)[number];

export const ORDER_STATUSES = [
  'Submitted',
  'Awaiting payment',
  'Payment under review',
  'Paid',
  'Awaiting restaurant confirmation',
  'Confirmed',
  'Preparing',
  'Quality checked',
  'Packed',
  'Dispatched',
  'Arrived at CCI',
  'Stored',
  'Collected',
  'Completed',
  'At risk',
  'Cancelled',
  'Refund pending',
  'Refunded',
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = [
  'Awaiting payment',
  'Payment under review',
  'Paid',
  'Rejected',
  'Refund pending',
  'Refunded',
] as const;

export const CONFIRMATION_OUTCOMES = [
  'pending',
  'confirmed',
  'no_answer',
  'delayed',
  'capacity_insufficient',
  'item_unavailable',
  'rejected',
  'ready',
  'escalated',
] as const;

export function normalizeEmail(email?: string | null): string {
  return (email ?? '').trim().toLowerCase();
}

export function isOwnerEmail(email?: string | null): boolean {
  return normalizeEmail(email) === OWNER_EMAIL;
}

export function getTodayKigali(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Kigali',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function formatRwf(amount: number): string {
  return `RWF ${Math.round(amount).toLocaleString('en-US')}`;
}

export function generateSafeLookupCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function sanitizePhone(phone: string): string {
  return phone.replace(/[^+\d]/g, '').trim();
}

export function normalizePhoneForMatch(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 9 ? digits.slice(-9) : digits;
}

export function subtractMinutesFromTimeLabel(timeLabel: string, minutes: number): string {
  const match = timeLabel.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!match) return timeLabel;
  let hours = parseInt(match[1], 10);
  const mins = parseInt(match[2], 10);
  const meridiem = match[3].toUpperCase();
  if (meridiem === 'PM' && hours !== 12) hours += 12;
  if (meridiem === 'AM' && hours === 12) hours = 0;
  let totalMins = hours * 60 + mins - minutes;
  while (totalMins < 0) totalMins += 1440;
  totalMins %= 1440;
  const outH24 = Math.floor(totalMins / 60);
  const outM = totalMins % 60;
  const outMer = outH24 >= 12 ? 'PM' : 'AM';
  const outH12 = outH24 % 12 === 0 ? 12 : outH24 % 12;
  return `${outH12}:${String(outM).padStart(2, '0')} ${outMer}`;
}

export const TEAM_SLA_MINUTES = 50;
export const PRE_SHIFT_ARRIVAL_MINUTES = 30;

export function formatTime24To12(time24: string): string {
  const match = time24.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return time24;
  const h24 = parseInt(match[1], 10);
  const m = parseInt(match[2], 10);
  const mer = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${mer}`;
}

export function parseTimeLabelTo24(timeLabel: string): string | null {
  const trimmed = timeLabel.trim();
  const match24 = trimmed.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (match24) {
    return `${String(parseInt(match24[1], 10)).padStart(2, '0')}:${match24[2]}`;
  }
  const match12 = trimmed.match(/^(\d{1,2}):([0-5]\d)\s*(AM|PM)$/i);
  if (!match12) return null;
  let h = parseInt(match12[1], 10);
  const m = parseInt(match12[2], 10);
  const mer = match12[3].toUpperCase();
  if (mer === 'PM' && h !== 12) h += 12;
  if (mer === 'AM' && h === 12) h = 0;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Parse a YYYY-MM-DD date and HH:mm time in Africa/Kigali (UTC+2, no DST).
 */
export function parseKigaliDateTime(dateStr: string, time24: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const normalized24 = parseTimeLabelTo24(time24);
  if (!normalized24) return null;
  const d = new Date(`${dateStr}T${normalized24}:00+02:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function getDaysAheadKigali(dateStr: string, now: Date = new Date()): number {
  const todayStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Kigali',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const todayMid = new Date(`${todayStr}T00:00:00+02:00`).getTime();
  const targetMid = new Date(`${dateStr}T00:00:00+02:00`).getTime();
  if (Number.isNaN(targetMid)) return 0;
  return Math.round((targetMid - todayMid) / 86400000);
}

export function computeOrderTiming(params: {
  expectedDate: string;
  shiftStartTime: string;
  maxPrepMinutes: number;
  now?: Date;
}) {
  const now = params.now ?? new Date();
  const time24 = parseTimeLabelTo24(params.shiftStartTime);
  const shiftStartDate = time24 ? parseKigaliDateTime(params.expectedDate, time24) : null;
  if (!shiftStartDate || !time24) {
    return null;
  }

  const shiftStartLabel = formatTime24To12(time24);
  const targetArrivalTime = subtractMinutesFromTimeLabel(shiftStartLabel, PRE_SHIFT_ARRIVAL_MINUTES);
  const targetArrivalDate = new Date(shiftStartDate.getTime() - PRE_SHIFT_ARRIVAL_MINUTES * 60000);
  const prepMinutesTotal = Math.max(5, Math.round(params.maxPrepMinutes || 30));
  const totalRequiredMinutes = prepMinutesTotal + TEAM_SLA_MINUTES;
  const readyByDate = new Date(now.getTime() + totalRequiredMinutes * 60000);
  const teamDeadlineAt = new Date(now.getTime() + TEAM_SLA_MINUTES * 60000);
  const isInPast = shiftStartDate.getTime() <= now.getTime();
  const isTightWindow = readyByDate.getTime() > targetArrivalDate.getTime();
  const minutesMargin = Math.round((targetArrivalDate.getTime() - readyByDate.getTime()) / 60000);
  const daysAhead = getDaysAheadKigali(params.expectedDate, now);

  return {
    shiftStartTime24: time24,
    shiftStartLabel,
    targetArrivalTime,
    targetArrivalDate,
    shiftStartDate,
    prepMinutesTotal,
    teamSlaMinutes: TEAM_SLA_MINUTES,
    totalRequiredMinutes,
    teamDeadlineAt,
    isInPast,
    isTightWindow,
    minutesMargin,
    daysAhead,
  };
}

export function buildProductionMessage(params: {
  batchCode: string;
  restaurantName: string;
  locationName: string;
  shiftLabel: string;
  requiredArrivalTime: string;
  totalOrders: number;
  items: { productName: string; totalQuantity: number }[];
  supervisorName: string;
}): string {
  const itemLines = params.items.length
    ? params.items.map((item) => `- ${item.productName}: ${item.totalQuantity}`).join('\n')
    : '- (No paid items allocated yet)';

  return [
    `RCK PRODUCTION BATCH — ${params.batchCode}`,
    '',
    `Restaurant: ${params.restaurantName}`,
    `Location: ${params.locationName}`,
    `Shift: ${params.shiftLabel}`,
    `Required arrival: ${params.requiredArrivalTime}`,
    '',
    `Orders: ${params.totalOrders}`,
    '',
    'Production requirements:',
    itemLines,
    '',
    'Please confirm:',
    '1. Acceptance of the batch.',
    '2. Ability to fulfill all quantities.',
    '3. Estimated completion time.',
    '4. Any unavailable products.',
    '',
    `RCK Supervisor: ${params.supervisorName}`,
  ].join('\n');
}
