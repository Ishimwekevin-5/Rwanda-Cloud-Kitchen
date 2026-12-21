import { Router } from 'express';
import { eq, asc, desc } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  restaurants,
  restaurantContacts,
  products,
  productAvailability,
  employees,
  orders,
  orderItems,
  productionBatches,
  productionBatchItems,
  deliveryBatches,
  storageRecords,
  users,
  userRoles,
  locations,
  shifts,
  systemSettings,
  auditLogs,
} from '../db/schema.ts';
import {
  requireAuth,
  requireOpsAccess,
  requireSuperAdmin,
  canSeeDemoData,
  type AuthRequest,
} from '../middleware/auth.ts';
import { getTodayKigali, isOwnerEmail, normalizeEmail, sanitizePhone } from './constants.ts';
import { writeAuditLog } from './audit.ts';
import { clearDemoTransactionalData, seedDemoDataIfNeeded } from './seed.ts';

export const adminRouter = Router();

adminRouter.use(requireAuth);

// --- Restaurants ---
adminRouter.get('/admin/restaurants', requireOpsAccess, async (req: AuthRequest, res) => {
  try {
    const showDemo = canSeeDemoData(req.appUser);
    const [rawRests, contacts] = await Promise.all([
      db.select().from(restaurants).orderBy(asc(restaurants.name)),
      db.select().from(restaurantContacts),
    ]);
    const rests = rawRests.filter((r) => showDemo || !r.isDemo);
    res.json({
      restaurants: rests.map((r) => ({
        ...r,
        contacts: contacts.filter((c) => c.restaurantId === r.id),
      })),
    });
  } catch (error) {
    console.error('List restaurants failed:', error);
    res.status(500).json({ error: 'Unable to load restaurants.' });
  }
});

const restaurantSchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().min(2).max(40).optional(),
  primaryPhone: z.string().trim().min(8).max(24),
  address: z.string().max(250).default(''),
  zone: z.string().max(80).default('Kigali'),
  prepLeadMinutes: z.number().int().min(10).max(240).default(60),
  maxBatchCapacity: z.number().int().min(1).max(1000).default(30),
  amberThresholdPct: z.number().int().min(10).max(100).default(75),
  redThresholdPct: z.number().int().min(20).max(150).default(95),
  operatingHours: z.string().max(80).default('09:00 – 23:30'),
  backupRestaurantId: z.string().uuid().nullable().optional(),
  packagingCostPerItem: z.number().int().min(0).default(300),
  deliveryFeeBase: z.number().int().min(0).default(1500),
  isActive: z.boolean().default(true),
});

adminRouter.post('/admin/restaurants', requireSuperAdmin, async (req: AuthRequest, res) => {
  const parsed = restaurantSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Check restaurant details and phone number.' });
    return;
  }

  try {
    const code =
      parsed.data.code?.toLowerCase().replace(/[^a-z0-9-]/g, '-') ||
      `${parsed.data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${String(Date.now()).slice(-3)}`;

    const [created] = await db
      .insert(restaurants)
      .values({
        code,
        name: parsed.data.name,
        primaryPhone: sanitizePhone(parsed.data.primaryPhone),
        address: parsed.data.address,
        zone: parsed.data.zone,
        prepLeadMinutes: parsed.data.prepLeadMinutes,
        maxBatchCapacity: parsed.data.maxBatchCapacity,
        amberThresholdPct: parsed.data.amberThresholdPct,
        redThresholdPct: parsed.data.redThresholdPct,
        operatingHours: parsed.data.operatingHours,
        backupRestaurantId: parsed.data.backupRestaurantId ?? null,
        packagingCostPerItem: parsed.data.packagingCostPerItem,
        deliveryFeeBase: parsed.data.deliveryFeeBase,
        isActive: parsed.data.isActive,
        isDemo: false,
      })
      .returning();

    await writeAuditLog({
      actor: req.appUser,
      action: 'RESTAURANT_CREATED',
      entityType: 'restaurant',
      entityId: created.id,
      newValue: created,
    });

    res.status(201).json({ restaurant: created });
  } catch (error) {
    console.error('Create restaurant failed:', error);
    res.status(500).json({ error: 'Unable to create restaurant.' });
  }
});

adminRouter.patch('/admin/restaurants/:id', requireSuperAdmin, async (req: AuthRequest, res) => {
  const parsed = restaurantSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid restaurant update fields.' });
    return;
  }

  try {
    const id = String(req.params.id);
    const existing = await db.select().from(restaurants).where(eq(restaurants.id, id));
    if (existing.length === 0) {
      res.status(404).json({ error: 'Restaurant not found.' });
      return;
    }
    const [updated] = await db
      .update(restaurants)
      .set({
        ...parsed.data,
        ...(parsed.data.primaryPhone ? { primaryPhone: sanitizePhone(parsed.data.primaryPhone) } : {}),
        updatedAt: new Date(),
      })
      .where(eq(restaurants.id, id))
      .returning();

    await writeAuditLog({
      actor: req.appUser,
      action: 'RESTAURANT_UPDATED',
      entityType: 'restaurant',
      entityId: id,
      previousValue: existing[0],
      newValue: updated,
    });

    res.json({ restaurant: updated });
  } catch (error) {
    console.error('Update restaurant failed:', error);
    res.status(500).json({ error: 'Unable to update restaurant.' });
  }
});

