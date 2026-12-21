import { Router } from 'express';
import { eq, and, inArray, asc, desc } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  locations,
  shifts,
  restaurants,
  products,
  productAvailability,
  employees,
  orders,
  orderItems,
  payments,
  storageRecords,
  notifications,
  systemSettings,
} from '../db/schema.ts';
import {
  getTodayKigali,
  generateSafeLookupCode,
  sanitizePhone,
  normalizePhoneForMatch,
  computeOrderTiming,
} from './constants.ts';
import { createNotification } from './audit.ts';
import { optionalAuth, canSeeDemoData, type AuthRequest } from '../middleware/auth.ts';

export const publicRouter = Router();

publicRouter.use(optionalAuth);

const createOrderSchema = z.object({
  employeeName: z.string().trim().min(2).max(120),
  employeePhone: z.string().trim().min(8).max(24),
  customerEmail: z.string().trim().email().max(160).optional().or(z.literal('')),
  locationId: z.string().uuid(),
  shiftId: z.string().uuid().optional().nullable(),
  expectedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  shiftStartTime: z.string().trim().min(4).max(16).optional(),
  fulfillmentMethod: z
    .enum(['direct_handover', 'approved_storage', 'main_floor_cabinets'])
    .default('direct_handover'),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        quantity: z.number().int().min(1).max(25),
      }),
    )
    .min(1)
    .max(20),
});

const lookupOrderSchema = z.object({
  orderNumber: z.string().trim().min(3).max(40),
  verification: z.string().trim().min(4).max(40), // phone number OR 6-char lookup code
});

const submitPaymentSchema = z.object({
  orderNumber: z.string().trim().min(3).max(40),
  verification: z.string().trim().min(4).max(40),
  method: z.enum(['mtn_momo', 'airtel_money', 'bank_transfer']).default('mtn_momo'),
  referenceCode: z.string().trim().min(3).max(80),
  payerPhone: z.string().trim().min(8).max(24),
});

