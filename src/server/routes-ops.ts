import { Router } from 'express';
import { eq, desc, asc, inArray, ne } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  orders,
  orderItems,
  payments,
  paymentVerifications,
  refunds,
  restaurants,
  locations,
  shifts,
  productionBatches,
  productionBatchItems,
  batchOrderAllocations,
  restaurantConfirmations,
  deliveryBatches,
  deliveryAssignments,
  deliveryEvents,
  storageRecords,
  emergencyAlerts,
  emergencyReviews,
  notifications,
  auditLogs,
} from '../db/schema.ts';
import {
  requireAuth,
  requireOpsAccess,
  requireSuperAdmin,
  requireDeliveryOrOpsAccess,
  requireRestaurantOrOpsAccess,
  canSeeDemoData,
  type AuthRequest,
} from '../middleware/auth.ts';
import { buildProductionMessage, getTodayKigali } from './constants.ts';
import { rebuildProductionBatches } from './triage.ts';
import { writeAuditLog, createNotification } from './audit.ts';

export const opsRouter = Router();

opsRouter.use(requireAuth);

// --- Dashboard ---
opsRouter.get('/ops/dashboard', requireOpsAccess, async (req: AuthRequest, res) => {
  try {
    const showDemo = canSeeDemoData(req.appUser);
    const locationId = typeof req.query.locationId === 'string' ? req.query.locationId : '';
    const restaurantId = typeof req.query.restaurantId === 'string' ? req.query.restaurantId : '';
    const shiftId = typeof req.query.shiftId === 'string' ? req.query.shiftId : '';
    const dateFilter = typeof req.query.date === 'string' ? req.query.date : '';
    const includeDemo = showDemo && req.query.includeDemo !== 'false';

    const [rawOrders, rawLocations, rawShifts, rawRestaurants, allRefunds, rawAlerts, rawBatches] =
      await Promise.all([
        db.select().from(orders).orderBy(desc(orders.createdAt)),
        db.select().from(locations).orderBy(asc(locations.name)),
        db.select().from(shifts).orderBy(asc(shifts.sortOrder)),
        db.select().from(restaurants).orderBy(asc(restaurants.name)),
        db.select().from(refunds),
        db.select().from(emergencyAlerts).orderBy(desc(emergencyAlerts.createdAt)),
        db.select().from(productionBatches),
      ]);

    const allOrders = rawOrders.filter((o) => includeDemo || !o.isDemo);
    const allLocations = rawLocations.filter((l) => includeDemo || !l.isDemo);
    const allShifts = rawShifts.filter((s) => includeDemo || !s.isDemo);
    const allRestaurants = rawRestaurants.filter((r) => includeDemo || !r.isDemo);
    const allAlerts = rawAlerts.filter((a) => includeDemo || !a.isDemo);
    const allBatches = rawBatches.filter((b) => includeDemo || !b.isDemo);

    const filteredOrders = allOrders.filter((o) => {
      if (locationId && o.locationId !== locationId) return false;
      if (restaurantId && o.primaryRestaurantId !== restaurantId) return false;
      if (shiftId && o.shiftId !== shiftId) return false;
      if (dateFilter && o.expectedDate !== dateFilter) return false;
      return true;
    });

    const filteredOrderIds = new Set(filteredOrders.map((o) => o.id));
    const filteredRefunds = allRefunds.filter((r) => filteredOrderIds.has(r.orderId));
    const openAlerts = allAlerts.filter((a) => {
      if (!includeDemo && a.isDemo) return false;
      if (a.status === 'resolved') return false;
      if (restaurantId && a.restaurantId !== restaurantId) return false;
      return true;
    });

    const activeBatches = allBatches.filter((b) => {
      if (!includeDemo && b.isDemo) return false;
      if (locationId && b.locationId !== locationId) return false;
      if (restaurantId && b.restaurantId !== restaurantId) return false;
      if (shiftId && b.shiftId !== shiftId) return false;
      if (dateFilter && b.serviceDate !== dateFilter) return false;
      return true;
    });

    const validSalesOrders = filteredOrders.filter((o) => o.paymentStatus === 'Paid');

    const totalSales = validSalesOrders.reduce((s, o) => s + o.totalAmountRwf, 0);
    const totalFoodCosts = validSalesOrders.reduce((s, o) => s + o.foodCostRwf, 0);
    const packagingCosts = validSalesOrders.reduce((s, o) => s + o.packagingCostRwf, 0);
    const deliveryCosts = validSalesOrders.reduce((s, o) => s + o.deliveryCostRwf, 0);
    const grossContribution = totalSales - totalFoodCosts - packagingCosts - deliveryCosts;

    const outstandingRefunds = filteredRefunds
      .filter((r) => r.status === 'pending' || r.status === 'approved')
      .reduce((s, r) => s + r.amountRwf, 0);

    const locMap = new Map(allLocations.map((l) => [l.id, l.name]));
    const shiftMap = new Map(allShifts.map((s) => [s.id, s.label]));
    const restMap = new Map(allRestaurants.map((r) => [r.id, r.name]));

    const restaurantPerf = allRestaurants.map((r) => {
      const rOrders = filteredOrders.filter((o) => o.primaryRestaurantId === r.id);
      const rPaid = rOrders.filter((o) => o.paymentStatus === 'Paid');
      const rBatches = activeBatches.filter((b) => b.restaurantId === r.id);
      const confirmedBatches = rBatches.filter(
        (b) => b.confirmationStatus === 'confirmed' || b.confirmationStatus === 'ready',
      ).length;
      const sales = rPaid.reduce((s, o) => s + o.totalAmountRwf, 0);
      const cost = rPaid.reduce((s, o) => s + o.foodCostRwf + o.packagingCostRwf, 0);
      return {
        id: r.id,
        name: r.name,
        orders: rOrders.length,
        paidOrders: rPaid.length,
        batches: rBatches.length,
        confirmedBatches,
        salesRwf: sales,
        contributionRwf: sales - cost,
        atRiskCount: rOrders.filter((o) => o.isAtRisk).length,
      };
    });

    const sitePerf = allLocations.map((l) => {
      const sOrders = filteredOrders.filter((o) => o.locationId === l.id);
      const sPaid = sOrders.filter((o) => o.paymentStatus === 'Paid');
      return {
        id: l.id,
        name: l.name,
        orders: sOrders.length,
        paidOrders: sPaid.length,
        delivered: sOrders.filter((o) =>
          ['Collected', 'Completed', 'Stored'].includes(o.orderStatus),
        ).length,
        salesRwf: sPaid.reduce((s, o) => s + o.totalAmountRwf, 0),
      };
    });

    const shiftPerf = allShifts.map((sh) => {
      const shOrders = filteredOrders.filter((o) => o.shiftId === sh.id);
      const shPaid = shOrders.filter((o) => o.paymentStatus === 'Paid');
      return {
        id: sh.id,
        label: sh.label,
        targetArrivalTime: sh.targetArrivalTime,
        orders: shOrders.length,
        paidOrders: shPaid.length,
        salesRwf: shPaid.reduce((s, o) => s + o.totalAmountRwf, 0),
      };
    });

    res.json({
      summary: {
        totalOrders: filteredOrders.length,
        awaitingPaymentVerification: filteredOrders.filter(
          (o) => o.paymentStatus === 'Payment under review',
        ).length,
        awaitingPayment: filteredOrders.filter((o) => o.paymentStatus === 'Awaiting payment')
          .length,
        paidOrders: validSalesOrders.length,
        awaitingRestaurantConfirmation: filteredOrders.filter((o) =>
          ['Paid', 'Awaiting restaurant confirmation'].includes(o.orderStatus),
        ).length,
        inPreparation: filteredOrders.filter((o) =>
          ['Confirmed', 'Preparing', 'Quality checked'].includes(o.orderStatus),
        ).length,
        readyForDispatch: filteredOrders.filter((o) => o.orderStatus === 'Packed').length,
        dispatched: filteredOrders.filter((o) =>
          ['Dispatched', 'Arrived at CCI', 'Stored'].includes(o.orderStatus),
        ).length,
        delivered: filteredOrders.filter((o) =>
          ['Collected', 'Completed'].includes(o.orderStatus),
        ).length,
        ordersAtRisk: filteredOrders.filter((o) => o.isAtRisk).length,
        emergencyReviews: openAlerts.length,
        redAlerts: openAlerts.filter((a) => a.severity === 'red').length,
        amberAlerts: openAlerts.filter((a) => a.severity === 'amber').length,
        totalSalesRwf: totalSales,
        totalFoodCostsRwf: totalFoodCosts,
        packagingCostsRwf: packagingCosts,
        deliveryCostsRwf: deliveryCosts,
        grossContributionRwf: grossContribution,
        outstandingRefundsRwf: outstandingRefunds,
      },
      restaurantPerformance: restaurantPerf,
      sitePerformance: sitePerf,
      shiftPerformance: shiftPerf,
      filters: {
        locations: allLocations.map((l) => ({ id: l.id, name: l.name })),
        shifts: allShifts.map((s) => ({ id: s.id, label: s.label, targetArrivalTime: s.targetArrivalTime })),
        restaurants: allRestaurants.map((r) => ({ id: r.id, name: r.name })),
      },
      recentOrders: filteredOrders.slice(0, 8).map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        employeeName: o.employeeName,
        locationName: locMap.get(o.locationId) ?? '',
        shiftLabel: (o.shiftId ? shiftMap.get(o.shiftId) : null) ?? (o.shiftStartTime ? `${o.shiftStartTime} Shift` : ''),
        restaurantName: restMap.get(o.primaryRestaurantId) ?? '',
        totalAmountRwf: o.totalAmountRwf,
        orderStatus: o.orderStatus,
        paymentStatus: o.paymentStatus,
        riskLevel: o.riskLevel,
        isTightWindow: o.isTightWindow,
        teamDeadlineAt: o.teamDeadlineAt,
        isDemo: o.isDemo,
        createdAt: o.createdAt,
      })),
    });
  } catch (error) {
    console.error('Dashboard fetch failed:', error);
    res.status(500).json({ error: 'Unable to load dashboard metrics.' });
  }
});