adminRouter.post('/admin/restaurants/:id/contacts', requireSuperAdmin, async (req: AuthRequest, res) => {
  const schema = z.object({
    contactName: z.string().trim().min(2).max(120),
    role: z.string().max(80).default('Kitchen Manager'),
    phone: z.string().trim().min(8).max(24),
    isVerified: z.boolean().default(true),
    isPrimary: z.boolean().default(false),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide contact name and phone number.' });
    return;
  }

  try {
    const [created] = await db
      .insert(restaurantContacts)
      .values({
        restaurantId: String(req.params.id),
        contactName: parsed.data.contactName,
        role: parsed.data.role,
        phone: sanitizePhone(parsed.data.phone),
        isVerified: parsed.data.isVerified,
        isPrimary: parsed.data.isPrimary,
      })
      .returning();

    await writeAuditLog({
      actor: req.appUser,
      action: 'RESTAURANT_CONTACT_ADDED',
      entityType: 'restaurant_contact',
      entityId: created.id,
      newValue: created,
    });
    res.status(201).json({ contact: created });
  } catch (error) {
    console.error('Add restaurant contact failed:', error);
    res.status(500).json({ error: 'Unable to save restaurant contact.' });
  }
});

adminRouter.patch('/admin/restaurants/:id/contacts/:contactId', requireSuperAdmin, async (req: AuthRequest, res) => {
  const schema = z.object({
    contactName: z.string().trim().min(2).max(120).optional(),
    role: z.string().max(80).optional(),
    phone: z.string().trim().min(8).max(24).optional(),
    isVerified: z.boolean().optional(),
    isPrimary: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid contact update fields.' });
    return;
  }

  try {
    const contactId = String(req.params.contactId);
    const existing = await db
      .select()
      .from(restaurantContacts)
      .where(eq(restaurantContacts.id, contactId));
    if (existing.length === 0) {
      res.status(404).json({ error: 'Contact not found.' });
      return;
    }
    const [updated] = await db
      .update(restaurantContacts)
      .set({
        ...parsed.data,
        ...(parsed.data.phone ? { phone: sanitizePhone(parsed.data.phone) } : {}),
      })
      .where(eq(restaurantContacts.id, contactId))
      .returning();

    await writeAuditLog({
      actor: req.appUser,
      action: 'RESTAURANT_CONTACT_UPDATED',
      entityType: 'restaurant_contact',
      entityId: contactId,
      previousValue: existing[0],
      newValue: updated,
    });
    res.json({ contact: updated });
  } catch (error) {
    console.error('Update restaurant contact failed:', error);
    res.status(500).json({ error: 'Unable to update restaurant contact.' });
  }
});

// --- Menu Products ---
adminRouter.get('/admin/products', requireOpsAccess, async (req: AuthRequest, res) => {
  try {
    const showDemo = canSeeDemoData(req.appUser);
    const today = getTodayKigali();
    const [rawProds, rawRests, avails] = await Promise.all([
      db.select().from(products).orderBy(asc(products.name)),
      db.select().from(restaurants),
      db.select().from(productAvailability).where(eq(productAvailability.availableDate, today)),
    ]);
    const prods = rawProds.filter((p) => showDemo || !p.isDemo);
    const rests = rawRests.filter((r) => showDemo || !r.isDemo);
    const restMap = new Map(rests.map((r) => [r.id, r.name]));
    const avMap = new Map(avails.map((a) => [a.productId, a]));

    res.json({
      products: prods.map((p) => ({
        ...p,
        restaurantName: restMap.get(p.restaurantId) ?? '',
        isAvailableToday: avMap.get(p.id)?.isAvailable ?? true,
        remainingQtyToday: avMap.get(p.id)?.remainingQty ?? p.maxDailyQty,
        unavailableReason: avMap.get(p.id)?.unavailableReason ?? '',
      })),
    });
  } catch (error) {
    console.error('List products failed:', error);
    res.status(500).json({ error: 'Unable to load menu products.' });
  }
});

const productSchema = z.object({
  restaurantId: z.string().uuid(),
  name: z.string().trim().min(2).max(140),
  description: z.string().max(400).default(''),
  category: z.enum(['meal', 'wrap', 'drink', 'side']).default('meal'),
  imageUrl: z.string().max(500).default(''),
  priceRwf: z.number().int().min(100),
  costRwf: z.number().int().min(0),
  packagingCostRwf: z.number().int().min(0).default(300),
  maxDailyQty: z.number().int().min(1).default(50),
  prepMinutes: z.number().int().min(5).max(300).default(30),
  isDailySpecial: z.boolean().default(false),
  requiresRefrigeration: z.boolean().default(false),
  isActive: z.boolean().default(true),
  isAvailableToday: z.boolean().optional(),
  unavailableReason: z.string().max(250).optional(),
});

adminRouter.post('/admin/products', requireSuperAdmin, async (req: AuthRequest, res) => {
  const parsed = productSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid menu product details.' });
    return;
  }

  try {
    const today = getTodayKigali();
    const { isAvailableToday, unavailableReason, ...data } = parsed.data;
    const [created] = await db
      .insert(products)
      .values({ ...data, isDemo: false })
      .returning();

    await db.insert(productAvailability).values({
      productId: created.id,
      availableDate: today,
      remainingQty: created.maxDailyQty,
      isAvailable: isAvailableToday ?? true,
      unavailableReason: unavailableReason ?? '',
    });

    await writeAuditLog({
      actor: req.appUser,
      action: 'PRODUCT_CREATED',
      entityType: 'product',
      entityId: created.id,
      newValue: created,
    });

    res.status(201).json({ product: created });
  } catch (error) {
    console.error('Create product failed:', error);
    res.status(500).json({ error: 'Unable to create menu product.' });
  }
});

adminRouter.patch('/admin/products/:id', requireOpsAccess, async (req: AuthRequest, res) => {
  const isOwner = Boolean(req.appUser?.isOwner || req.appUser?.roles.includes('super_admin'));
  const parsed = productSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid menu product update.' });
    return;
  }

  // Supervisors may update kitchen prepMinutes & daily availability; full catalog edits remain owner-only.
  if (!isOwner) {
    const allowedKeys = new Set(['prepMinutes', 'isAvailableToday', 'unavailableReason']);
    const submittedKeys = Object.keys(parsed.data);
    if (submittedKeys.some((k) => !allowedKeys.has(k))) {
      res.status(403).json({ error: 'Supervisors can only update preparation time and daily availability.' });
      return;
    }
  }

  try {
    const id = String(req.params.id);
    const today = getTodayKigali();
    const existing = await db.select().from(products).where(eq(products.id, id));
    if (existing.length === 0) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }

    const { isAvailableToday, unavailableReason, ...productUpdates } = parsed.data;
    const [updated] =
      Object.keys(productUpdates).length > 0
        ? await db
            .update(products)
            .set({ ...productUpdates, updatedAt: new Date() })
            .where(eq(products.id, id))
            .returning()
        : existing;

    if (isAvailableToday !== undefined || unavailableReason !== undefined) {
      const avExisting = await db
        .select()
        .from(productAvailability)
        .where(eq(productAvailability.productId, id));
      if (avExisting.length > 0) {
        await db
          .update(productAvailability)
          .set({
            ...(isAvailableToday !== undefined ? { isAvailable: isAvailableToday } : {}),
            ...(unavailableReason !== undefined ? { unavailableReason } : {}),
            updatedAt: new Date(),
          })
          .where(eq(productAvailability.id, avExisting[0].id));
      } else {
        await db.insert(productAvailability).values({
          productId: id,
          availableDate: today,
          remainingQty: updated.maxDailyQty,
          isAvailable: isAvailableToday ?? true,
          unavailableReason: unavailableReason ?? '',
        });
      }
    }

    await writeAuditLog({
      actor: req.appUser,
      action: 'PRODUCT_UPDATED',
      entityType: 'product',
      entityId: id,
      previousValue: existing[0],
      newValue: { ...updated, isAvailableToday, unavailableReason },
    });

    res.json({ product: updated });
  } catch (error) {
    console.error('Update product failed:', error);
    res.status(500).json({ error: 'Unable to update product.' });
  }
});