publicRouter.get('/catalog', async (req: AuthRequest, res) => {
  try {
    const showDemo = canSeeDemoData(req.appUser);
    const today = getTodayKigali();
    const [rawLocations, rawShifts, rawRestaurants, rawProducts, availabilityRows, settingsRows] =
      await Promise.all([
        db.select().from(locations).where(eq(locations.isActive, true)).orderBy(asc(locations.name)),
        db.select().from(shifts).where(eq(shifts.isActive, true)).orderBy(asc(shifts.sortOrder)),
        db
          .select({
            id: restaurants.id,
            code: restaurants.code,
            name: restaurants.name,
            zone: restaurants.zone,
            operatingHours: restaurants.operatingHours,
            prepLeadMinutes: restaurants.prepLeadMinutes,
            isDemo: restaurants.isDemo,
          })
          .from(restaurants)
          .where(eq(restaurants.isActive, true))
          .orderBy(asc(restaurants.name)),
        db
          .select({
            id: products.id,
            restaurantId: products.restaurantId,
            name: products.name,
            description: products.description,
            category: products.category,
            imageUrl: products.imageUrl,
            priceRwf: products.priceRwf,
            maxDailyQty: products.maxDailyQty,
            prepMinutes: products.prepMinutes,
            isDailySpecial: products.isDailySpecial,
            requiresRefrigeration: products.requiresRefrigeration,
            isDemo: products.isDemo,
          })
          .from(products)
          .where(eq(products.isActive, true))
          .orderBy(desc(products.isDailySpecial), asc(products.name)),
        db.select().from(productAvailability).where(eq(productAvailability.availableDate, today)),
        db.select().from(systemSettings),
      ]);

    const activeLocations = rawLocations.filter((l) => showDemo || !l.isDemo);
    const activeShifts = rawShifts.filter((s) => showDemo || !s.isDemo);
    const activeRestaurants = rawRestaurants
      .filter((r) => showDemo || !r.isDemo)
      .map(({ isDemo: _isDemo, ...rest }) => rest);
    const activeProducts = rawProducts
      .filter((p) => showDemo || !p.isDemo)
      .map(({ isDemo: _isDemo, ...prod }) => prod);

    const availMap = new Map(availabilityRows.map((a) => [a.productId, a]));
    const restMap = new Map(activeRestaurants.map((r) => [r.id, r]));

    const catalogProducts = activeProducts
      .filter((p) => restMap.has(p.restaurantId))
      .map((p) => {
        const av = availMap.get(p.id);
        return {
          ...p,
          restaurantName: restMap.get(p.restaurantId)?.name ?? '',
          restaurantZone: restMap.get(p.restaurantId)?.zone ?? '',
          isAvailable: av ? av.isAvailable && av.remainingQty > 0 : true,
          remainingQty: av ? av.remainingQty : p.maxDailyQty,
          unavailableReason: av?.unavailableReason ?? '',
        };
      });

    const settingsMap = new Map(settingsRows.map((s) => [s.settingKey, s.settingValue]));

    res.json({
      serviceDate: today,
      locations: activeLocations.map((l) => ({
        id: l.id,
        code: l.code,
        name: l.name,
        organizationName: l.organizationName,
        address: l.address,
        approvedStorageNotes: l.approvedStorageNotes,
        allowsUnattendedPerishables: l.allowsUnattendedPerishables,
      })),
      shifts: activeShifts.map((s) => ({
        id: s.id,
        code: s.code,
        label: s.label,
        startTime: s.startTime,
        endTime: s.endTime,
        targetArrivalTime: s.targetArrivalTime,
        orderCutoffMinutes: s.orderCutoffMinutes,
      })),
      restaurants: activeRestaurants,
      products: catalogProducts,
      paymentInstructions: settingsMap.get('payment_instructions') ?? null,
      platformInfo: settingsMap.get('platform_info') ?? null,
      operationalRules: settingsMap.get('operational_rules') ?? null,
    });
  } catch (error) {
    console.error('Failed to load catalog:', error);
    res.status(500).json({ error: 'Unable to load menu right now. Please try again.' });
  }
});