// --- Orders ---
opsRouter.get('/ops/orders', requireOpsAccess, async (req: AuthRequest, res) => {
  try {
    const showDemo = canSeeDemoData(req.appUser);
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const locationId = typeof req.query.locationId === 'string' ? req.query.locationId : '';
    const shiftId = typeof req.query.shiftId === 'string' ? req.query.shiftId : '';
    const status = typeof req.query.status === 'string' ? req.query.status : '';
    const paymentStatus = typeof req.query.paymentStatus === 'string' ? req.query.paymentStatus : '';
    const date = typeof req.query.date === 'string' ? req.query.date : '';

    const [rawOrders, allItems, allPayments, allLocations, allShifts, allRestaurants] =
      await Promise.all([
        db.select().from(orders).orderBy(desc(orders.createdAt)),
        db.select().from(orderItems),
        db.select().from(payments),
        db.select().from(locations),
        db.select().from(shifts),
        db.select().from(restaurants),
      ]);
    const allOrders = rawOrders.filter((o) => showDemo || !o.isDemo);

    const itemsByOrder = new Map<string, (typeof allItems)[number][]>();
    for (const item of allItems) {
      const list = itemsByOrder.get(item.orderId) ?? [];
      list.push(item);
      itemsByOrder.set(item.orderId, list);
    }

    const payByOrder = new Map<string, (typeof allPayments)[number]>();
    for (const p of allPayments) {
      payByOrder.set(p.orderId, p);
    }

    const locMap = new Map(allLocations.map((l) => [l.id, l.name]));
    const shiftMap = new Map(allShifts.map((s) => [s.id, s.label]));
    const restMap = new Map(allRestaurants.map((r) => [r.id, r.name]));

    const result = allOrders
      .filter((o) => {
        if (locationId && o.locationId !== locationId) return false;
        if (shiftId && o.shiftId !== shiftId) return false;
        if (status && o.orderStatus !== status) return false;
        if (paymentStatus && o.paymentStatus !== paymentStatus) return false;
        if (date && o.expectedDate !== date) return false;
        if (search) {
          const restName = (restMap.get(o.primaryRestaurantId) ?? '').toLowerCase();
          const hit =
            o.orderNumber.toLowerCase().includes(search) ||
            o.employeeName.toLowerCase().includes(search) ||
            o.employeePhone.toLowerCase().includes(search) ||
            restName.includes(search);
          if (!hit) return false;
        }
        return true;
      })
      .map((o) => ({
        ...o,
        locationName: locMap.get(o.locationId) ?? '',
        shiftLabel: (o.shiftId ? shiftMap.get(o.shiftId) : null) ?? (o.shiftStartTime ? `${o.shiftStartTime} Shift` : ''),
        restaurantName: restMap.get(o.primaryRestaurantId) ?? '',
        items: itemsByOrder.get(o.id) ?? [],
        payment: payByOrder.get(o.id) ?? null,
      }));

    res.json({ orders: result });
  } catch (error) {
    console.error('Failed to list orders:', error);
    res.status(500).json({ error: 'Unable to load orders.' });
  }
});

opsRouter.get('/ops/orders/:id', requireOpsAccess, async (req: AuthRequest, res) => {
  try {
    const showDemo = canSeeDemoData(req.appUser);
    const orderId = String(req.params.id);
    const found = await db.select().from(orders).where(eq(orders.id, orderId));
    if (found.length === 0 || (found[0].isDemo && !showDemo)) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const order = found[0];
    const [items, payRows, verifs, logs, notifs, events] = await Promise.all([
      db.select().from(orderItems).where(eq(orderItems.orderId, orderId)),
      db.select().from(payments).where(eq(payments.orderId, orderId)),
      db.select().from(paymentVerifications).where(eq(paymentVerifications.orderId, orderId)),
      db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.entityId, orderId))
        .orderBy(desc(auditLogs.createdAt)),
      db
        .select()
        .from(notifications)
        .where(eq(notifications.orderId, orderId))
        .orderBy(desc(notifications.createdAt)),
      db
        .select()
        .from(deliveryEvents)
        .where(eq(deliveryEvents.orderId, orderId))
        .orderBy(desc(deliveryEvents.createdAt)),
    ]);

    res.json({ order, items, payments: payRows, verifications: verifs, auditLogs: logs, notifications: notifs, deliveryEvents: events });
  } catch (error) {
    console.error('Failed to fetch order detail:', error);
    res.status(500).json({ error: 'Unable to load order details.' });
  }
});

const patchOrderSchema = z.object({
  orderStatus: z.string().optional(),
  fulfillmentMethod: z.enum(['direct_handover', 'approved_storage', 'main_floor_cabinets']).optional(),
  depositPlan: z.enum(['direct_handover', 'main_floor_cabinets']).optional(),
  employeeName: z.string().trim().min(2).max(120).optional(),
  employeePhone: z.string().trim().min(8).max(24).optional(),
  customerEmail: z.string().trim().email().max(160).optional().or(z.literal('')),
  internalNotes: z.string().max(1000).optional(),
  cancelReason: z.string().max(500).optional(),
  reassignRestaurantId: z.string().uuid().optional(),
  reason: z.string().max(500).optional(),
  createRefundOnCancel: z.boolean().optional(),
});

opsRouter.patch('/ops/orders/:id', requireOpsAccess, async (req: AuthRequest, res) => {
  const parsed = patchOrderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid order update fields.' });
    return;
  }

  try {
    const showDemo = canSeeDemoData(req.appUser);
    const orderId = String(req.params.id);
    const existingRows = await db.select().from(orders).where(eq(orders.id, orderId));
    if (existingRows.length === 0 || (existingRows[0].isDemo && !showDemo)) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const prev = existingRows[0];

    const updates: Partial<typeof orders.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (parsed.data.orderStatus) updates.orderStatus = parsed.data.orderStatus;
    if (parsed.data.fulfillmentMethod) updates.fulfillmentMethod = parsed.data.fulfillmentMethod;
    if (parsed.data.depositPlan) updates.depositPlan = parsed.data.depositPlan;
    if (parsed.data.employeeName !== undefined) updates.employeeName = parsed.data.employeeName;
    if (parsed.data.employeePhone !== undefined) updates.employeePhone = parsed.data.employeePhone;
    if (parsed.data.customerEmail !== undefined) updates.customerEmail = parsed.data.customerEmail.toLowerCase();
    if (parsed.data.internalNotes !== undefined) updates.internalNotes = parsed.data.internalNotes;
    if (parsed.data.cancelReason !== undefined) updates.cancelReason = parsed.data.cancelReason;

    if (parsed.data.reassignRestaurantId) {
      const targetRest = await db
        .select()
        .from(restaurants)
        .where(eq(restaurants.id, parsed.data.reassignRestaurantId));
      if (targetRest.length === 0 || (targetRest[0].isDemo && !showDemo)) {
        res.status(400).json({ error: 'Target restaurant not found.' });
        return;
      }
      updates.primaryRestaurantId = targetRest[0].id;
      await db
        .update(orderItems)
        .set({ restaurantId: targetRest[0].id, updatedAt: new Date() })
        .where(eq(orderItems.orderId, orderId));
    }

    if (parsed.data.orderStatus === 'Cancelled' && prev.paymentStatus === 'Paid' && parsed.data.createRefundOnCancel) {
      const payRows = await db.select().from(payments).where(eq(payments.orderId, orderId));
      await db.insert(refunds).values({
        orderId,
        paymentId: payRows[0]?.id ?? null,
        amountRwf: prev.totalAmountRwf,
        reason: parsed.data.cancelReason || parsed.data.reason || 'Order cancelled after payment',
        status: 'pending',
      });
      updates.paymentStatus = 'Refund pending';
      updates.orderStatus = 'Refund pending';
    }

    const [updated] = await db.update(orders).set(updates).where(eq(orders.id, orderId)).returning();

    if (parsed.data.reassignRestaurantId || parsed.data.orderStatus === 'Paid') {
      await rebuildProductionBatches(updated.expectedDate);
    }

    if (parsed.data.orderStatus && parsed.data.orderStatus !== prev.orderStatus) {
      await createNotification({
        recipientType: 'employee',
        recipientRef: updated.orderNumber,
        orderId: updated.id,
        eventType: 'status_update',
        title: `Order ${updated.orderStatus}`,
        message: `Order ${updated.orderNumber} status updated to ${updated.orderStatus}.`,
      });
    }

    await writeAuditLog({
      actor: req.appUser,
      action: parsed.data.reassignRestaurantId ? 'ORDER_REASSIGNED' : 'ORDER_UPDATED',
      entityType: 'order',
      entityId: orderId,
      previousValue: {
        orderStatus: prev.orderStatus,
        primaryRestaurantId: prev.primaryRestaurantId,
        internalNotes: prev.internalNotes,
      },
      newValue: {
        orderStatus: updated.orderStatus,
        primaryRestaurantId: updated.primaryRestaurantId,
        internalNotes: updated.internalNotes,
      },
      reason: parsed.data.reason || parsed.data.cancelReason || '',
    });

    res.json({ order: updated });
  } catch (error) {
    console.error('Order update failed:', error);
    res.status(500).json({ error: 'Unable to update order.' });
  }
});

opsRouter.post('/ops/orders/rebuild-batches', requireOpsAccess, async (req: AuthRequest, res) => {
  try {
    const count = await rebuildProductionBatches();
    await writeAuditLog({
      actor: req.appUser,
      action: 'REBUILD_PRODUCTION_BATCHES',
      entityType: 'production_batch',
      entityId: 'all',
      newValue: { batchesProcessed: count },
    });
    res.json({ success: true, batchesProcessed: count });
  } catch (error) {
    console.error('Rebuild batches failed:', error);
    res.status(500).json({ error: 'Unable to cluster production batches.' });
  }
});