// --- Employees ---
adminRouter.get('/admin/employees', requireOpsAccess, async (req: AuthRequest, res) => {
  try {
    const showDemo = canSeeDemoData(req.appUser);
    const [rawEmps, rawOrders, rawLocs] = await Promise.all([
      db.select().from(employees).orderBy(desc(employees.createdAt)),
      db.select().from(orders),
      db.select().from(locations),
    ]);
    const emps = rawEmps.filter((e) => showDemo || !e.isDemo);
    const allOrders = rawOrders.filter((o) => showDemo || !o.isDemo);
    const allLocs = rawLocs.filter((l) => showDemo || !l.isDemo);
    const locMap = new Map(allLocs.map((l) => [l.id, l.name]));

    res.json({
      employees: emps.map((e) => {
        const empOrders = allOrders.filter((o) => o.employeeId === e.id);
        return {
          ...e,
          defaultLocationName: e.defaultLocationId ? locMap.get(e.defaultLocationId) ?? '' : '',
          orderCount: empOrders.length,
          totalSpentRwf: empOrders
            .filter((o) => o.paymentStatus === 'Paid')
            .reduce((s, o) => s + o.totalAmountRwf, 0),
          lastOrderAt: empOrders[0]?.createdAt ?? null,
        };
      }),
    });
  } catch (error) {
    console.error('List employees failed:', error);
    res.status(500).json({ error: 'Unable to load employees.' });
  }
});

