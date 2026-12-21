export interface AppUser {
  userId: string;
  uid: string;
  email: string;
  fullName: string;
  isOwner: boolean;
  canAccessStaffPortals?: boolean;
  roles: string[];
  assignedLocationIds: string[];
  assignedRestaurantIds: string[];
  primaryRole: string;
}

export interface CatalogLocation {
  id: string;
  code: string;
  name: string;
  organizationName: string;
  address: string;
  approvedStorageNotes: string;
  allowsUnattendedPerishables: boolean;
}

export interface CatalogShift {
  id: string;
  code: string;
  label: string;
  startTime: string;
  endTime: string;
  targetArrivalTime: string;
  orderCutoffMinutes: number;
}

export interface CatalogRestaurant {
  id: string;
  code: string;
  name: string;
  zone: string;
  operatingHours: string;
  prepLeadMinutes: number;
}

export interface CatalogProduct {
  id: string;
  restaurantId: string;
  restaurantName: string;
  restaurantZone: string;
  name: string;
  description: string;
  category: string;
  imageUrl: string;
  priceRwf: number;
  maxDailyQty: number;
  prepMinutes: number;
  isDailySpecial: boolean;
  requiresRefrigeration: boolean;
  isAvailable: boolean;
  remainingQty: number;
  unavailableReason: string;
}

export interface PaymentInstructions {
  mode: string;
  providerNote: string;
  mtnMomoCode: string;
  mtnMomoName: string;
  airtelMoneyNumber: string;
  bankAccount: string;
  verificationSlaMinutes: number;
}

export interface CatalogResponse {
  serviceDate: string;
  locations: CatalogLocation[];
  shifts: CatalogShift[];
  restaurants: CatalogRestaurant[];
  products: CatalogProduct[];
  paymentInstructions: PaymentInstructions | null;
  platformInfo: { brandName: string; shortName: string; currency: string; supportPhone: string } | null;
  operationalRules: { storageSafetyPolicy?: string; defaultDeliveryCostRwf?: number } | null;
}

export function formatRwf(amount: number): string {
  return `RWF ${Math.round(amount || 0).toLocaleString('en-US')}`;
}

export function formatShortDate(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