opsRouter.post('/ops/orders/:id/mark-email-sent', requireOpsAccess, async (req: AuthRequest, res) => {
  const schema = z.object({
    type: z.enum(['reminder', 'team_alert']),
    recipients: z.array(z.string()).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Specify email type (reminder or team_alert).' });
    return;
  }
  try {
    const showDemo = canSeeDemoData(req.appUser);
    const id = String(req.params.id);
    const existing = await db.select().from(orders).where(eq(orders.id, id));
    if (existing.length === 0 || (existing[0].isDemo && !showDemo)) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const now = new Date();
    const updates: Partial<typeof orders.$inferInsert> = {
      updatedAt: now,
      ...(parsed.data.type === 'reminder' ? { reminderSentAt: now } : { teamAlertSentAt: now }),
    };
    const [updated] = await db.update(orders).set(updates).where(eq(orders.id, id)).returning();
    await writeAuditLog({
      actor: req.appUser,
      action: parsed.data.type === 'reminder' ? 'GMAIL_REMINDER_SENT' : 'GMAIL_TEAM_ALERT_SENT',
      entityType: 'order',
      entityId: id,
      newValue: { recipients: parsed.data.recipients ?? [], sentAt: now.toISOString() },
    });
    res.json({ order: updated });
  } catch (error) {
    console.error('Mark email sent failed:', error);
    res.status(500).json({ error: 'Unable to record email status.' });
  }
});

// --- Payments & Refunds ---
opsRouter.get('/ops/payments', requireOpsAccess, async (req: AuthRequest, res) => {
  try {
    const showDemo = canSeeDemoData(req.appUser);
    const [rawPayments, rawOrders, rawVerifs, rawRefunds] = await Promise.all([
      db.select().from(payments).orderBy(desc(payments.createdAt)),
      db.select().from(orders),
      db.select().from(paymentVerifications).orderBy(desc(paymentVerifications.verifiedAt)),
      db.select().from(refunds).orderBy(desc(refunds.createdAt)),
    ]);

    const allOrders = rawOrders.filter((o) => showDemo || !o.isDemo);
    const orderMap = new Map(allOrders.map((o) => [o.id, o]));
    const allPayments = rawPayments.filter((p) => orderMap.has(p.orderId));
    const allRefunds = rawRefunds.filter((r) => orderMap.has(r.orderId));
    const verifsByPay = new Map<string, (typeof rawVerifs)[number][]>();
    for (const v of rawVerifs) {
      if (!orderMap.has(v.orderId)) continue;
      const arr = verifsByPay.get(v.paymentId) ?? [];
      arr.push(v);
      verifsByPay.set(v.paymentId, arr);
    }

    res.json({
      payments: allPayments.map((p) => {
        const ord = orderMap.get(p.orderId);
        return {
          ...p,
          orderNumber: ord?.orderNumber ?? '',
          employeeName: ord?.employeeName ?? '',
          employeePhone: ord?.employeePhone ?? '',
          orderStatus: ord?.orderStatus ?? '',
          expectedDate: ord?.expectedDate ?? '',
          verifications: verifsByPay.get(p.id) ?? [],
        };
      }),
      refunds: allRefunds.map((r) => ({
        ...r,
        orderNumber: orderMap.get(r.orderId)?.orderNumber ?? '',
        employeeName: orderMap.get(r.orderId)?.employeeName ?? '',
      })),
    });
  } catch (error) {
    console.error('Failed to list payments:', error);
    res.status(500).json({ error: 'Unable to load payment records.' });
  }
});

const verifyPaymentSchema = z.object({
  decision: z.enum(['verified', 'rejected', 'flagged']),
  externalRefChecked: z.boolean().default(false),
  referenceCode: z.string().max(80).optional(),
  notes: z.string().max(500).default(''),
});

opsRouter.post('/ops/payments/:paymentId/verify', requireOpsAccess, async (req: AuthRequest, res) => {
  const parsed = verifyPaymentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid verification decision.' });
    return;
  }

  try {
    const paymentId = String(req.params.paymentId);
    const found = await db.select().from(payments).where(eq(payments.id, paymentId));
    if (found.length === 0) {
      res.status(404).json({ error: 'Payment record not found.' });
      return;
    }
    const showDemo = canSeeDemoData(req.appUser);
    const payment = found[0];
    const orderRows = await db.select().from(orders).where(eq(orders.id, payment.orderId));
    if (orderRows.length === 0 || (orderRows[0].isDemo && !showDemo)) {
      res.status(404).json({ error: 'Associated order not found.' });
      return;
    }
    const order = orderRows[0];

    if (parsed.data.decision === 'verified' && !parsed.data.externalRefChecked) {
      res.status(400).json({
        error:
          'Confirm that you checked the actual MoMo/bank statement reference. Never approve from a screenshot alone.',
      });
      return;
    }

    const newPayStatus =
      parsed.data.decision === 'verified'
        ? 'verified'
        : parsed.data.decision === 'rejected'
          ? 'rejected'
          : 'under_review';
    const newOrderPayStatus =
      parsed.data.decision === 'verified'
        ? 'Paid'
        : parsed.data.decision === 'rejected'
          ? 'Rejected'
          : 'Payment under review';
    const newOrderStatus =
      parsed.data.decision === 'verified'
        ? 'Paid'
        : parsed.data.decision === 'rejected'
          ? 'Awaiting payment'
          : order.orderStatus;

    await db
      .update(payments)
      .set({
        status: newPayStatus,
        referenceCode: parsed.data.referenceCode
          ? parsed.data.referenceCode.trim().toUpperCase()
          : payment.referenceCode,
        updatedAt: new Date(),
      })
      .where(eq(payments.id, paymentId));

    await db
      .update(orders)
      .set({
        paymentStatus: newOrderPayStatus,
        orderStatus: newOrderStatus,
        updatedAt: new Date(),
      })
      .where(eq(orders.id, order.id));

    await db.insert(paymentVerifications).values({
      paymentId,
      orderId: order.id,
      verifiedByUserId: req.appUser?.userId ?? null,
      verifiedByEmail: req.appUser?.email ?? 'unknown',
      decision: parsed.data.decision,
      externalRefChecked: parsed.data.externalRefChecked,
      notes: parsed.data.notes,
    });

    if (parsed.data.decision === 'verified') {
      await rebuildProductionBatches(order.expectedDate);
      await createNotification({
        recipientType: 'employee',
        recipientRef: order.orderNumber,
        orderId: order.id,
        eventType: 'payment_verified',
        title: 'Payment verified',
        message: `Payment for ${order.orderNumber} has been verified. Your order is now clustered for kitchen production.`,
      });
    } else if (parsed.data.decision === 'rejected') {
      await createNotification({
        recipientType: 'employee',
        recipientRef: order.orderNumber,
        orderId: order.id,
        eventType: 'payment_rejected',
        title: 'Payment verification issue',
        message: `We could not verify payment for ${order.orderNumber}. ${parsed.data.notes || 'Please re-submit your correct transaction reference.'}`,
      });
    }

    await writeAuditLog({
      actor: req.appUser,
      action: `PAYMENT_${parsed.data.decision.toUpperCase()}`,
      entityType: 'payment',
      entityId: paymentId,
      previousValue: { status: payment.status, orderPaymentStatus: order.paymentStatus },
      newValue: { status: newPayStatus, orderPaymentStatus: newOrderPayStatus },
      reason: parsed.data.notes,
    });

    res.json({ success: true, status: newPayStatus, orderStatus: newOrderStatus });
  } catch (error) {
    console.error('Payment verification failed:', error);
    res.status(500).json({ error: 'Unable to record payment verification.' });
  }
});

const createRefundSchema = z.object({
  orderId: z.string().uuid(),
  amountRwf: z.number().int().positive(),
  reason: z.string().trim().min(3).max(500),
});

opsRouter.post('/ops/refunds', requireOpsAccess, async (req: AuthRequest, res) => {
  const parsed = createRefundSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid order, amount, and refund reason.' });
    return;
  }

  try {
    const showDemo = canSeeDemoData(req.appUser);
    const orderRows = await db.select().from(orders).where(eq(orders.id, parsed.data.orderId));
    if (orderRows.length === 0 || (orderRows[0].isDemo && !showDemo)) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const payRows = await db.select().from(payments).where(eq(payments.orderId, parsed.data.orderId));
    const [created] = await db
      .insert(refunds)
      .values({
        orderId: parsed.data.orderId,
        paymentId: payRows[0]?.id ?? null,
        amountRwf: parsed.data.amountRwf,
        reason: parsed.data.reason,
        status: 'pending',
      })
      .returning();

    await db
      .update(orders)
      .set({ paymentStatus: 'Refund pending', orderStatus: 'Refund pending', updatedAt: new Date() })
      .where(eq(orders.id, parsed.data.orderId));

    await writeAuditLog({
      actor: req.appUser,
      action: 'REFUND_REQUESTED',
      entityType: 'refund',
      entityId: created.id,
      newValue: created,
      reason: parsed.data.reason,
    });

    res.status(201).json({ refund: created });
  } catch (error) {
    console.error('Create refund failed:', error);
    res.status(500).json({ error: 'Unable to record refund.' });
  }
});

opsRouter.patch('/ops/refunds/:id', requireSuperAdmin, async (req: AuthRequest, res) => {
  const statusSchema = z.object({
    status: z.enum(['pending', 'approved', 'processed', 'rejected']).optional(),
    amountRwf: z.number().int().positive().optional(),
    reason: z.string().trim().min(2).max(500).optional(),
  });
  const parsed = statusSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid refund update fields.' });
    return;
  }

  try {
    const refundId = String(req.params.id);
    const existing = await db.select().from(refunds).where(eq(refunds.id, refundId));
    if (existing.length === 0) {
      res.status(404).json({ error: 'Refund not found.' });
      return;
    }
    const prev = existing[0];
    const nextStatus = parsed.data.status ?? prev.status;
    const updates: Partial<typeof refunds.$inferInsert> = {
      status: nextStatus,
      updatedAt: new Date(),
    };
    if (parsed.data.amountRwf !== undefined) updates.amountRwf = parsed.data.amountRwf;
    if (parsed.data.reason !== undefined) updates.reason = parsed.data.reason;
    if (parsed.data.status && parsed.data.status !== 'pending') {
      updates.processedByEmail = req.appUser?.email ?? '';
      updates.processedAt = new Date();
    }

    const [updated] = await db
      .update(refunds)
      .set(updates)
      .where(eq(refunds.id, refundId))
      .returning();

    if (parsed.data.status === 'processed') {
      await db
        .update(orders)
        .set({ paymentStatus: 'Refunded', orderStatus: 'Refunded', updatedAt: new Date() })
        .where(eq(orders.id, updated.orderId));
      if (updated.paymentId) {
        await db
          .update(payments)
          .set({ status: 'refunded', updatedAt: new Date() })
          .where(eq(payments.id, updated.paymentId));
      }
    }

    await writeAuditLog({
      actor: req.appUser,
      action: parsed.data.status ? `REFUND_${parsed.data.status.toUpperCase()}` : 'REFUND_UPDATED',
      entityType: 'refund',
      entityId: refundId,
      previousValue: { status: prev.status, amountRwf: prev.amountRwf, reason: prev.reason },
      newValue: { status: updated.status, amountRwf: updated.amountRwf, reason: updated.reason },
      reason: parsed.data.reason ?? updated.reason,
    });

    res.json({ refund: updated });
  } catch (error) {
    console.error('Update refund failed:', error);
    res.status(500).json({ error: 'Unable to update refund.' });
  }
});