adminRouter.patch('/admin/employees/:id', requireSuperAdmin, async (req: AuthRequest, res) => {
  const schema = z.object({
    fullName: z.string().trim().min(2).max(120).optional(),
    phone: z.string().trim().min(8).max(24).optional(),
    isActive: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid employee update.' });
    return;
  }

  try {
    const id = String(req.params.id);
    const existing = await db.select().from(employees).where(eq(employees.id, id));
    if (existing.length === 0) {
      res.status(404).json({ error: 'Employee not found.' });
      return;
    }
    const [updated] = await db
      .update(employees)
      .set({
        ...parsed.data,
        ...(parsed.data.phone ? { phone: sanitizePhone(parsed.data.phone) } : {}),
        updatedAt: new Date(),
      })
      .where(eq(employees.id, id))
      .returning();

    await writeAuditLog({
      actor: req.appUser,
      action: 'EMPLOYEE_UPDATED',
      entityType: 'employee',
      entityId: id,
      previousValue: existing[0],
      newValue: updated,
    });
    res.json({ employee: updated });
  } catch (error) {
    console.error('Update employee failed:', error);
    res.status(500).json({ error: 'Unable to update employee.' });
  }
});

// --- Supervisors & Team Roles (Owner-only; strictly blocks granting super_admin) ---
adminRouter.get('/admin/users-roles', requireSuperAdmin, async (_req, res) => {
  try {
    const [allUsers, allRoles, allLocs, allRests] = await Promise.all([
      db.select().from(users).orderBy(desc(users.createdAt)),
      db.select().from(userRoles),
      db.select().from(locations),
      db.select().from(restaurants),
    ]);
    res.json({
      users: allUsers.map((u) => ({
        ...u,
        isOwnerAccount: isOwnerEmail(u.email),
        roles: allRoles.filter((r) => r.userId === u.id),
      })),
      locations: allLocs.map((l) => ({ id: l.id, name: l.name })),
      restaurants: allRests.map((r) => ({ id: r.id, name: r.name })),
    });
  } catch (error) {
    console.error('List roles failed:', error);
    res.status(500).json({ error: 'Unable to load supervisors and roles.' });
  }
});

adminRouter.post('/admin/users-roles', requireSuperAdmin, async (req: AuthRequest, res) => {
  const schema = z.object({
    email: z.string().trim().email(),
    fullName: z.string().trim().min(2).max(120),
    role: z.enum(['supervisor', 'restaurant_partner', 'delivery_staff', 'employee']),
    assignedLocationIds: z.array(z.string().uuid()).default([]),
    assignedRestaurantIds: z.array(z.string().uuid()).default([]),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Provide valid email, name, and operational role. Owner role cannot be assigned.',
    });
    return;
  }

  try {
    const cleanEmail = normalizeEmail(parsed.data.email);
    if (isOwnerEmail(cleanEmail)) {
      res.status(400).json({ error: 'The owner account already holds exclusive Super Admin access.' });
      return;
    }

    const existingUsers = await db.select().from(users).where(eq(users.email, cleanEmail));
    let userId: string;
    if (existingUsers.length > 0) {
      userId = existingUsers[0].id;
    } else {
      const [createdUser] = await db
        .insert(users)
        .values({
          uid: `pending:${cleanEmail}`,
          email: cleanEmail,
          fullName: parsed.data.fullName,
          isActive: true,
        })
        .returning();
      userId = createdUser.id;
    }

    const [createdRole] = await db
      .insert(userRoles)
      .values({
        userId,
        role: parsed.data.role,
        assignedLocationIds: parsed.data.assignedLocationIds,
        assignedRestaurantIds: parsed.data.assignedRestaurantIds,
        assignedByEmail: req.appUser?.email ?? '',
        isActive: true,
      })
      .returning();

    await writeAuditLog({
      actor: req.appUser,
      action: 'ROLE_ASSIGNED',
      entityType: 'user_role',
      entityId: createdRole.id,
      newValue: { email: cleanEmail, role: parsed.data.role },
    });

    res.status(201).json({ role: createdRole });
  } catch (error) {
    console.error('Assign role failed:', error);
    res.status(500).json({ error: 'Unable to assign operational role.' });
  }
});