publicRouter.post('/orders', async (req: AuthRequest, res) => {
  const parsed = createOrderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Please check your order details and try again.',
      details: parsed.error.flatten(),
    });
    return;
  }

  try {
    const showDemo = canSeeDemoData(req.appUser);
    const today = getTodayKigali();
    const {
      employeeName,
      customerEmail,
      locationId,
      shiftId,
      expectedDate: reqExpectedDate,
      shiftStartTime: reqShiftStartTime,
      fulfillmentMethod,
      items,
    } = parsed.data;
    const cleanPhone = sanitizePhone(parsed.data.employeePhone);
    const orderDate = reqExpectedDate || today;

    const [locRows, shiftRows] = await Promise.all([
      db.select().from(locations).where(and(eq(locations.id, locationId), eq(locations.isActive, true))),
      shiftId
        ? db.select().from(shifts).where(and(eq(shifts.id, shiftId), eq(shifts.isActive, true)))
        : db.select().from(shifts).where(eq(shifts.isActive, true)).orderBy(asc(shifts.sortOrder)).limit(1),
    ]);

    if (locRows.length === 0 || (!showDemo && locRows[0].isDemo)) {
      res.status(400).json({ error: 'Selected CCI location is unavailable.' });
      return;
    }

    const loc = locRows[0];
    const matchedShift =
      shiftRows.length > 0 && (showDemo || !shiftRows[0].isDemo) ? shiftRows[0] : null;
    if (shiftId && !matchedShift) {
      res.status(400).json({ error: 'Selected shift is unavailable.' });
      return;
    }

    const effectiveShiftStart = reqShiftStartTime || matchedShift?.startTime || '6:00 PM';

    const productIds = Array.from(new Set(items.map((i) => i.productId)));
    const dbProducts = await db
      .select()
      .from(products)
      .where(and(inArray(products.id, productIds), eq(products.isActive, true)));

    if (
      dbProducts.length !== productIds.length ||
      (!showDemo && dbProducts.some((p) => p.isDemo))
    ) {
      res.status(400).json({ error: 'One or more selected menu items are no longer active.' });
      return;
    }

    const availRows = await db
      .select()
      .from(productAvailability)
      .where(
        and(
          inArray(productAvailability.productId, productIds),
          eq(productAvailability.availableDate, today),
        ),
      );

    const prodMap = new Map(dbProducts.map((p) => [p.id, p]));
    const availMap = new Map(availRows.map((a) => [a.productId, a]));

    // Validate availability strictly on server
    for (const item of items) {
      const prod = prodMap.get(item.productId)!;
      const av = availMap.get(item.productId);
      if (av && (!av.isAvailable || av.remainingQty < item.quantity)) {
        res.status(400).json({
          error: `${prod.name} is currently unavailable in the requested quantity.`,
        });
        return;
      }
    }

    // Check active restaurants
    const restIds = Array.from(new Set(dbProducts.map((p) => p.restaurantId)));
    const activeRests = await db
      .select()
      .from(restaurants)
      .where(and(inArray(restaurants.id, restIds), eq(restaurants.isActive, true)));
    if (activeRests.length !== restIds.length || (!showDemo && activeRests.some((r) => r.isDemo))) {
      res.status(400).json({ error: 'One of the partner restaurants is currently closed.' });
      return;
    }

    // Server-authoritative cost & timing calculation
    let totalAmountRwf = 0;
    let foodCostRwf = 0;
    let packagingCostRwf = 0;
    let maxPrepMinutes = 30;
    const itemSnapshots = items.map((i) => {
      const p = prodMap.get(i.productId)!;
      const lineTotal = p.priceRwf * i.quantity;
      totalAmountRwf += lineTotal;
      foodCostRwf += p.costRwf * i.quantity;
      packagingCostRwf += p.packagingCostRwf * i.quantity;
      if ((p.prepMinutes ?? 30) > maxPrepMinutes) {
        maxPrepMinutes = p.prepMinutes ?? 30;
      }
      return {
        productId: p.id,
        restaurantId: p.restaurantId,
        productNameSnapshot: p.name,
        quantity: i.quantity,
        unitPriceRwf: p.priceRwf,
        unitCostRwf: p.costRwf,
        packagingCostRwf: p.packagingCostRwf,
        lineTotalRwf: lineTotal,
      };
    });

    const timing = computeOrderTiming({
      expectedDate: orderDate,
      shiftStartTime: effectiveShiftStart,
      maxPrepMinutes,
    });
    if (!timing) {
      res.status(400).json({ error: 'Please select a valid shift date and time.' });
      return;
    }
    if (timing.isInPast) {
      res.status(400).json({
        error: 'Orders can only be placed for present or future dates and shift times.',
      });
      return;
    }

    const depositPlan =
      fulfillmentMethod === 'main_floor_cabinets' || fulfillmentMethod === 'approved_storage'
        ? 'main_floor_cabinets'
        : 'direct_handover';

    const rulesRows = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.settingKey, 'operational_rules'));
    const defaultDeliveryCost = Number(
      (rulesRows[0]?.settingValue as Record<string, unknown> | undefined)?.defaultDeliveryCostRwf ?? 500,
    );

    const primaryRestaurantId = itemSnapshots[0].restaurantId;

    // Find or create employee record
    const existingEmps = await db
      .select()
      .from(employees)
      .where(eq(employees.phone, cleanPhone));
    let employeeId: string;
    if (existingEmps.length > 0) {
      employeeId = existingEmps[0].id;
      await db
        .update(employees)
        .set({
          fullName: employeeName,
          defaultLocationId: loc.id,
          updatedAt: new Date(),
        })
        .where(eq(employees.id, employeeId));
    } else {
      const [newEmp] = await db
        .insert(employees)
        .values({
          fullName: employeeName,
          phone: cleanPhone,
          defaultLocationId: loc.id,
          organizationName: loc.organizationName,
          isDemo: false,
        })
        .returning();
      employeeId = newEmp.id;
    }

    const randDigits = Math.floor(1000 + Math.random() * 9000);
    const shortTs = String(Date.now()).slice(-3);
    const orderNumber = `RCK-${randDigits}${shortTs}`;
    const lookupCode = generateSafeLookupCode();

    const [createdOrder] = await db
      .insert(orders)
      .values({
        orderNumber,
        employeeId,
        employeeName,
        employeePhone: cleanPhone,
        locationId: loc.id,
        shiftId: matchedShift?.id ?? null,
        primaryRestaurantId,
        orderStatus: 'Awaiting payment',
        paymentStatus: 'Awaiting payment',
        totalAmountRwf,
        foodCostRwf,
        packagingCostRwf,
        deliveryCostRwf: defaultDeliveryCost,
        shiftStartTime: timing.shiftStartLabel,
        targetArrivalTime: timing.targetArrivalTime,
        expectedDate: orderDate,
        prepMinutesTotal: timing.prepMinutesTotal,
        totalRequiredMinutes: timing.totalRequiredMinutes,
        teamDeadlineAt: timing.teamDeadlineAt,
        isTightWindow: timing.isTightWindow,
        depositPlan,
        customerEmail: (customerEmail ?? '').trim().toLowerCase(),
        fulfillmentMethod,
        lookupCode,
        riskLevel: timing.isTightWindow ? 'red' : 'green',
        isAtRisk: timing.isTightWindow,
        isDemo: false,
      })
      .returning();

    await db.insert(orderItems).values(
      itemSnapshots.map((s) => ({
        orderId: createdOrder.id,
        ...s,
      })),
    );

    await db.insert(payments).values({
      orderId: createdOrder.id,
      method: 'mtn_momo',
      amountRwf: totalAmountRwf,
      currency: 'RWF',
      referenceCode: '',
      payerPhone: cleanPhone,
      status: 'pending',
    });

    await createNotification({
      recipientType: 'employee',
      recipientRef: orderNumber,
      orderId: createdOrder.id,
      eventType: 'order_submitted',
      title: 'Order submitted',
      message: timing.isTightWindow
        ? `Order ${orderNumber} received for ${loc.name} (${timing.shiftStartLabel} shift, tight window). We will serve urgently or deposit in Main Floor Cafeteria Cabinets.`
        : `Order ${orderNumber} received for ${loc.name} (${timing.shiftStartLabel} shift · target arrival ${timing.targetArrivalTime}). Please submit your payment reference to begin preparation.`,
    });

    await createNotification({
      recipientType: 'supervisor',
      recipientRef: 'all',
      orderId: createdOrder.id,
      eventType: 'order_submitted',
      title: timing.isTightWindow
        ? `RED TIGHT ORDER ${orderNumber}`
        : `New order ${orderNumber}`,
      message: `${employeeName} placed a ${totalAmountRwf.toLocaleString('en-US')} RWF order for ${loc.name} (${orderDate}, shift ${timing.shiftStartLabel}). Team SLA: 50 min countdown started.`,
    });

    const paySettingRows = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.settingKey, 'payment_instructions'));

    res.status(201).json({
      order: {
        id: createdOrder.id,
        orderNumber: createdOrder.orderNumber,
        lookupCode: createdOrder.lookupCode,
        employeeName: createdOrder.employeeName,
        customerEmail: createdOrder.customerEmail,
        locationName: loc.name,
        shiftLabel: matchedShift?.label ?? `${timing.shiftStartLabel} Shift`,
        shiftStartTime: createdOrder.shiftStartTime,
        targetArrivalTime: createdOrder.targetArrivalTime,
        expectedDate: createdOrder.expectedDate,
        daysAhead: timing.daysAhead,
        prepMinutesTotal: timing.prepMinutesTotal,
        totalRequiredMinutes: timing.totalRequiredMinutes,
        teamDeadlineAt: createdOrder.teamDeadlineAt,
        isTightWindow: timing.isTightWindow,
        depositPlan: createdOrder.depositPlan,
        fulfillmentMethod: createdOrder.fulfillmentMethod,
        totalAmountRwf: createdOrder.totalAmountRwf,
        orderStatus: createdOrder.orderStatus,
        paymentStatus: createdOrder.paymentStatus,
        riskLevel: createdOrder.riskLevel,
        items: itemSnapshots.map((i) => ({
          name: i.productNameSnapshot,
          quantity: i.quantity,
          unitPriceRwf: i.unitPriceRwf,
          lineTotalRwf: i.lineTotalRwf,
        })),
      },
      paymentInstructions: paySettingRows[0]?.settingValue ?? null,
    });
  } catch (error) {
    console.error('Failed to create order:', error);
    res.status(500).json({ error: 'Could not place your order. Please try again.' });
  }
});