opsRouter.patch('/ops/payments/:paymentId', requireSuperAdmin, async (req: AuthRequest, res) => {
  const schema = z.object({
    referenceCode: z.string().trim().max(80).optional(),
    payerPhone: z.string().trim().max(24).optional(),
    method: z.enum(['momo_manual', 'bank_transfer', 'cash_on_site', 'payroll_deduction']).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid payment update fields.' });
    return;
  }
  try {
    const paymentId = String(req.params.paymentId);
    const existing = await db.select().from(payments).where(eq(payments.id, paymentId));
    if (existing.length === 0) {
      res.status(404).json({ error: 'Payment record not found.' });
      return;
    }
    const updates: Partial<typeof payments.$inferInsert> = { updatedAt: new Date() };
    if (parsed.data.referenceCode !== undefined) {
      updates.referenceCode = parsed.data.referenceCode.toUpperCase();
    }
    if (parsed.data.payerPhone !== undefined) updates.payerPhone = parsed.data.payerPhone;
    if (parsed.data.method !== undefined) updates.method = parsed.data.method;

    const [updated] = await db
      .update(payments)
      .set(updates)
      .where(eq(payments.id, paymentId))
      .returning();

    await writeAuditLog({
      actor: req.appUser,
      action: 'PAYMENT_EDITED',
      entityType: 'payment',
      entityId: paymentId,
      previousValue: {
        referenceCode: existing[0].referenceCode,
        payerPhone: existing[0].payerPhone,
        method: existing[0].method,
      },
      newValue: {
        referenceCode: updated.referenceCode,
        payerPhone: updated.payerPhone,
        method: updated.method,
      },
    });
    res.json({ payment: updated });
  } catch (error) {
    console.error('Edit payment failed:', error);
    res.status(500).json({ error: 'Unable to edit payment record.' });
  }
});

// --- Production Batches & Clustering (Supervisor Command Center) ---
async function hydrateBatches(
  filterRestaurantIds?: string[],
  supervisorName = 'RCK Operations',
  showDemo = false,
) {
  const rawBatches = await db
    .select()
    .from(productionBatches)
    .orderBy(desc(productionBatches.createdAt));

  const allBatches = rawBatches.filter((b) => showDemo || !b.isDemo);
  const targetBatches = filterRestaurantIds
    ? allBatches.filter((b) => filterRestaurantIds.includes(b.restaurantId))
    : allBatches;

  if (targetBatches.length === 0) return [];

  const batchIds = targetBatches.map((b) => b.id);
  const [batchItems, allocs, confs, allRests, allLocs, allShifts, allOrders, allOrderItems] =
    await Promise.all([
      db.select().from(productionBatchItems).where(inArray(productionBatchItems.batchId, batchIds)),
      db.select().from(batchOrderAllocations).where(inArray(batchOrderAllocations.batchId, batchIds)),
      db
        .select()
        .from(restaurantConfirmations)
        .where(inArray(restaurantConfirmations.batchId, batchIds))
        .orderBy(desc(restaurantConfirmations.createdAt)),
      db.select().from(restaurants),
      db.select().from(locations),
      db.select().from(shifts),
      db.select().from(orders),
      db.select().from(orderItems),
    ]);

  const restMap = new Map(allRests.map((r) => [r.id, r]));
  const locMap = new Map(allLocs.map((l) => [l.id, l]));
  const shiftMap = new Map(allShifts.map((s) => [s.id, s]));
  const orderMap = new Map(allOrders.map((o) => [o.id, o]));
  const orderItemMap = new Map(allOrderItems.map((i) => [i.id, i]));

  return targetBatches.map((b) => {
    const rest = restMap.get(b.restaurantId);
    const loc = locMap.get(b.locationId);
    const shift = shiftMap.get(b.shiftId);
    const backup = rest?.backupRestaurantId ? restMap.get(rest.backupRestaurantId) : null;
    const items = batchItems.filter((i) => i.batchId === b.id);
    const manifest = allocs
      .filter((a) => a.batchId === b.id)
      .map((a) => {
        const ord = orderMap.get(a.orderId);
        const oi = orderItemMap.get(a.orderItemId);
        return {
          allocationId: a.id,
          orderId: a.orderId,
          orderNumber: ord?.orderNumber ?? '',
          employeeName: ord?.employeeName ?? '',
          employeePhone: ord?.employeePhone ?? '',
          productName: oi?.productNameSnapshot ?? '',
          quantity: oi?.quantity ?? 0,
          locationName: loc?.name ?? '',
          shiftLabel: shift?.label ?? '',
          paymentStatus: ord?.paymentStatus ?? '',
          packagingLabel: a.packagingLabel,
          orderStatus: ord?.orderStatus ?? '',
        };
      });

    const confirmations = confs.filter((c) => c.batchId === b.id);
    const generatedMessage = buildProductionMessage({
      batchCode: b.batchCode,
      restaurantName: rest?.name ?? 'Partner Kitchen',
      locationName: loc?.name ?? 'CCI Rwanda',
      shiftLabel: shift?.label ?? '',
      requiredArrivalTime: b.requiredArrivalTime,
      totalOrders: b.totalOrders,
      items: items.map((i) => ({ productName: i.productName, totalQuantity: i.totalQuantity })),
      supervisorName,
    });

    return {
      ...b,
      capacityUtilizationPct: Number(b.capacityUtilizationPct),
      restaurantName: rest?.name ?? '',
      restaurantPhone: rest?.primaryPhone ?? '',
      restaurantZone: rest?.zone ?? '',
      amberThresholdPct: rest?.amberThresholdPct ?? 75,
      redThresholdPct: rest?.redThresholdPct ?? 95,
      backupRestaurant: backup ? { id: backup.id, name: backup.name, phone: backup.primaryPhone } : null,
      locationName: loc?.name ?? '',
      shiftLabel: shift?.label ?? '',
      items,
      manifest,
      confirmations,
      generatedMessage,
    };
  });
}

opsRouter.get('/ops/batches', requireOpsAccess, async (req: AuthRequest, res) => {
  try {
    const batches = await hydrateBatches(
      undefined,
      req.appUser?.fullName || 'RCK Supervisor',
      canSeeDemoData(req.appUser),
    );
    res.json({ batches });
  } catch (error) {
    console.error('Failed to list batches:', error);
    res.status(500).json({ error: 'Unable to load production batches.' });
  }
});

const batchContactSchema = z.object({
  outcome: z.enum([
    'confirmed',
    'no_answer',
    'delayed',
    'capacity_insufficient',
    'item_unavailable',
    'rejected',
    'ready',
    'escalated',
  ]),
  channel: z.enum(['phone_call', 'restaurant_portal', 'in_person']).default('phone_call'),
  estimatedCompletionTime: z.string().max(40).default(''),
  unavailableProductsNote: z.string().max(500).default(''),
  notes: z.string().max(1000).default(''),
});

async function handleBatchResponse(
  batchId: string,
  payload: z.infer<typeof batchContactSchema>,
  actor: AuthRequest['appUser'],
) {
  const found = await db.select().from(productionBatches).where(eq(productionBatches.id, batchId));
  if (found.length === 0 || (found[0].isDemo && !canSeeDemoData(actor))) {
    return { error: 'Production batch not found.', status: 404 as const };
  }
  const batch = found[0];

  const [restRows, allocs] = await Promise.all([
    db.select().from(restaurants).where(eq(restaurants.id, batch.restaurantId)),
    db.select().from(batchOrderAllocations).where(eq(batchOrderAllocations.batchId, batchId)),
  ]);
  const rest = restRows[0];
  const affectedOrderIds = Array.from(new Set(allocs.map((a) => a.orderId)));

  await db.insert(restaurantConfirmations).values({
    batchId,
    restaurantId: batch.restaurantId,
    recordedByEmail: actor?.email ?? 'unknown',
    channel: payload.channel,
    outcome: payload.outcome,
    estimatedCompletionTime: payload.estimatedCompletionTime,
    unavailableProductsNote: payload.unavailableProductsNote,
    notes: payload.notes,
  });

  let riskLevel: 'green' | 'amber' | 'red' = batch.riskLevel as 'green' | 'amber' | 'red';
  let newOrderStatus: string | null = null;

  if (payload.outcome === 'confirmed') {
    riskLevel = Number(batch.capacityUtilizationPct) >= (rest?.amberThresholdPct ?? 75) ? 'amber' : 'green';
    newOrderStatus = 'Confirmed';
  } else if (payload.outcome === 'ready') {
    riskLevel = 'green';
    newOrderStatus = 'Quality checked';
  } else if (['delayed', 'no_answer', 'item_unavailable'].includes(payload.outcome)) {
    riskLevel = 'amber';
  } else if (['rejected', 'capacity_insufficient', 'escalated'].includes(payload.outcome)) {
    riskLevel = 'red';
    newOrderStatus = 'At risk';
  }

  const [updated] = await db
    .update(productionBatches)
    .set({
      confirmationStatus: payload.outcome,
      estimatedReadyTime: payload.estimatedCompletionTime || batch.estimatedReadyTime,
      lastContactedAt: new Date(),
      lastContactOutcome: payload.outcome,
      riskLevel,
      updatedAt: new Date(),
    })
    .where(eq(productionBatches.id, batchId))
    .returning();

  if (affectedOrderIds.length > 0) {
    await db
      .update(orders)
      .set({
        ...(newOrderStatus ? { orderStatus: newOrderStatus } : {}),
        riskLevel,
        isAtRisk: riskLevel === 'amber' || riskLevel === 'red',
        updatedAt: new Date(),
      })
      .where(inArray(orders.id, affectedOrderIds));
  }

  // Trigger Amber or Red emergency alert automatically for risky outcomes
  if (['rejected', 'capacity_insufficient', 'escalated', 'item_unavailable', 'delayed'].includes(payload.outcome)) {
    const severity = ['rejected', 'capacity_insufficient', 'escalated'].includes(payload.outcome)
      ? 'red'
      : 'amber';
    const alertCode = `ALT-${severity.toUpperCase()}-${batch.batchCode}-${String(Date.now()).slice(-4)}`;
    await db.insert(emergencyAlerts).values({
      alertCode,
      severity,
      category:
        payload.outcome === 'rejected'
          ? 'restaurant_rejection'
          : payload.outcome === 'capacity_insufficient'
            ? 'capacity'
            : payload.outcome === 'item_unavailable'
              ? 'item_unavailable'
              : 'confirmation_delay',
      title: `${severity === 'red' ? 'Red' : 'Amber'}: ${rest?.name ?? 'Restaurant'} — ${payload.outcome.replace(/_/g, ' ')} (${batch.batchCode})`,
      description:
        payload.unavailableProductsNote ||
        payload.notes ||
        `Outcome recorded via ${payload.channel.replace(/_/g, ' ')}: ${payload.outcome.replace(/_/g, ' ')}.`,
      restaurantId: batch.restaurantId,
      batchId,
      affectedOrderIds,
      status: 'open',
      resolutionDeadline: batch.requiredPrepDeadline,
      isDemo: batch.isDemo,
    });
    await createNotification({
      recipientType: 'supervisor',
      recipientRef: 'all',
      eventType: 'emergency_update',
      title: `${severity.toUpperCase()} alert on ${batch.batchCode}`,
      message: `${rest?.name ?? ''} reported "${payload.outcome.replace(/_/g, ' ')}" affecting ${affectedOrderIds.length} orders.`,
    });
  }

  await writeAuditLog({
    actor,
    action: 'BATCH_CONFIRMATION_RECORDED',
    entityType: 'production_batch',
    entityId: batchId,
    previousValue: { confirmationStatus: batch.confirmationStatus, riskLevel: batch.riskLevel },
    newValue: { confirmationStatus: updated.confirmationStatus, riskLevel: updated.riskLevel },
    reason: payload.notes || payload.unavailableProductsNote,
  });

  return { batch: updated, status: 200 as const };
}

opsRouter.post('/ops/batches/:batchId/contact', requireOpsAccess, async (req: AuthRequest, res) => {
  const parsed = batchContactSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid contact outcome payload.' });
    return;
  }

  try {
    const result = await handleBatchResponse(String(req.params.batchId), parsed.data, req.appUser);
    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ batch: result.batch });
  } catch (error) {
    console.error('Batch contact update failed:', error);
    res.status(500).json({ error: 'Unable to record confirmation outcome.' });
  }
});

// --- Restaurant Partner Portal (scoped) ---
opsRouter.get('/restaurant/batches', requireRestaurantOrOpsAccess, async (req: AuthRequest, res) => {
  try {
    const isOps =
      req.appUser?.isOwner ||
      req.appUser?.roles.includes('super_admin') ||
      req.appUser?.roles.includes('supervisor');
    const scopedIds = isOps ? undefined : req.appUser?.assignedRestaurantIds ?? [];

    if (!isOps && (!scopedIds || scopedIds.length === 0)) {
      res.json({ batches: [], message: 'No restaurant assigned to your account yet. Contact the Super Admin.' });
      return;
    }

    const batches = await hydrateBatches(
      scopedIds,
      req.appUser?.fullName || 'Kitchen Portal',
      canSeeDemoData(req.appUser),
    );
    // Strip employee phone/name for strict privacy in restaurant-only view
    const sanitized = isOps
      ? batches
      : batches.map((b) => ({
          ...b,
          manifest: b.manifest.map((m) => ({
            packagingLabel: m.packagingLabel,
            productName: m.productName,
            quantity: m.quantity,
            shiftLabel: m.shiftLabel,
            locationName: m.locationName,
          })),
        }));

    res.json({ batches: sanitized });
  } catch (error) {
    console.error('Restaurant batches fetch failed:', error);
    res.status(500).json({ error: 'Unable to load assigned batches.' });
  }
});