adminRouter.patch('/admin/users-roles/:id', requireSuperAdmin, async (req: AuthRequest, res) => {
  const schema = z.object({
    role: z.enum(['supervisor', 'restaurant_partner', 'delivery_staff', 'employee']).optional(),
    isActive: z.boolean().optional(),
    assignedLocationIds: z.array(z.string().uuid()).optional(),
    assignedRestaurantIds: z.array(z.string().uuid()).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid role update. Owner role cannot be assigned.' });
    return;
  }

  try {
    const id = String(req.params.id);
    const existing = await db.select().from(userRoles).where(eq(userRoles.id, id));
    if (existing.length === 0) {
      res.status(404).json({ error: 'Role assignment not found.' });
      return;
    }
    if (existing[0].role === 'super_admin') {
      res.status(403).json({ error: 'Cannot modify owner Super Admin privileges.' });
      return;
    }
    const [updated] = await db
      .update(userRoles)
      .set({
        ...parsed.data,
        assignedByEmail: req.appUser?.email ?? '',
        updatedAt: new Date(),
      })
      .where(eq(userRoles.id, id))
      .returning();

    await writeAuditLog({
      actor: req.appUser,
      action: 'ROLE_UPDATED',
      entityType: 'user_role',
      entityId: id,
      previousValue: existing[0],
      newValue: updated,
    });
    res.json({ role: updated });
  } catch (error) {
    console.error('Update role failed:', error);
    res.status(500).json({ error: 'Unable to update role.' });
  }
});

// --- System Settings, Locations, Shifts ---
adminRouter.get('/admin/settings', requireOpsAccess, async (req: AuthRequest, res) => {
  try {
    const showDemo = canSeeDemoData(req.appUser);
    const [settings, rawLocs, rawShiftRows] = await Promise.all([
      db.select().from(systemSettings),
      db.select().from(locations).orderBy(asc(locations.name)),
      db.select().from(shifts).orderBy(asc(shifts.sortOrder)),
    ]);
    const locs = rawLocs.filter((l) => showDemo || !l.isDemo);
    const shiftRows = rawShiftRows.filter((s) => showDemo || !s.isDemo);
    res.json({ settings, locations: locs, shifts: shiftRows });
  } catch (error) {
    console.error('Load settings failed:', error);
    res.status(500).json({ error: 'Unable to load settings.' });
  }
});

adminRouter.put('/admin/settings/:key', requireOpsAccess, async (req: AuthRequest, res) => {
  try {
    const key = String(req.params.key);
    const isOwner = Boolean(req.appUser?.isOwner || req.appUser?.roles.includes('super_admin'));
    if (!isOwner && key !== 'gmail_team_settings') {
      res.status(403).json({ error: 'Only the owner Super Admin can change system settings.' });
      return;
    }
    const value = req.body.settingValue;
    if (value === undefined) {
      res.status(400).json({ error: 'settingValue is required.' });
      return;
    }
    const existing = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.settingKey, key));

    const [updated] = await db
      .insert(systemSettings)
      .values({
        settingKey: key,
        settingValue: value,
        updatedByEmail: req.appUser?.email ?? '',
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: systemSettings.settingKey,
        set: {
          settingValue: value,
          updatedByEmail: req.appUser?.email ?? '',
          updatedAt: new Date(),
        },
      })
      .returning();

    await writeAuditLog({
      actor: req.appUser,
      action: 'SETTING_UPDATED',
      entityType: 'system_setting',
      entityId: key,
      previousValue: existing[0]?.settingValue ?? null,
      newValue: value,
    });

    res.json({ setting: updated });
  } catch (error) {
    console.error('Update setting failed:', error);
    res.status(500).json({ error: 'Unable to update setting.' });
  }
});

