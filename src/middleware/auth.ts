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
  canAccessStaffPortals: boolean;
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
  const emailVerified = Boolean(decoded.email_verified);
  const isOwner = emailVerified && isOwnerEmail(email);

  let dbUser = (await db.select().from(users).where(eq(users.uid, uid)))[0];

  if (dbUser) {
    const [updated] = await db
      .update(users)
      .set({
        email,
        fullName,
        updatedAt: new Date(),
      })
      .where(eq(users.id, dbUser.id))
      .returning();
    dbUser = updated;
  } else {
    const existingByEmail = email
      ? (await db.select().from(users).where(eq(users.email, email)))[0]
      : undefined;

    if (existingByEmail && existingByEmail.uid.startsWith('pending:') && emailVerified) {
      const [claimed] = await db
        .update(users)
        .set({
          uid,
          fullName,
          updatedAt: new Date(),
        })
        .where(eq(users.id, existingByEmail.id))
        .returning();
      dbUser = claimed;
    } else if (existingByEmail) {
      throw new Error('EMAIL_UID_CONFLICT');
    } else {
      const [inserted] = await db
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
      dbUser = inserted;
    }
  }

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
    // Strictly only honor 'supervisor' role when the user's email is verified and granted by the owner account.
    if (row.role === 'supervisor' && (!emailVerified || !isOwnerEmail(row.assignedByEmail))) {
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

  const canAccessStaffPortals = isOwner || rolesSet.has('supervisor');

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
    canAccessStaffPortals,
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
    if (error instanceof Error && error.message === 'EMAIL_UID_CONFLICT') {
      res.status(403).json({ error: 'This email is already linked to a different account.' });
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
  if (!req.appUser.canAccessStaffPortals) {
    res.status(403).json({
      error: 'Access denied. Only the owner account and supervisors granted by the owner can access Operations.',
    });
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
    req.appUser.canAccessStaffPortals || req.appUser.roles.includes('delivery_staff');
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
  if (!req.appUser.canAccessStaffPortals) {
    res.status(403).json({
      error: 'Access denied. Only the owner account and supervisors granted by the owner can access Kitchen Portal.',
    });
    return;
  }
  next();
};