opsRouter.post('/restaurant/batches/:batchId/respond', requireRestaurantOrOpsAccess, async (req: AuthRequest, res) => {
  const parsed = batchContactSchema.safeParse({ ...req.body, channel: 'restaurant_portal' });
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid response details.' });
    return;
  }

  try {
    const batchId = String(req.params.batchId);
    const isOps =
      req.appUser?.isOwner ||
      req.appUser?.roles.includes('super_admin') ||
      req.appUser?.roles.includes('supervisor');
    if (!isOps) {
      const found = await db.select().from(productionBatches).where(eq(productionBatches.id, batchId));
      if (
        found.length === 0 ||
        (found[0].isDemo && !canSeeDemoData(req.appUser)) ||
        !req.appUser?.assignedRestaurantIds.includes(found[0].restaurantId)
      ) {
        res.status(403).json({ error: 'Access denied. You can only manage batches assigned to your restaurant.' });
        return;
      }
    }

    const result = await handleBatchResponse(batchId, parsed.data, req.appUser);
    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ batch: result.batch });
  } catch (error) {
    console.error('Restaurant batch response failed:', error);
    res.status(500).json({ error: 'Unable to submit response.' });
  }
});

// --- Delivery & Storage Management ---
opsRouter.get('/ops/deliveries', requireDeliveryOrOpsAccess, async (req: AuthRequest, res) => {
  try {
    const showDemo = canSeeDemoData(req.appUser);
    const [rawBatches, rawAssignments, rawEvents, rawStorage, rawOrders, allLocs, allShifts] = await Promise.all([
      db.select().from(deliveryBatches).orderBy(desc(deliveryBatches.createdAt)),
      db.select().from(deliveryAssignments),
      db.select().from(deliveryEvents).orderBy(desc(deliveryEvents.createdAt)),
      db.select().from(storageRecords).orderBy(desc(storageRecords.depositedAt)),
      db.select().from(orders),
      db.select().from(locations),
      db.select().from(shifts),
    ]);

    const batches = rawBatches.filter((b) => showDemo || !b.isDemo);
    const batchIds = new Set(batches.map((b) => b.id));
    const allOrders = rawOrders.filter((o) => showDemo || !o.isDemo);
    const assignments = rawAssignments.filter((a) => batchIds.has(a.deliveryBatchId));
    const events = rawEvents.filter((e) => batchIds.has(e.deliveryBatchId));
    const storage = rawStorage.filter((s) => batchIds.has(s.deliveryBatchId));

    const orderMap = new Map(allOrders.map((o) => [o.id, o]));
    const locMap = new Map(allLocs.map((l) => [l.id, l]));
    const shiftMap = new Map(allShifts.map((s) => [s.id, s]));

    res.json({
      deliveryBatches: batches.map((b) => ({
        ...b,
        locationName: locMap.get(b.locationId)?.name ?? '',
        allowsUnattendedPerishables: locMap.get(b.locationId)?.allowsUnattendedPerishables ?? false,
        approvedStorageNotes: locMap.get(b.locationId)?.approvedStorageNotes ?? '',
        shiftLabel: shiftMap.get(b.shiftId)?.label ?? '',
        targetArrivalTime: shiftMap.get(b.shiftId)?.targetArrivalTime ?? '',
        assignments: assignments
          .filter((a) => a.deliveryBatchId === b.id)
          .map((a) => {
            const ord = orderMap.get(a.orderId);
            return {
              ...a,
              orderNumber: ord?.orderNumber ?? '',
              employeeName: ord?.employeeName ?? '',
              employeePhone: ord?.employeePhone ?? '',
              orderStatus: ord?.orderStatus ?? '',
            };
          }),
        events: events.filter((e) => e.deliveryBatchId === b.id),
      })),
      storageRecords: storage.map((s) => ({
        ...s,
        orderNumber: orderMap.get(s.orderId)?.orderNumber ?? '',
        employeeName: orderMap.get(s.orderId)?.employeeName ?? '',
        locationName: locMap.get(s.locationId)?.name ?? '',
      })),
      eligibleOrders: allOrders
        .filter((o) =>
          ['Paid', 'Confirmed', 'Preparing', 'Quality checked', 'Packed'].includes(o.orderStatus),
        )
        .map((o) => ({
          id: o.id,
          orderNumber: o.orderNumber,
          employeeName: o.employeeName,
          locationId: o.locationId,
          locationName: locMap.get(o.locationId)?.name ?? '',
          shiftId: o.shiftId,
          shiftLabel: (o.shiftId ? shiftMap.get(o.shiftId)?.label : null) ?? (o.shiftStartTime ? `${o.shiftStartTime} Shift` : ''),
          orderStatus: o.orderStatus,
          fulfillmentMethod: o.fulfillmentMethod,
        })),
    });
  } catch (error) {
    console.error('Failed to list deliveries:', error);
    res.status(500).json({ error: 'Unable to load deliveries.' });
  }
});

const createDeliverySchema = z.object({
  locationId: z.string().uuid(),
  shiftId: z.string().uuid(),
  assignedDriverName: z.string().trim().min(2).max(120),
  assignedDriverPhone: z.string().trim().min(8).max(24),
  orderIds: z.array(z.string().uuid()).min(1),
});

opsRouter.post('/ops/deliveries', requireOpsAccess, async (req: AuthRequest, res) => {
  const parsed = createDeliverySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Select location, shift, driver, and at least one order.' });
    return;
  }

  try {
    const showDemo = canSeeDemoData(req.appUser);
    const locRows = await db.select().from(locations).where(eq(locations.id, parsed.data.locationId));
    if (locRows.length === 0 || (locRows[0].isDemo && !showDemo)) {
      res.status(400).json({ error: 'Location not found.' });
      return;
    }
    const checkOrders = await db
      .select({ id: orders.id, isDemo: orders.isDemo })
      .from(orders)
      .where(inArray(orders.id, parsed.data.orderIds));
    if (!showDemo && checkOrders.some((o) => o.isDemo)) {
      res.status(403).json({ error: 'Selected orders are unavailable.' });
      return;
    }
    const deliveryCode = `DB-${locRows[0].code.toUpperCase().slice(0, 3)}-${String(Date.now()).slice(-4)}`;
    const [created] = await db
      .insert(deliveryBatches)
      .values({
        deliveryCode,
        locationId: parsed.data.locationId,
        shiftId: parsed.data.shiftId,
        serviceDate: getTodayKigali(),
        status: 'packed',
        assignedDriverName: parsed.data.assignedDriverName,
        assignedDriverPhone: parsed.data.assignedDriverPhone,
        isDemo: false,
      })
      .returning();

    const targetOrders = await db
      .select()
      .from(orders)
      .where(inArray(orders.id, parsed.data.orderIds));

    await db.insert(deliveryAssignments).values(
      targetOrders.map((o) => ({
        deliveryBatchId: created.id,
        orderId: o.id,
        fulfillmentMethod: o.fulfillmentMethod,
        collectionStatus: 'pending',
      })),
    );

    await db
      .update(orders)
      .set({ orderStatus: 'Packed', updatedAt: new Date() })
      .where(inArray(orders.id, parsed.data.orderIds));

    await db.insert(deliveryEvents).values({
      deliveryBatchId: created.id,
      eventType: 'packed',
      description: `Dispatch batch ${deliveryCode} created with ${targetOrders.length} orders.`,
      recordedByEmail: req.appUser?.email ?? 'system',
    });

    await writeAuditLog({
      actor: req.appUser,
      action: 'DELIVERY_BATCH_CREATED',
      entityType: 'delivery_batch',
      entityId: created.id,
      newValue: { deliveryCode, count: targetOrders.length },
    });

    res.status(201).json({ deliveryBatch: created });
  } catch (error) {
    console.error('Create delivery batch failed:', error);
    res.status(500).json({ error: 'Unable to create delivery batch.' });
  }
});