adminRouter.post('/admin/locations', requireSuperAdmin, async (req: AuthRequest, res) => {
  const schema = z.object({
    name: z.string().trim().min(2).max(120),
    organizationName: z.string().trim().min(2).max(120).default('CCI Rwanda'),
    address: z.string().max(250).default(''),
    approvedStorageNotes: z.string().max(500).default(''),
    allowsUnattendedPerishables: z.boolean().default(false),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide location name and organization.' });
    return;
  }

  try {
    const code = parsed.data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const [created] = await db
      .insert(locations)
      .values({ ...parsed.data, code, isActive: true, isDemo: false })
      .returning();
    await writeAuditLog({
      actor: req.appUser,
      action: 'LOCATION_CREATED',
      entityType: 'location',
      entityId: created.id,
      newValue: created,
    });
    res.status(201).json({ location: created });
  } catch (error) {
    console.error('Create location failed:', error);
    res.status(500).json({ error: 'Unable to create location.' });
  }
});

adminRouter.patch('/admin/locations/:id', requireSuperAdmin, async (req: AuthRequest, res) => {
  const schema = z.object({
    name: z.string().trim().min(2).max(120).optional(),
    organizationName: z.string().trim().min(2).max(120).optional(),
    address: z.string().max(250).optional(),
    approvedStorageNotes: z.string().max(500).optional(),
    allowsUnattendedPerishables: z.boolean().optional(),
    isActive: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid location update.' });
    return;
  }

  try {
    const id = String(req.params.id);
    const [updated] = await db
      .update(locations)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(locations.id, id))
      .returning();
    await writeAuditLog({
      actor: req.appUser,
      action: 'LOCATION_UPDATED',
      entityType: 'location',
      entityId: id,
      newValue: updated,
    });
    res.json({ location: updated });
  } catch (error) {
    console.error('Update location failed:', error);
    res.status(500).json({ error: 'Unable to update location.' });
  }
});

adminRouter.patch('/admin/shifts/:id', requireSuperAdmin, async (req: AuthRequest, res) => {
  const schema = z.object({
    label: z.string().min(3).max(80).optional(),
    targetArrivalTime: z.string().min(3).max(30).optional(),
    orderCutoffMinutes: z.number().int().min(15).max(360).optional(),
    isActive: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid shift update.' });
    return;
  }

  try {
    const id = String(req.params.id);
    const [updated] = await db
      .update(shifts)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(shifts.id, id))
      .returning();
    await writeAuditLog({
      actor: req.appUser,
      action: 'SHIFT_UPDATED',
      entityType: 'shift',
      entityId: id,
      newValue: updated,
    });
    res.json({ shift: updated });
  } catch (error) {
    console.error('Update shift failed:', error);
    res.status(500).json({ error: 'Unable to update shift.' });
  }
});

// --- Audit Logs ---
adminRouter.get('/admin/audit-logs', requireSuperAdmin, async (_req, res) => {
  try {
    const logs = await db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.createdAt))
      .limit(200);
    res.json({ auditLogs: logs });
  } catch (error) {
    console.error('Load audit logs failed:', error);
    res.status(500).json({ error: 'Unable to load audit logs.' });
  }
});