async function verifyEmployeeOrderAccess(orderNumber: string, verification: string) {
  const found = await db
    .select()
    .from(orders)
    .where(eq(orders.orderNumber, orderNumber.trim().toUpperCase()));

  if (found.length === 0) return null;
  const order = found[0];
  const verifyUpper = verification.trim().toUpperCase();
  const phoneTail = normalizePhoneForMatch(verification);
  const storedTail = normalizePhoneForMatch(order.employeePhone);

  const codeMatch = verifyUpper === order.lookupCode.toUpperCase();
  const phoneMatch = phoneTail.length >= 9 && phoneTail === storedTail;

  if (!codeMatch && !phoneMatch) {
    return null;
  }
  return order;
}

publicRouter.post('/orders/lookup', async (req: AuthRequest, res) => {
  const parsed = lookupOrderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter your order number and phone number or lookup code.' });
    return;
  }

  try {
    const showDemo = canSeeDemoData(req.appUser);
    const order = await verifyEmployeeOrderAccess(
      parsed.data.orderNumber,
      parsed.data.verification,
    );
    if (!order || (order.isDemo && !showDemo)) {
      res.status(404).json({
        error: 'No matching order found. Check your order number and phone number or lookup code.',
      });
      return;
    }

    const [items, locRows, shiftRows, payRows, storageRows, notifRows] = await Promise.all([
      db.select().from(orderItems).where(eq(orderItems.orderId, order.id)),
      db.select().from(locations).where(eq(locations.id, order.locationId)),
      order.shiftId
        ? db.select().from(shifts).where(eq(shifts.id, order.shiftId))
        : Promise.resolve([]),
      db.select().from(payments).where(eq(payments.orderId, order.id)),
      db.select().from(storageRecords).where(eq(storageRecords.orderId, order.id)),
      db
        .select()
        .from(notifications)
        .where(eq(notifications.orderId, order.id))
        .orderBy(desc(notifications.createdAt)),
    ]);

    res.json({
      order: {
        orderNumber: order.orderNumber,
        employeeName: order.employeeName,
        customerEmail: order.customerEmail,
        locationName: locRows[0]?.name ?? 'CCI Rwanda',
        shiftLabel: shiftRows[0]?.label ?? (order.shiftStartTime ? `${order.shiftStartTime} Shift` : ''),
        shiftStartTime: order.shiftStartTime,
        targetArrivalTime: order.targetArrivalTime,
        expectedDate: order.expectedDate,
        prepMinutesTotal: order.prepMinutesTotal,
        totalRequiredMinutes: order.totalRequiredMinutes,
        teamDeadlineAt: order.teamDeadlineAt,
        isTightWindow: order.isTightWindow,
        depositPlan: order.depositPlan,
        fulfillmentMethod: order.fulfillmentMethod,
        totalAmountRwf: order.totalAmountRwf,
        orderStatus: order.orderStatus,
        paymentStatus: order.paymentStatus,
        isAtRisk: order.isAtRisk,
        riskLevel: order.riskLevel,
        createdAt: order.createdAt,
        items: items.map((i) => ({
          name: i.productNameSnapshot,
          quantity: i.quantity,
          unitPriceRwf: i.unitPriceRwf,
          lineTotalRwf: i.lineTotalRwf,
        })),
        payment: payRows[0]
          ? {
              method: payRows[0].method,
              referenceCode: payRows[0].referenceCode,
              status: payRows[0].status,
              submittedAt: payRows[0].submittedAt,
            }
          : null,
        storage: storageRows[0]
          ? {
              storageAreaName: storageRows[0].storageAreaName,
              cabinetPosition: storageRows[0].cabinetPosition,
              cabinetImageDataUrl: storageRows[0].cabinetImageDataUrl,
              acceptedByPerson: storageRows[0].acceptedByPerson,
              depositedAt: storageRows[0].depositedAt,
              collectedAt: storageRows[0].collectedAt,
            }
          : null,
        updates: notifRows
          .filter((n) => n.recipientType === 'employee')
          .map((n) => ({
            title: n.title,
            message: n.message,
            createdAt: n.createdAt,
          })),
      },
    });
  } catch (error) {
    console.error('Order lookup failed:', error);
    res.status(500).json({ error: 'Unable to look up order right now.' });
  }
});