opsRouter.patch('/ops/deliveries/:id', requireDeliveryOrOpsAccess, async (req: AuthRequest, res) => {
  const schema = z.object({
    status: z.enum(['pending', 'packed', 'dispatched', 'arrived', 'completed', 'delayed', 'failed']).optional(),
    assignedDriverName: z.string().trim().min(2).max(120).optional(),
    assignedDriverPhone: z.string().trim().min(8).max(24).optional(),
    receivedByName: z.string().max(120).optional(),
    receivedByRole: z.string().max(120).optional(),
    storageLocation: z.string().max(250).optional(),
    safetyNotes: z.string().max(500).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid delivery update fields.' });
    return;
  }

  try {
    const showDemo = canSeeDemoData(req.appUser);
    const id = String(req.params.id);
    const existing = await db.select().from(deliveryBatches).where(eq(deliveryBatches.id, id));
    if (existing.length === 0 || (existing[0].isDemo && !showDemo)) {
      res.status(404).json({ error: 'Delivery batch not found.' });
      return;
    }
    const prev = existing[0];

    const updates: Partial<typeof deliveryBatches.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (parsed.data.status) updates.status = parsed.data.status;
    if (parsed.data.status === 'dispatched') updates.dispatchedAt = new Date();
    if (parsed.data.status === 'arrived') updates.arrivedAt = new Date();
    if (parsed.data.assignedDriverName !== undefined) updates.assignedDriverName = parsed.data.assignedDriverName;
    if (parsed.data.assignedDriverPhone !== undefined) updates.assignedDriverPhone = parsed.data.assignedDriverPhone;
    if (parsed.data.receivedByName !== undefined) updates.receivedByName = parsed.data.receivedByName;
    if (parsed.data.receivedByRole !== undefined) updates.receivedByRole = parsed.data.receivedByRole;
    if (parsed.data.storageLocation !== undefined) updates.storageLocation = parsed.data.storageLocation;
    if (parsed.data.safetyNotes !== undefined) updates.safetyNotes = parsed.data.safetyNotes;

    const [updated] = await db
      .update(deliveryBatches)
      .set(updates)
      .where(eq(deliveryBatches.id, id))
      .returning();

    if (parsed.data.status) {
      const assigns = await db
        .select()
        .from(deliveryAssignments)
        .where(eq(deliveryAssignments.deliveryBatchId, id));
      const orderIds = assigns.map((a) => a.orderId);

      const newOrdStatus =
        parsed.data.status === 'dispatched'
          ? 'Dispatched'
          : parsed.data.status === 'arrived'
            ? 'Arrived at CCI'
            : parsed.data.status === 'failed' || parsed.data.status === 'delayed'
              ? 'At risk'
              : null;

      if (orderIds.length > 0 && newOrdStatus) {
        await db
          .update(orders)
          .set({
            orderStatus: newOrdStatus,
            isAtRisk: newOrdStatus === 'At risk',
            riskLevel: newOrdStatus === 'At risk' ? 'red' : 'green',
            updatedAt: new Date(),
          })
          .where(inArray(orders.id, orderIds));
      }

      if (parsed.data.status === 'failed') {
        await db.insert(emergencyAlerts).values({
          alertCode: `ALT-DEL-${updated.deliveryCode}-${String(Date.now()).slice(-4)}`,
          severity: 'red',
          category: 'delivery_failure',
          title: `Delivery failure on ${updated.deliveryCode}`,
          description: parsed.data.safetyNotes || 'Delivery batch marked as failed.',
          affectedOrderIds: orderIds,
          status: 'open',
          resolutionDeadline: 'Immediate',
          isDemo: updated.isDemo,
        });
      }

      await db.insert(deliveryEvents).values({
        deliveryBatchId: id,
        eventType: parsed.data.status,
        description: `Batch ${updated.deliveryCode} marked ${parsed.data.status}${parsed.data.receivedByName ? ` (received by ${parsed.data.receivedByName})` : ''}.`,
        recordedByEmail: req.appUser?.email ?? 'system',
      });
    } else {
      await writeAuditLog({
        actor: req.appUser,
        action: 'DELIVERY_BATCH_UPDATED',
        entityType: 'delivery_batch',
        entityId: id,
        previousValue: {
          assignedDriverName: prev.assignedDriverName,
          assignedDriverPhone: prev.assignedDriverPhone,
          receivedByName: prev.receivedByName,
          storageLocation: prev.storageLocation,
        },
        newValue: {
          assignedDriverName: updated.assignedDriverName,
          assignedDriverPhone: updated.assignedDriverPhone,
          receivedByName: updated.receivedByName,
          storageLocation: updated.storageLocation,
        },
      });
    }

    res.json({ deliveryBatch: updated });
  } catch (error) {
    console.error('Delivery update failed:', error);
    res.status(500).json({ error: 'Unable to update delivery batch.' });
  }
});

opsRouter.post('/ops/deliveries/:id/store-order', requireDeliveryOrOpsAccess, async (req: AuthRequest, res) => {
  const schema = z.object({
    orderId: z.string().uuid(),
    storageAreaName: z.string().trim().max(200).default('Main Floor Cafeteria Cabinets'),
    cabinetPosition: z.string().trim().max(200).default(''),
    cabinetImageDataUrl: z.string().max(1_800_000).default(''),
    acceptedByPerson: z.string().trim().min(2).max(120),
    isRefrigerated: z.boolean().default(false),
    temperatureCheckNote: z.string().max(250).default(''),
    safetyConfirmed: z.boolean(),
    notes: z.string().max(500).default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide storage details and person accepting the order.' });
    return;
  }

  if (!parsed.data.cabinetPosition.trim() && !parsed.data.cabinetImageDataUrl.trim()) {
    res.status(400).json({
      error: 'Enter the cabinet position OR attach a photo of where the order was placed in the Main Floor Cafeteria Cabinets.',
    });
    return;
  }

  if (!parsed.data.safetyConfirmed) {
    res.status(400).json({
      error:
        'Confirm safe approved storage rules first. Never store perishables unattended or inside microwaves/lockers.',
    });
    return;
  }

  try {
    const showDemo = canSeeDemoData(req.appUser);
    const batchId = String(req.params.id);
    const batchRows = await db.select().from(deliveryBatches).where(eq(deliveryBatches.id, batchId));
    if (batchRows.length === 0 || (batchRows[0].isDemo && !showDemo)) {
      res.status(404).json({ error: 'Delivery batch not found.' });
      return;
    }

    const areaName = parsed.data.storageAreaName.trim() || 'Main Floor Cafeteria Cabinets';
    const [rec] = await db
      .insert(storageRecords)
      .values({
        deliveryBatchId: batchId,
        orderId: parsed.data.orderId,
        locationId: batchRows[0].locationId,
        storageAreaName: areaName,
        cabinetPosition: parsed.data.cabinetPosition.trim(),
        cabinetImageDataUrl: parsed.data.cabinetImageDataUrl.trim(),
        acceptedByPerson: parsed.data.acceptedByPerson,
        isRefrigerated: parsed.data.isRefrigerated,
        temperatureCheckNote: parsed.data.temperatureCheckNote,
        safetyConfirmed: true,
        notes: parsed.data.notes,
      })
      .returning();

    await db
      .update(deliveryAssignments)
      .set({
        fulfillmentMethod: 'main_floor_cabinets',
        collectionStatus: 'stored',
        updatedAt: new Date(),
      })
      .where(eq(deliveryAssignments.orderId, parsed.data.orderId));

    const [ord] = await db
      .update(orders)
      .set({
        orderStatus: 'Stored',
        fulfillmentMethod: 'main_floor_cabinets',
        depositPlan: 'main_floor_cabinets',
        updatedAt: new Date(),
      })
      .where(eq(orders.id, parsed.data.orderId))
      .returning();

    const whereNote = parsed.data.cabinetPosition.trim()
      ? `${areaName} (${parsed.data.cabinetPosition.trim()})`
      : `${areaName} (photo proof attached)`;

    await createNotification({
      recipientType: 'employee',
      recipientRef: ord.orderNumber,
      orderId: ord.id,
      eventType: 'order_ready_for_collection',
      title: 'Order placed in cafeteria cabinet',
      message: `Your order ${ord.orderNumber} is stored at ${whereNote} (accepted by ${parsed.data.acceptedByPerson}).`,
    });

    await db.insert(deliveryEvents).values({
      deliveryBatchId: batchId,
      orderId: ord.id,
      eventType: 'stored',
      description: `Order ${ord.orderNumber} placed at ${whereNote}.`,
      recordedByEmail: req.appUser?.email ?? 'system',
    });

    res.status(201).json({ storageRecord: rec });
  } catch (error) {
    console.error('Store order failed:', error);
    res.status(500).json({ error: 'Unable to log storage record.' });
  }
});

opsRouter.patch('/ops/delivery-assignments/:id/collect', requireDeliveryOrOpsAccess, async (req: AuthRequest, res) => {
  const schema = z.object({
    collectionStatus: z.enum(['collected', 'delayed', 'failed']),
    collectedBy: z.string().max(120).optional(),
    failureReason: z.string().max(300).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid collection status.' });
    return;
  }

  try {
    const showDemo = canSeeDemoData(req.appUser);
    const id = String(req.params.id);
    const existing = await db.select().from(deliveryAssignments).where(eq(deliveryAssignments.id, id));
    if (existing.length === 0) {
      res.status(404).json({ error: 'Assignment not found.' });
      return;
    }
    const parentBatch = await db
      .select({ isDemo: deliveryBatches.isDemo })
      .from(deliveryBatches)
      .where(eq(deliveryBatches.id, existing[0].deliveryBatchId));
    if (!showDemo && parentBatch[0]?.isDemo) {
      res.status(404).json({ error: 'Assignment not found.' });
      return;
    }

    const [updated] = await db
      .update(deliveryAssignments)
      .set({
        collectionStatus: parsed.data.collectionStatus,
        collectedAt: parsed.data.collectionStatus === 'collected' ? new Date() : null,
        collectedBy: parsed.data.collectedBy ?? '',
        failureReason: parsed.data.failureReason ?? '',
        updatedAt: new Date(),
      })
      .where(eq(deliveryAssignments.id, id))
      .returning();

    if (parsed.data.collectionStatus === 'collected') {
      await db
        .update(orders)
        .set({ orderStatus: 'Collected', updatedAt: new Date() })
        .where(eq(orders.id, updated.orderId));
      await db
        .update(storageRecords)
        .set({ collectedAt: new Date(), updatedAt: new Date() })
        .where(eq(storageRecords.orderId, updated.orderId));
    }

    await db.insert(deliveryEvents).values({
      deliveryBatchId: updated.deliveryBatchId,
      orderId: updated.orderId,
      eventType: parsed.data.collectionStatus,
      description: `Collection status updated to ${parsed.data.collectionStatus}${parsed.data.collectedBy ? ` by ${parsed.data.collectedBy}` : ''}.`,
      recordedByEmail: req.appUser?.email ?? 'system',
    });

    res.json({ assignment: updated });
  } catch (error) {
    console.error('Collection update failed:', error);
    res.status(500).json({ error: 'Unable to update collection status.' });
  }
});

// --- Emergency Alerts & Reviews ---
opsRouter.get('/ops/emergencies', requireOpsAccess, async (req: AuthRequest, res) => {
  try {
    const showDemo = canSeeDemoData(req.appUser);
    const [rawAlerts, rawReviews, rawRests, rawOrders, rawBatches] = await Promise.all([
      db.select().from(emergencyAlerts).orderBy(desc(emergencyAlerts.createdAt)),
      db.select().from(emergencyReviews).orderBy(desc(emergencyReviews.createdAt)),
      db.select().from(restaurants),
      db.select().from(orders),
      db.select().from(productionBatches),
    ]);

    const alerts = rawAlerts.filter((a) => showDemo || !a.isDemo);
    const alertIds = new Set(alerts.map((a) => a.id));
    const reviews = rawReviews.filter((r) => alertIds.has(r.alertId));
    const allRests = rawRests.filter((r) => showDemo || !r.isDemo);
    const allOrders = rawOrders.filter((o) => showDemo || !o.isDemo);
    const allBatches = rawBatches.filter((b) => showDemo || !b.isDemo);

    const restMap = new Map(allRests.map((r) => [r.id, r]));
    const orderMap = new Map(allOrders.map((o) => [o.id, o]));
    const batchMap = new Map(allBatches.map((b) => [b.id, b]));

    res.json({
      alerts: alerts.map((a) => {
        const rest = a.restaurantId ? restMap.get(a.restaurantId) : null;
        const backupRests = allRests.filter((r) => r.isActive && r.id !== a.restaurantId);
        return {
          ...a,
          restaurantName: rest?.name ?? '',
          restaurantPhone: rest?.primaryPhone ?? '',
          batchCode: a.batchId ? batchMap.get(a.batchId)?.batchCode ?? '' : '',
          affectedOrders: (a.affectedOrderIds ?? [])
            .map((oid) => orderMap.get(oid))
            .filter(Boolean)
            .map((o) => ({
              id: o!.id,
              orderNumber: o!.orderNumber,
              employeeName: o!.employeeName,
              orderStatus: o!.orderStatus,
              totalAmountRwf: o!.totalAmountRwf,
            })),
          reviews: reviews.filter((r) => r.alertId === a.id),
          backupOptions: backupRests.map((b) => ({
            id: b.id,
            name: b.name,
            phone: b.primaryPhone,
            zone: b.zone,
            maxBatchCapacity: b.maxBatchCapacity,
          })),
        };
      }),
    });
  } catch (error) {
    console.error('Failed to load emergencies:', error);
    res.status(500).json({ error: 'Unable to load emergency alerts.' });
  }
});

opsRouter.post('/ops/emergencies', requireOpsAccess, async (req: AuthRequest, res) => {
  const schema = z.object({
    severity: z.enum(['amber', 'red']),
    category: z.string().min(2).max(60),
    title: z.string().trim().min(4).max(200),
    description: z.string().trim().min(5).max(1000),
    restaurantId: z.string().uuid().optional().nullable(),
    resolutionDeadline: z.string().max(40).default('Immediate'),
    affectedOrderIds: z.array(z.string().uuid()).default([]),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide alert severity, title, and description.' });
    return;
  }

  try {
    const showDemo = canSeeDemoData(req.appUser);
    if (!showDemo && parsed.data.restaurantId) {
      const restRows = await db
        .select({ isDemo: restaurants.isDemo })
        .from(restaurants)
        .where(eq(restaurants.id, parsed.data.restaurantId));
      if (restRows[0]?.isDemo) {
        res.status(403).json({ error: 'Selected restaurant is unavailable.' });
        return;
      }
    }
    if (!showDemo && parsed.data.affectedOrderIds.length > 0) {
      const ordRows = await db
        .select({ isDemo: orders.isDemo })
        .from(orders)
        .where(inArray(orders.id, parsed.data.affectedOrderIds));
      if (ordRows.some((o) => o.isDemo)) {
        res.status(403).json({ error: 'Selected orders are unavailable.' });
        return;
      }
    }
    const alertCode = `ALT-MAN-${String(Date.now()).slice(-5)}`;
    const [created] = await db
      .insert(emergencyAlerts)
      .values({
        alertCode,
        severity: parsed.data.severity,
        category: parsed.data.category,
        title: parsed.data.title,
        description: parsed.data.description,
        restaurantId: parsed.data.restaurantId ?? null,
        affectedOrderIds: parsed.data.affectedOrderIds,
        status: 'open',
        resolutionDeadline: parsed.data.resolutionDeadline,
        isDemo: false,
      })
      .returning();

    if (parsed.data.affectedOrderIds.length > 0) {
      await db
        .update(orders)
        .set({
          isAtRisk: true,
          riskLevel: parsed.data.severity,
          orderStatus: 'At risk',
          updatedAt: new Date(),
        })
        .where(inArray(orders.id, parsed.data.affectedOrderIds));
    }

    await writeAuditLog({
      actor: req.appUser,
      action: 'EMERGENCY_ALERT_CREATED',
      entityType: 'emergency_alert',
      entityId: created.id,
      newValue: created,
    });

    res.status(201).json({ alert: created });
  } catch (error) {
    console.error('Create emergency failed:', error);
    res.status(500).json({ error: 'Unable to create emergency alert.' });
  }
});

opsRouter.post('/ops/emergencies/:id/action', requireOpsAccess, async (req: AuthRequest, res) => {
  const schema = z.object({
    actionType: z.enum(['acknowledge', 'commit', 'escalate', 'reassign_approve', 'resolve']),
    commitmentNote: z.string().max(1000).default(''),
    newEta: z.string().max(60).default(''),
    assignedSupervisorEmail: z.string().max(120).optional(),
    backupRestaurantId: z.string().uuid().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid emergency action.' });
    return;
  }

  try {
    const showDemo = canSeeDemoData(req.appUser);
    const id = String(req.params.id);
    const existingRows = await db.select().from(emergencyAlerts).where(eq(emergencyAlerts.id, id));
    if (existingRows.length === 0 || (existingRows[0].isDemo && !showDemo)) {
      res.status(404).json({ error: 'Emergency alert not found.' });
      return;
    }
    const alert = existingRows[0];

    const updates: Partial<typeof emergencyAlerts.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (parsed.data.actionType === 'acknowledge') {
      updates.status = 'acknowledged';
      updates.acknowledgedAt = new Date();
      updates.acknowledgedByEmail = req.appUser?.email ?? '';
      updates.assignedSupervisorId = req.appUser?.userId ?? null;
      updates.assignedSupervisorEmail = parsed.data.assignedSupervisorEmail || req.appUser?.email || '';
    } else if (parsed.data.actionType === 'commit') {
      if (!parsed.data.commitmentNote.trim()) {
        res.status(400).json({ error: 'A resolution commitment statement is required.' });
        return;
      }
      updates.status = 'in_progress';
      updates.resolutionCommitment = parsed.data.commitmentNote;
      if (parsed.data.newEta) updates.resolutionDeadline = parsed.data.newEta;
    } else if (parsed.data.actionType === 'escalate') {
      updates.status = 'escalated';
      updates.escalationTime = new Date();
    } else if (parsed.data.actionType === 'reassign_approve') {
      if (!parsed.data.backupRestaurantId) {
        res.status(400).json({ error: 'Select a backup restaurant to reassign orders.' });
        return;
      }
      const restRows = await db
        .select()
        .from(restaurants)
        .where(eq(restaurants.id, parsed.data.backupRestaurantId));
      if (restRows.length === 0) {
        res.status(404).json({ error: 'Backup restaurant not found.' });
        return;
      }
      if (alert.affectedOrderIds.length > 0) {
        await db
          .update(orders)
          .set({ primaryRestaurantId: restRows[0].id, updatedAt: new Date() })
          .where(inArray(orders.id, alert.affectedOrderIds));
        await db
          .update(orderItems)
          .set({ restaurantId: restRows[0].id, updatedAt: new Date() })
          .where(inArray(orderItems.orderId, alert.affectedOrderIds));
        await rebuildProductionBatches();
        for (const oid of alert.affectedOrderIds) {
          await createNotification({
            recipientType: 'employee',
            recipientRef: oid,
            orderId: oid,
            eventType: 'emergency_update',
            title: 'Approved kitchen reassignment',
            message: `Your order has been reassigned to ${restRows[0].name} to protect your pre-shift delivery window.`,
          });
        }
      }
      updates.status = 'in_progress';
      updates.resolutionCommitment =
        parsed.data.commitmentNote || `Approved reassignment to ${restRows[0].name}.`;
    } else if (parsed.data.actionType === 'resolve') {
      if (!parsed.data.commitmentNote.trim()) {
        res.status(400).json({ error: 'Record resolution details before closing this alert.' });
        return;
      }
      updates.status = 'resolved';
      updates.resolutionDetails = parsed.data.commitmentNote;
      updates.closedAt = new Date();
      if (alert.affectedOrderIds.length > 0) {
        await db
          .update(orders)
          .set({ isAtRisk: false, riskLevel: 'green', updatedAt: new Date() })
          .where(inArray(orders.id, alert.affectedOrderIds));
      }
    }

    const [updated] = await db
      .update(emergencyAlerts)
      .set(updates)
      .where(eq(emergencyAlerts.id, id))
      .returning();

    await db.insert(emergencyReviews).values({
      alertId: id,
      reviewerEmail: req.appUser?.email ?? 'unknown',
      actionType: parsed.data.actionType,
      commitmentNote: parsed.data.commitmentNote,
      newEta: parsed.data.newEta,
      backupRestaurantId: parsed.data.backupRestaurantId ?? null,
      approvalStatus: parsed.data.actionType === 'reassign_approve' ? 'approved' : 'pending',
    });

    await writeAuditLog({
      actor: req.appUser,
      action: `EMERGENCY_${parsed.data.actionType.toUpperCase()}`,
      entityType: 'emergency_alert',
      entityId: id,
      previousValue: { status: alert.status },
      newValue: { status: updated.status, commitment: updated.resolutionCommitment },
      reason: parsed.data.commitmentNote,
    });

    res.json({ alert: updated });
  } catch (error) {
    console.error('Emergency action failed:', error);
    res.status(500).json({ error: 'Unable to update emergency alert.' });
  }
});

// --- Notifications ---
opsRouter.get('/ops/notifications', requireOpsAccess, async (req: AuthRequest, res) => {
  try {
    const showDemo = canSeeDemoData(req.appUser);
    const rows = await db
      .select()
      .from(notifications)
      .orderBy(desc(notifications.createdAt))
      .limit(100);
    if (showDemo) {
      res.json({ notifications: rows });
      return;
    }
    const demoOrders = await db
      .select({ id: orders.id })
      .from(orders)
      .where(eq(orders.isDemo, true));
    const demoOrderIds = new Set(demoOrders.map((o) => o.id));
    res.json({
      notifications: rows.filter((n) => !n.orderId || !demoOrderIds.has(n.orderId)),
    });
  } catch (error) {
    console.error('Failed to load notifications:', error);
    res.status(500).json({ error: 'Unable to load notifications.' });
  }
});

opsRouter.patch('/ops/notifications/:id/read', requireOpsAccess, async (req: AuthRequest, res) => {
  try {
    const showDemo = canSeeDemoData(req.appUser);
    const id = String(req.params.id);
    if (!showDemo) {
      const notifRows = await db
        .select({ orderId: notifications.orderId })
        .from(notifications)
        .where(eq(notifications.id, id));
      if (notifRows[0]?.orderId) {
        const ordRows = await db
          .select({ isDemo: orders.isDemo })
          .from(orders)
          .where(eq(orders.id, notifRows[0].orderId));
        if (ordRows[0]?.isDemo) {
          res.status(404).json({ error: 'Notification not found.' });
          return;
        }
      }
    }
    await db.update(notifications).set({ isRead: true }).where(eq(notifications.id, id));
    res.json({ success: true });
  } catch (error) {
    console.error('Mark notification read failed:', error);
    res.status(500).json({ error: 'Unable to update notification.' });
  }
});

// --- Delete Endpoints (Audit-Logged) ---
opsRouter.delete('/ops/orders/:id', requireSuperAdmin, async (req: AuthRequest, res) => {
  try {
    const id = String(req.params.id);
    const existing = await db.select().from(orders).where(eq(orders.id, id));
    if (existing.length === 0) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const deleted = existing[0];
    await db.delete(orders).where(eq(orders.id, id));
    await rebuildProductionBatches(deleted.expectedDate);
    await writeAuditLog({
      actor: req.appUser,
      action: 'ORDER_DELETED',
      entityType: 'order',
      entityId: id,
      previousValue: { orderNumber: deleted.orderNumber, employeeName: deleted.employeeName, totalAmountRwf: deleted.totalAmountRwf },
      reason: 'Deleted by owner Super Admin',
    });
    res.json({ success: true, deletedId: id });
  } catch (error) {
    console.error('Delete order failed:', error);
    res.status(500).json({ error: 'Unable to delete order.' });
  }
});

opsRouter.delete('/ops/refunds/:id', requireSuperAdmin, async (req: AuthRequest, res) => {
  try {
    const id = String(req.params.id);
    const existing = await db.select().from(refunds).where(eq(refunds.id, id));
    if (existing.length === 0) {
      res.status(404).json({ error: 'Refund record not found.' });
      return;
    }
    await db.delete(refunds).where(eq(refunds.id, id));
    await writeAuditLog({
      actor: req.appUser,
      action: 'REFUND_DELETED',
      entityType: 'refund',
      entityId: id,
      previousValue: existing[0],
    });
    res.json({ success: true, deletedId: id });
  } catch (error) {
    console.error('Delete refund failed:', error);
    res.status(500).json({ error: 'Unable to delete refund record.' });
  }
});

opsRouter.delete('/ops/batches/:id', requireSuperAdmin, async (req: AuthRequest, res) => {
  try {
    const id = String(req.params.id);
    const existing = await db.select().from(productionBatches).where(eq(productionBatches.id, id));
    if (existing.length === 0) {
      res.status(404).json({ error: 'Production batch not found.' });
      return;
    }
    await db.delete(productionBatches).where(eq(productionBatches.id, id));
    await writeAuditLog({
      actor: req.appUser,
      action: 'BATCH_DELETED',
      entityType: 'production_batch',
      entityId: id,
      previousValue: { batchCode: existing[0].batchCode },
    });
    res.json({ success: true, deletedId: id });
  } catch (error) {
    console.error('Delete batch failed:', error);
    res.status(500).json({ error: 'Unable to delete production batch.' });
  }
});

opsRouter.delete('/ops/confirmations/:id', requireSuperAdmin, async (req: AuthRequest, res) => {
  try {
    const id = String(req.params.id);
    const existing = await db.select().from(restaurantConfirmations).where(eq(restaurantConfirmations.id, id));
    if (existing.length === 0) {
      res.status(404).json({ error: 'Confirmation log not found.' });
      return;
    }
    await db.delete(restaurantConfirmations).where(eq(restaurantConfirmations.id, id));
    await writeAuditLog({
      actor: req.appUser,
      action: 'CONFIRMATION_DELETED',
      entityType: 'restaurant_confirmation',
      entityId: id,
      previousValue: existing[0],
    });
    res.json({ success: true, deletedId: id });
  } catch (error) {
    console.error('Delete confirmation failed:', error);
    res.status(500).json({ error: 'Unable to delete confirmation log.' });
  }
});

opsRouter.delete('/ops/deliveries/:id', requireOpsAccess, async (req: AuthRequest, res) => {
  try {
    const showDemo = canSeeDemoData(req.appUser);
    const id = String(req.params.id);
    const existing = await db.select().from(deliveryBatches).where(eq(deliveryBatches.id, id));
    if (existing.length === 0 || (existing[0].isDemo && !showDemo)) {
      res.status(404).json({ error: 'Delivery batch not found.' });
      return;
    }
    await db.delete(deliveryBatches).where(eq(deliveryBatches.id, id));
    await writeAuditLog({
      actor: req.appUser,
      action: 'DELIVERY_BATCH_DELETED',
      entityType: 'delivery_batch',
      entityId: id,
      previousValue: { deliveryCode: existing[0].deliveryCode },
    });
    res.json({ success: true, deletedId: id });
  } catch (error) {
    console.error('Delete delivery batch failed:', error);
    res.status(500).json({ error: 'Unable to delete delivery batch.' });
  }
});

opsRouter.delete('/ops/storage-records/:id', requireOpsAccess, async (req: AuthRequest, res) => {
  try {
    const showDemo = canSeeDemoData(req.appUser);
    const id = String(req.params.id);
    const existing = await db.select().from(storageRecords).where(eq(storageRecords.id, id));
    if (existing.length === 0) {
      res.status(404).json({ error: 'Storage record not found.' });
      return;
    }
    const parentBatch = await db
      .select({ isDemo: deliveryBatches.isDemo })
      .from(deliveryBatches)
      .where(eq(deliveryBatches.id, existing[0].deliveryBatchId));
    if (!showDemo && parentBatch[0]?.isDemo) {
      res.status(404).json({ error: 'Storage record not found.' });
      return;
    }
    await db.delete(storageRecords).where(eq(storageRecords.id, id));
    await writeAuditLog({
      actor: req.appUser,
      action: 'STORAGE_RECORD_DELETED',
      entityType: 'storage_record',
      entityId: id,
      previousValue: existing[0],
    });
    res.json({ success: true, deletedId: id });
  } catch (error) {
    console.error('Delete storage record failed:', error);
    res.status(500).json({ error: 'Unable to delete storage record.' });
  }
});

opsRouter.delete('/ops/emergencies/:id', requireSuperAdmin, async (req: AuthRequest, res) => {
  try {
    const id = String(req.params.id);
    const existing = await db.select().from(emergencyAlerts).where(eq(emergencyAlerts.id, id));
    if (existing.length === 0) {
      res.status(404).json({ error: 'Emergency alert not found.' });
      return;
    }
    const alert = existing[0];
    await db.delete(emergencyAlerts).where(eq(emergencyAlerts.id, id));

    if (alert.affectedOrderIds.length > 0) {
      const remainingOpen = await db
        .select()
        .from(emergencyAlerts)
        .where(ne(emergencyAlerts.status, 'resolved'));
      const stillAtRisk = new Set<string>();
      for (const a of remainingOpen) {
        for (const oid of a.affectedOrderIds ?? []) stillAtRisk.add(oid);
      }
      const clearedOrderIds = alert.affectedOrderIds.filter((oid) => !stillAtRisk.has(oid));
      if (clearedOrderIds.length > 0) {
        await db
          .update(orders)
          .set({ isAtRisk: false, riskLevel: 'green', updatedAt: new Date() })
          .where(inArray(orders.id, clearedOrderIds));
      }
    }

    await writeAuditLog({
      actor: req.appUser,
      action: 'EMERGENCY_ALERT_DELETED',
      entityType: 'emergency_alert',
      entityId: id,
      previousValue: { alertCode: alert.alertCode, title: alert.title },
    });
    res.json({ success: true, deletedId: id });
  } catch (error) {
    console.error('Delete emergency failed:', error);
    res.status(500).json({ error: 'Unable to delete emergency alert.' });
  }
});

// --- Additional Edit Endpoints (Audit-Logged) ---
opsRouter.patch('/ops/batches/:id', requireOpsAccess, async (req: AuthRequest, res) => {
  const schema = z.object({
    requiredPrepDeadline: z.string().max(40).optional(),
    requiredDispatchTime: z.string().max(40).optional(),
    requiredArrivalTime: z.string().max(40).optional(),
    estimatedReadyTime: z.string().max(40).optional(),
    capacityLimit: z.number().int().min(1).max(1000).optional(),
    riskLevel: z.enum(['green', 'amber', 'red']).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid production batch update fields.' });
    return;
  }
  try {
    const showDemo = canSeeDemoData(req.appUser);
    const id = String(req.params.id);
    const existing = await db.select().from(productionBatches).where(eq(productionBatches.id, id));
    if (existing.length === 0 || (existing[0].isDemo && !showDemo)) {
      res.status(404).json({ error: 'Production batch not found.' });
      return;
    }
    const prev = existing[0];
    const updates: Partial<typeof productionBatches.$inferInsert> = {
      ...parsed.data,
      updatedAt: new Date(),
    };
    if (parsed.data.capacityLimit !== undefined) {
      updates.capacityUtilizationPct = ((prev.totalUnits / parsed.data.capacityLimit) * 100).toFixed(2);
    }
    const [updated] = await db
      .update(productionBatches)
      .set(updates)
      .where(eq(productionBatches.id, id))
      .returning();

    await writeAuditLog({
      actor: req.appUser,
      action: 'BATCH_UPDATED',
      entityType: 'production_batch',
      entityId: id,
      previousValue: {
        requiredPrepDeadline: prev.requiredPrepDeadline,
        requiredDispatchTime: prev.requiredDispatchTime,
        requiredArrivalTime: prev.requiredArrivalTime,
        estimatedReadyTime: prev.estimatedReadyTime,
        capacityLimit: prev.capacityLimit,
      },
      newValue: parsed.data,
    });
    res.json({ batch: updated });
  } catch (error) {
    console.error('Update batch failed:', error);
    res.status(500).json({ error: 'Unable to update production batch.' });
  }
});

opsRouter.patch('/ops/confirmations/:id', requireSuperAdmin, async (req: AuthRequest, res) => {
  const schema = z.object({
    outcome: z
      .enum([
        'confirmed',
        'no_answer',
        'delayed',
        'capacity_insufficient',
        'item_unavailable',
        'rejected',
        'ready',
        'escalated',
      ])
      .optional(),
    estimatedCompletionTime: z.string().max(40).optional(),
    unavailableProductsNote: z.string().max(500).optional(),
    notes: z.string().max(1000).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid confirmation log update.' });
    return;
  }
  try {
    const id = String(req.params.id);
    const existing = await db.select().from(restaurantConfirmations).where(eq(restaurantConfirmations.id, id));
    if (existing.length === 0) {
      res.status(404).json({ error: 'Confirmation log not found.' });
      return;
    }
    const [updated] = await db
      .update(restaurantConfirmations)
      .set(parsed.data)
      .where(eq(restaurantConfirmations.id, id))
      .returning();

    await writeAuditLog({
      actor: req.appUser,
      action: 'CONFIRMATION_UPDATED',
      entityType: 'restaurant_confirmation',
      entityId: id,
      previousValue: existing[0],
      newValue: updated,
    });
    res.json({ confirmation: updated });
  } catch (error) {
    console.error('Update confirmation failed:', error);
    res.status(500).json({ error: 'Unable to update confirmation log.' });
  }
});

opsRouter.patch('/ops/storage-records/:id', requireDeliveryOrOpsAccess, async (req: AuthRequest, res) => {
  const schema = z.object({
    storageAreaName: z.string().trim().min(2).max(200).optional(),
    cabinetPosition: z.string().trim().max(200).optional(),
    cabinetImageDataUrl: z.string().max(1_800_000).optional(),
    acceptedByPerson: z.string().trim().min(2).max(120).optional(),
    isRefrigerated: z.boolean().optional(),
    temperatureCheckNote: z.string().max(250).optional(),
    notes: z.string().max(500).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid storage record update.' });
    return;
  }
  try {
    const showDemo = canSeeDemoData(req.appUser);
    const id = String(req.params.id);
    const existing = await db.select().from(storageRecords).where(eq(storageRecords.id, id));
    if (existing.length === 0) {
      res.status(404).json({ error: 'Storage record not found.' });
      return;
    }
    const parentBatch = await db
      .select({ isDemo: deliveryBatches.isDemo })
      .from(deliveryBatches)
      .where(eq(deliveryBatches.id, existing[0].deliveryBatchId));
    if (!showDemo && parentBatch[0]?.isDemo) {
      res.status(404).json({ error: 'Storage record not found.' });
      return;
    }
    const [updated] = await db
      .update(storageRecords)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(storageRecords.id, id))
      .returning();

    await writeAuditLog({
      actor: req.appUser,
      action: 'STORAGE_RECORD_UPDATED',
      entityType: 'storage_record',
      entityId: id,
      previousValue: existing[0],
      newValue: updated,
    });
    res.json({ storageRecord: updated });
  } catch (error) {
    console.error('Update storage record failed:', error);
    res.status(500).json({ error: 'Unable to update storage record.' });
  }
});

opsRouter.patch('/ops/emergencies/:id', requireOpsAccess, async (req: AuthRequest, res) => {
  const schema = z.object({
    severity: z.enum(['amber', 'red']).optional(),
    category: z.string().min(2).max(60).optional(),
    title: z.string().trim().min(3).max(200).optional(),
    description: z.string().trim().min(3).max(1000).optional(),
    resolutionDeadline: z.string().max(40).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid alert update fields.' });
    return;
  }
  try {
    const showDemo = canSeeDemoData(req.appUser);
    const id = String(req.params.id);
    const existing = await db.select().from(emergencyAlerts).where(eq(emergencyAlerts.id, id));
    if (existing.length === 0 || (existing[0].isDemo && !showDemo)) {
      res.status(404).json({ error: 'Emergency alert not found.' });
      return;
    }
    const [updated] = await db
      .update(emergencyAlerts)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(emergencyAlerts.id, id))
      .returning();

    await writeAuditLog({
      actor: req.appUser,
      action: 'EMERGENCY_ALERT_UPDATED',
      entityType: 'emergency_alert',
      entityId: id,
      previousValue: {
        severity: existing[0].severity,
        title: existing[0].title,
        description: existing[0].description,
        resolutionDeadline: existing[0].resolutionDeadline,
      },
      newValue: parsed.data,
    });
    res.json({ alert: updated });
  } catch (error) {
    console.error('Update emergency alert failed:', error);
    res.status(500).json({ error: 'Unable to update emergency alert.' });
  }
});