// --- CSV Financial Export ---
adminRouter.get('/admin/finance/export', requireOpsAccess, async (req: AuthRequest, res) => {
  try {
    const showDemo = canSeeDemoData(req.appUser);
    const [rawOrders, allLocs, allShifts, allRests] = await Promise.all([
      db.select().from(orders).orderBy(desc(orders.createdAt)),
      db.select().from(locations),
      db.select().from(shifts),
      db.select().from(restaurants),
    ]);
    const allOrders = rawOrders.filter((o) => showDemo || !o.isDemo);
    const locMap = new Map(allLocs.map((l) => [l.id, l.name]));
    const shiftMap = new Map(allShifts.map((s) => [s.id, s.label]));
    const restMap = new Map(allRests.map((r) => [r.id, r.name]));

    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = [
      'Order Number',
      'Date',
      'Site',
      'Shift',
      'Restaurant',
      'Order Status',
      'Payment Status',
      'Revenue RWF',
      'Food Cost RWF',
      'Packaging Cost RWF',
      'Delivery Cost RWF',
      'Gross Contribution RWF',
      'Demo Record',
    ];
    const rows = allOrders.map((o) => {
      const contrib = o.totalAmountRwf - o.foodCostRwf - o.packagingCostRwf - o.deliveryCostRwf;
      return [
        o.orderNumber,
        o.expectedDate,
        locMap.get(o.locationId) ?? '',
        (o.shiftId ? shiftMap.get(o.shiftId) : null) ?? o.shiftStartTime ?? '',
        restMap.get(o.primaryRestaurantId) ?? '',
        o.orderStatus,
        o.paymentStatus,
        o.totalAmountRwf,
        o.foodCostRwf,
        o.packagingCostRwf,
        o.deliveryCostRwf,
        contrib,
        o.isDemo ? 'YES' : 'NO',
      ]
        .map(esc)
        .join(',');
    });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="rck-finance-report-${getTodayKigali()}.csv"`);
    res.send([header.map(esc).join(','), ...rows].join('\n'));
  } catch (error) {
    console.error('Export CSV failed:', error);
    res.status(500).json({ error: 'Unable to export report.' });
  }
});

// --- Demo Data Management ---
adminRouter.post('/admin/demo/clear', requireSuperAdmin, async (req: AuthRequest, res) => {
  try {
    await clearDemoTransactionalData(req.appUser?.email ?? 'owner');
    res.json({ success: true, message: 'Demonstration orders, batches, deliveries, alerts, and employees removed.' });
  } catch (error) {
    console.error('Clear demo data failed:', error);
    res.status(500).json({ error: 'Unable to clear demonstration data.' });
  }
});

adminRouter.post('/admin/demo/seed', requireSuperAdmin, async (_req, res) => {
  try {
    const result = await seedDemoDataIfNeeded();
    res.json(result);
  } catch (error) {
    console.error('Seed demo data failed:', error);
    res.status(500).json({ error: 'Unable to seed demonstration data.' });
  }
});

// --- Owner-Only Delete Endpoints (with clean FK safety checks & audit logs) ---
adminRouter.delete('/admin/restaurants/:id', requireSuperAdmin, async (req: AuthRequest, res) => {
  try {
    const id = String(req.params.id);
    const existing = await db.select().from(restaurants).where(eq(restaurants.id, id));
    if (existing.length === 0) {
      res.status(404).json({ error: 'Restaurant not found.' });
      return;
    }
    const [refOrders, refItems, refBatches] = await Promise.all([
      db.select({ id: orders.id }).from(orders).where(eq(orders.primaryRestaurantId, id)).limit(1),
      db.select({ id: orderItems.id }).from(orderItems).where(eq(orderItems.restaurantId, id)).limit(1),
      db.select({ id: productionBatches.id }).from(productionBatches).where(eq(productionBatches.restaurantId, id)).limit(1),
    ]);
    if (refOrders.length > 0 || refItems.length > 0 || refBatches.length > 0) {
      res.status(409).json({
        error: 'Cannot delete a restaurant referenced by existing orders or batches. Deactivate it or remove linked orders first.',
      });
      return;
    }
    // Clear backup pointers targeting this restaurant before deleting
    await db
      .update(restaurants)
      .set({ backupRestaurantId: null, updatedAt: new Date() })
      .where(eq(restaurants.backupRestaurantId, id));

    await db.delete(restaurants).where(eq(restaurants.id, id));
    await writeAuditLog({
      actor: req.appUser,
      action: 'RESTAURANT_DELETED',
      entityType: 'restaurant',
      entityId: id,
      previousValue: { name: existing[0].name, primaryPhone: existing[0].primaryPhone },
    });
    res.json({ success: true, deletedId: id });
  } catch (error) {
    console.error('Delete restaurant failed:', error);
    res.status(500).json({ error: 'Unable to delete restaurant.' });
  }
});

adminRouter.delete('/admin/restaurants/:id/contacts/:contactId', requireSuperAdmin, async (req: AuthRequest, res) => {
  try {
    const contactId = String(req.params.contactId);
    const existing = await db
      .select()
      .from(restaurantContacts)
      .where(eq(restaurantContacts.id, contactId));
    if (existing.length === 0) {
      res.status(404).json({ error: 'Contact not found.' });
      return;
    }
    await db.delete(restaurantContacts).where(eq(restaurantContacts.id, contactId));
    await writeAuditLog({
      actor: req.appUser,
      action: 'RESTAURANT_CONTACT_DELETED',
      entityType: 'restaurant_contact',
      entityId: contactId,
      previousValue: existing[0],
    });
    res.json({ success: true, deletedId: contactId });
  } catch (error) {
    console.error('Delete contact failed:', error);
    res.status(500).json({ error: 'Unable to delete restaurant contact.' });
  }
});

adminRouter.delete('/admin/products/:id', requireSuperAdmin, async (req: AuthRequest, res) => {
  try {
    const id = String(req.params.id);
    const existing = await db.select().from(products).where(eq(products.id, id));
    if (existing.length === 0) {
      res.status(404).json({ error: 'Menu product not found.' });
      return;
    }
    const [refItems, refBatchItems] = await Promise.all([
      db.select({ id: orderItems.id }).from(orderItems).where(eq(orderItems.productId, id)).limit(1),
      db.select({ id: productionBatchItems.id }).from(productionBatchItems).where(eq(productionBatchItems.productId, id)).limit(1),
    ]);
    if (refItems.length > 0 || refBatchItems.length > 0) {
      res.status(409).json({
        error: 'Cannot delete a product already used in orders or batches. Mark it unavailable instead.',
      });
      return;
    }
    await db.delete(products).where(eq(products.id, id));
    await writeAuditLog({
      actor: req.appUser,
      action: 'PRODUCT_DELETED',
      entityType: 'product',
      entityId: id,
      previousValue: { name: existing[0].name, priceRwf: existing[0].priceRwf },
    });
    res.json({ success: true, deletedId: id });
  } catch (error) {
    console.error('Delete product failed:', error);
    res.status(500).json({ error: 'Unable to delete product.' });
  }
});

adminRouter.delete('/admin/employees/:id', requireSuperAdmin, async (req: AuthRequest, res) => {
  try {
    const id = String(req.params.id);
    const existing = await db.select().from(employees).where(eq(employees.id, id));
    if (existing.length === 0) {
      res.status(404).json({ error: 'Employee not found.' });
      return;
    }
    const refOrders = await db
      .select({ id: orders.id })
      .from(orders)
      .where(eq(orders.employeeId, id))
      .limit(1);
    if (refOrders.length > 0) {
      res.status(409).json({
        error: 'Cannot delete an employee who has existing order history. Deactivate or clear their orders first.',
      });
      return;
    }
    await db.delete(employees).where(eq(employees.id, id));
    await writeAuditLog({
      actor: req.appUser,
      action: 'EMPLOYEE_DELETED',
      entityType: 'employee',
      entityId: id,
      previousValue: { fullName: existing[0].fullName, phone: existing[0].phone },
    });
    res.json({ success: true, deletedId: id });
  } catch (error) {
    console.error('Delete employee failed:', error);
    res.status(500).json({ error: 'Unable to delete employee.' });
  }
});

adminRouter.delete('/admin/users-roles/:id', requireSuperAdmin, async (req: AuthRequest, res) => {
  try {
    const id = String(req.params.id);
    const existing = await db.select().from(userRoles).where(eq(userRoles.id, id));
    if (existing.length === 0) {
      res.status(404).json({ error: 'Role assignment not found.' });
      return;
    }
    if (existing[0].role === 'super_admin') {
      res.status(403).json({ error: 'Cannot remove owner Super Admin privileges.' });
      return;
    }
    await db.delete(userRoles).where(eq(userRoles.id, id));
    await writeAuditLog({
      actor: req.appUser,
      action: 'ROLE_DELETED',
      entityType: 'user_role',
      entityId: id,
      previousValue: existing[0],
    });
    res.json({ success: true, deletedId: id });
  } catch (error) {
    console.error('Delete role failed:', error);
    res.status(500).json({ error: 'Unable to remove role assignment.' });
  }
});

adminRouter.delete('/admin/locations/:id', requireSuperAdmin, async (req: AuthRequest, res) => {
  try {
    const id = String(req.params.id);
    const existing = await db.select().from(locations).where(eq(locations.id, id));
    if (existing.length === 0) {
      res.status(404).json({ error: 'Location not found.' });
      return;
    }
    const [refOrders, refBatches, refDeliv, refStorage] = await Promise.all([
      db.select({ id: orders.id }).from(orders).where(eq(orders.locationId, id)).limit(1),
      db.select({ id: productionBatches.id }).from(productionBatches).where(eq(productionBatches.locationId, id)).limit(1),
      db.select({ id: deliveryBatches.id }).from(deliveryBatches).where(eq(deliveryBatches.locationId, id)).limit(1),
      db.select({ id: storageRecords.id }).from(storageRecords).where(eq(storageRecords.locationId, id)).limit(1),
    ]);
    if (refOrders.length > 0 || refBatches.length > 0 || refDeliv.length > 0 || refStorage.length > 0) {
      res.status(409).json({
        error: 'Cannot delete a site linked to orders, batches, or deliveries. Remove linked records first.',
      });
      return;
    }
    await db.delete(locations).where(eq(locations.id, id));
    await writeAuditLog({
      actor: req.appUser,
      action: 'LOCATION_DELETED',
      entityType: 'location',
      entityId: id,
      previousValue: { name: existing[0].name, organizationName: existing[0].organizationName },
    });
    res.json({ success: true, deletedId: id });
  } catch (error) {
    console.error('Delete location failed:', error);
    res.status(500).json({ error: 'Unable to delete location.' });
  }
});

adminRouter.delete('/admin/shifts/:id', requireSuperAdmin, async (req: AuthRequest, res) => {
  try {
    const id = String(req.params.id);
    const existing = await db.select().from(shifts).where(eq(shifts.id, id));
    if (existing.length === 0) {
      res.status(404).json({ error: 'Shift not found.' });
      return;
    }
    const [refOrders, refBatches, refDeliv] = await Promise.all([
      db.select({ id: orders.id }).from(orders).where(eq(orders.shiftId, id)).limit(1),
      db.select({ id: productionBatches.id }).from(productionBatches).where(eq(productionBatches.shiftId, id)).limit(1),
      db.select({ id: deliveryBatches.id }).from(deliveryBatches).where(eq(deliveryBatches.shiftId, id)).limit(1),
    ]);
    if (refOrders.length > 0 || refBatches.length > 0 || refDeliv.length > 0) {
      res.status(409).json({
        error: 'Cannot delete a shift linked to existing orders, batches, or deliveries.',
      });
      return;
    }
    await db.delete(shifts).where(eq(shifts.id, id));
    await writeAuditLog({
      actor: req.appUser,
      action: 'SHIFT_DELETED',
      entityType: 'shift',
      entityId: id,
      previousValue: { label: existing[0].label },
    });
    res.json({ success: true, deletedId: id });
  } catch (error) {
    console.error('Delete shift failed:', error);
    res.status(500).json({ error: 'Unable to delete shift.' });
  }
});