publicRouter.post('/orders/submit-payment', async (req: AuthRequest, res) => {
  const parsed = submitPaymentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a valid payment reference and phone number.' });
    return;
  }

  try {
    const showDemo = canSeeDemoData(req.appUser);
    const order = await verifyEmployeeOrderAccess(
      parsed.data.orderNumber,
      parsed.data.verification,
    );
    if (!order || (order.isDemo && !showDemo)) {
      res.status(404).json({ error: 'Order verification failed. Check your order number and phone.' });
      return;
    }

    if (order.paymentStatus === 'Paid') {
      res.status(400).json({ error: 'This order is already verified as paid.' });
      return;
    }

    const existingPayments = await db
      .select()
      .from(payments)
      .where(eq(payments.orderId, order.id));

    if (existingPayments.length > 0) {
      await db
        .update(payments)
        .set({
          method: parsed.data.method,
          referenceCode: parsed.data.referenceCode.trim().toUpperCase(),
          payerPhone: sanitizePhone(parsed.data.payerPhone),
          status: 'under_review',
          submittedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(payments.id, existingPayments[0].id));
    } else {
      await db.insert(payments).values({
        orderId: order.id,
        method: parsed.data.method,
        amountRwf: order.totalAmountRwf,
        currency: 'RWF',
        referenceCode: parsed.data.referenceCode.trim().toUpperCase(),
        payerPhone: sanitizePhone(parsed.data.payerPhone),
        status: 'under_review',
        submittedAt: new Date(),
      });
    }

    await db
      .update(orders)
      .set({
        orderStatus: 'Payment under review',
        paymentStatus: 'Payment under review',
        updatedAt: new Date(),
      })
      .where(eq(orders.id, order.id));

    await createNotification({
      recipientType: 'supervisor',
      recipientRef: 'all',
      orderId: order.id,
      eventType: 'payment_under_review',
      title: `Verify payment for ${order.orderNumber}`,
      message: `Reference ${parsed.data.referenceCode.toUpperCase()} submitted for ${order.totalAmountRwf.toLocaleString('en-US')} RWF (${parsed.data.method}).`,
    });

    await createNotification({
      recipientType: 'employee',
      recipientRef: order.orderNumber,
      orderId: order.id,
      eventType: 'payment_under_review',
      title: 'Payment reference submitted',
      message: `We received reference ${parsed.data.referenceCode.toUpperCase()}. An RCK supervisor will verify it before preparation begins.`,
    });

    res.json({
      success: true,
      orderStatus: 'Payment under review',
      paymentStatus: 'Payment under review',
      referenceCode: parsed.data.referenceCode.trim().toUpperCase(),
    });
  } catch (error) {
    console.error('Submit payment reference failed:', error);
    res.status(500).json({ error: 'Could not submit payment reference right now.' });
  }
});
