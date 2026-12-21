import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { eq, and } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { users, userRoles } from '../db/schema.ts';
import { isOwnerEmail, normalizeEmail, type UserRole } from '../server/constants.ts';

export interface AppUserContext {
  userId: string;
  uid: string;
  email: string;
  fullName: string;
  isOwner: boolean;
  roles: UserRole[];
  assignedLocationIds: string[];
  assignedRestaurantIds: string[];
  primaryRole: UserRole;
}

export interface AuthRequest extends Request {
  firebaseUser?: DecodedIdToken;
  appUser?: AppUserContext;
}

async function resolveAppUser(decoded: DecodedIdToken): Promise<AppUserContext> {
  const uid = decoded.uid;
  const email = normalizeEmail(decoded.email);
  const fullName = decoded.name || (email ? email.split('@')[0] : 'RCK User');
  const isOwner = Boolean(decoded.email_verified) && isOwnerEmail(email);

  const upserted = await db
    .insert(users)
    .values({
      uid,
      email,
      fullName,
      isActive: true,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: {
        email,
        fullName,
        updatedAt: new Date(),
      },
    })
    .returning();

  const dbUser = upserted[0];
  if (!dbUser.isActive && !isOwner) {
    throw new Error('ACCOUNT_DEACTIVATED');
  }

  const roleRows = await db
    .select()
    .from(userRoles)
    .where(and(eq(userRoles.userId, dbUser.id), eq(userRoles.isActive, true)));

  const rolesSet = new Set<UserRole>();
  const locIds = new Set<string>();
  const restIds = new Set<string>();

  for (const row of roleRows) {
    // Strictly never trust a stored 'super_admin' role unless the email is the exact verified owner.
    if (row.role === 'super_admin' && !isOwner) {
      continue;
    }
    rolesSet.add(row.role as UserRole);
    for (const id of row.assignedLocationIds ?? []) locIds.add(id);
    for (const id of row.assignedRestaurantIds ?? []) restIds.add(id);
  }

  if (isOwner) {
    rolesSet.add('super_admin');
  }

  if (rolesSet.size === 0) {
    rolesSet.add('employee');
  }

  let primaryRole: UserRole = 'employee';
  if (rolesSet.has('super_admin')) primaryRole = 'super_admin';
  else if (rolesSet.has('supervisor')) primaryRole = 'supervisor';
  else if (rolesSet.has('restaurant_partner')) primaryRole = 'restaurant_partner';
  else if (rolesSet.has('delivery_staff')) primaryRole = 'delivery_staff';

  return {
    userId: dbUser.id,
    uid,
    email,
    fullName: dbUser.fullName || fullName,
    isOwner,
    roles: Array.from(rolesSet),
    assignedLocationIds: Array.from(locIds),
    assignedRestaurantIds: Array.from(restIds),
    primaryRole,
  };
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication token is missing.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.firebaseUser = decoded;
    req.appUser = await resolveAppUser(decoded);
    next();
  } catch (error) {
    if (error instanceof Error && error.message === 'ACCOUNT_DEACTIVATED') {
      res.status(403).json({ error: 'This account has been deactivated. Contact the owner.' });
      return;
    }
    console.error('Auth verification failed:', error);
    res.status(401).json({ error: 'Invalid or expired session. Please sign in again.' });
  }
};

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    next();
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    next();
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.firebaseUser = decoded;
    req.appUser = await resolveAppUser(decoded);
  } catch {
    // Public routes continue unauthenticated if token is missing/expired/invalid
    req.appUser = undefined;
  }
  next();
};

export function canSeeDemoData(user?: AppUserContext): boolean {
  return Boolean(user && user.isOwner && isOwnerEmail(user.email));
}

export const requireSuperAdmin = (req: AuthRequest, res: Response, next: NextFunction): void => {
  if (!req.appUser || !req.appUser.isOwner || !req.appUser.roles.includes('super_admin')) {
    res.status(403).json({
      error: 'Access denied. Super Admin privileges are restricted strictly to the owner account.',
    });
    return;
  }
  next();
};

export const requireOpsAccess = (req: AuthRequest, res: Response, next: NextFunction): void => {
  if (!req.appUser) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const allowed =
    req.appUser.isOwner ||
    req.appUser.roles.includes('super_admin') ||
    req.appUser.roles.includes('supervisor');
  if (!allowed) {
    res.status(403).json({ error: 'Access denied. Supervisor or Super Admin access required.' });
    return;
  }
  next();
};

export const requireDeliveryOrOpsAccess = (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): void => {
  if (!req.appUser) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const allowed =
    req.appUser.isOwner ||
    req.appUser.roles.includes('super_admin') ||
    req.appUser.roles.includes('supervisor') ||
    req.appUser.roles.includes('delivery_staff');
  if (!allowed) {
    res.status(403).json({ error: 'Access denied. Delivery or operations access required.' });
    return;
  }
  next();
};

export const requireRestaurantOrOpsAccess = (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): void => {
  if (!req.appUser) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const allowed =
    req.appUser.isOwner ||
    req.appUser.roles.includes('super_admin') ||
    req.appUser.roles.includes('supervisor') ||
    req.appUser.roles.includes('restaurant_partner');
  if (!allowed) {
    res.status(403).json({ error: 'Access denied. Restaurant partner or supervisor access required.' });
    return;
  }
  next();
};
