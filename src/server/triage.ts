import { eq, inArray, and, ne } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  orders,
  orderItems,
  restaurants,
  locations,
  shifts,
  productionBatches,
  productionBatchItems,
  batchOrderAllocations,
  emergencyAlerts,
} from '../db/schema.ts';
import { subtractMinutesFromTimeLabel } from './constants.ts';
import { createNotification } from './audit.ts';

const CLUSTER_ELIGIBLE_ORDER_STATUSES = [
  'Paid',
  'Awaiting restaurant confirmation',
  'Confirmed',
  'Preparing',
  'Quality checked',
  'Packed',
  'Dispatched',
  'Arrived at CCI',
  'Stored',
  'At risk',
];

export async function rebuildProductionBatches(serviceDate?: string): Promise<number> {
  const paidOrders = await db
    .select()
    .from(orders)
    .where(
      serviceDate
        ? and(
            eq(orders.expectedDate, serviceDate),
            eq(orders.paymentStatus, 'Paid'),
            inArray(orders.orderStatus, CLUSTER_ELIGIBLE_ORDER_STATUSES),
          )
        : and(
            eq(orders.paymentStatus, 'Paid'),
            inArray(orders.orderStatus, CLUSTER_ELIGIBLE_ORDER_STATUSES),
          ),
    );

  if (paidOrders.length === 0) {
    return 0;
  }

  const orderIds = paidOrders.map((o) => o.id);
  const allItems = await db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds));
  const allRestaurants = await db.select().from(restaurants);
  const allLocations = await db.select().from(locations);
  const allShifts = await db.select().from(shifts);

  const restMap = new Map(allRestaurants.map((r) => [r.id, r]));
  const locMap = new Map(allLocations.map((l) => [l.id, l]));
  const shiftMap = new Map(allShifts.map((s) => [s.id, s]));
  const orderMap = new Map(paidOrders.map((o) => [o.id, o]));

  type GroupData = {
    restaurantId: string;
    locationId: string;
    shiftId: string;
    serviceDate: string;
    items: (typeof allItems)[number][];
    orderIds: Set<string>;
    isDemo: boolean;
  };

  const groups = new Map<string, GroupData>();

  for (const item of allItems) {
    const order = orderMap.get(item.orderId);
    if (!order || !order.shiftId) continue;
    const key = `${item.restaurantId}::${order.locationId}::${order.shiftId}::${order.expectedDate}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        restaurantId: item.restaurantId,
        locationId: order.locationId,
        shiftId: order.shiftId,
        serviceDate: order.expectedDate,
        items: [],
        orderIds: new Set<string>(),
        isDemo: order.isDemo,
      };
      groups.set(key, group);
    }
    group.items.push(item);
    group.orderIds.add(order.id);
  }

  const existingBatches = await db.select().from(productionBatches);
  const existingByKey = new Map<string, (typeof existingBatches)[number]>();
  let highestNum = 0;

  for (const b of existingBatches) {
    const key = `${b.restaurantId}::${b.locationId}::${b.shiftId}::${b.serviceDate}`;
    existingByKey.set(key, b);
    const match = b.batchCode.match(/RB-(\d+)/);
    if (match) {
      const n = parseInt(match[1], 10);
      if (n > highestNum) highestNum = n;
    }
  }

  const openAlerts = await db
    .select()
    .from(emergencyAlerts)
    .where(ne(emergencyAlerts.status, 'resolved'));

  let processedCount = 0;

  for (const [key, group] of groups.entries()) {
    const rest = restMap.get(group.restaurantId);
    const loc = locMap.get(group.locationId);
    const shift = shiftMap.get(group.shiftId);
    if (!rest || !loc || !shift) continue;

    const totalUnits = group.items.reduce((sum, i) => sum + i.quantity, 0);
    const totalAmountRwf = group.items.reduce((sum, i) => sum + i.unitCostRwf * i.quantity, 0);
    const capacityLimit = Math.max(1, rest.maxBatchCapacity);
    const utilizationPct = Math.round((totalUnits / capacityLimit) * 10000) / 100;

    const requiredArrival = shift.targetArrivalTime || '5:30 PM';
    const requiredDispatch = subtractMinutesFromTimeLabel(requiredArrival, 30);
    const requiredPrepDeadline = subtractMinutesFromTimeLabel(
      requiredArrival,
      30 + rest.prepLeadMinutes,
    );

    const existing = existingByKey.get(key);
    const confStatus = existing?.confirmationStatus ?? 'pending';

    // Deterministic rules-based risk assessment
    const linkedRedAlert = existing
      ? openAlerts.some((a) => a.batchId === existing.id && a.severity === 'red')
      : false;
    const linkedAmberAlert = existing
      ? openAlerts.some((a) => a.batchId === existing.id && a.severity === 'amber')
      : false;

    let riskLevel: 'green' | 'amber' | 'red' = 'green';
    if (
      linkedRedAlert ||
      utilizationPct >= rest.redThresholdPct ||
      ['rejected', 'capacity_insufficient', 'escalated'].includes(confStatus)
    ) {
      riskLevel = 'red';
    } else if (
      linkedAmberAlert ||
      utilizationPct >= rest.amberThresholdPct ||
      ['delayed', 'no_answer', 'item_unavailable'].includes(confStatus)
    ) {
      riskLevel = 'amber';
    }

    let batchId: string;
    let batchCode: string;

    if (existing) {
      batchId = existing.id;
      batchCode = existing.batchCode;
      await db
        .update(productionBatches)
        .set({
          totalOrders: group.orderIds.size,
          totalUnits,
          totalAmountRwf,
          capacityLimit,
          capacityUtilizationPct: utilizationPct.toFixed(2),
          riskLevel,
          requiredPrepDeadline,
          requiredDispatchTime: requiredDispatch,
          requiredArrivalTime: requiredArrival,
          updatedAt: new Date(),
        })
        .where(eq(productionBatches.id, existing.id));
    } else {
      highestNum += 1;
      batchCode = `RB-${String(highestNum).padStart(3, '0')}`;
      const inserted = await db
        .insert(productionBatches)
        .values({
          batchCode,
          restaurantId: rest.id,
          locationId: loc.id,
          shiftId: shift.id,
          serviceDate: group.serviceDate,
          requiredPrepDeadline,
          requiredDispatchTime: requiredDispatch,
          requiredArrivalTime: requiredArrival,
          totalOrders: group.orderIds.size,
          totalUnits,
          totalAmountRwf,
          capacityLimit,
          capacityUtilizationPct: utilizationPct.toFixed(2),
          riskLevel,
          confirmationStatus: 'pending',
          isDemo: group.isDemo,
        })
        .returning();
      batchId = inserted[0].id;
    }

    // Aggregate product quantities cleanly
    await db.delete(productionBatchItems).where(eq(productionBatchItems.batchId, batchId));
    const aggMap = new Map<
      string,
      { productId: string; productName: string; qty: number; unitCostRwf: number; lineTotalRwf: number }
    >();
    for (const item of group.items) {
      const existingAgg = aggMap.get(item.productId);
      if (existingAgg) {
        existingAgg.qty += item.quantity;
        existingAgg.lineTotalRwf += item.unitCostRwf * item.quantity;
      } else {
        aggMap.set(item.productId, {
          productId: item.productId,
          productName: item.productNameSnapshot,
          qty: item.quantity,
          unitCostRwf: item.unitCostRwf,
          lineTotalRwf: item.unitCostRwf * item.quantity,
        });
      }
    }

    if (aggMap.size > 0) {
      await db.insert(productionBatchItems).values(
        Array.from(aggMap.values()).map((a) => ({
          batchId,
          productId: a.productId,
          productName: a.productName,
          totalQuantity: a.qty,
          unavailableQuantity: 0,
          unitCostRwf: a.unitCostRwf,
          lineTotalRwf: a.lineTotalRwf,
        })),
      );
    }

    // Preserve individual order allocations and packaging labels
    await db.delete(batchOrderAllocations).where(eq(batchOrderAllocations.batchId, batchId));
    await db.insert(batchOrderAllocations).values(
      group.items.map((item) => {
        const ord = orderMap.get(item.orderId)!;
        return {
          batchId,
          orderId: item.orderId,
          orderItemId: item.id,
          packagingLabel: `${batchCode} · ${ord.orderNumber}`,
          allocationStatus: confStatus === 'ready' ? 'ready' : confStatus === 'confirmed' ? 'confirmed' : 'allocated',
        };
      }),
    );

    // Sync risk status to affected orders so unresolved risks never disappear
    const groupOrderIds = Array.from(group.orderIds);
    await db
      .update(orders)
      .set({
        riskLevel,
        isAtRisk: riskLevel === 'red' || riskLevel === 'amber',
        updatedAt: new Date(),
      })
      .where(inArray(orders.id, groupOrderIds));

    // Rules-based automatic alert creation on capacity threshold breach
    if (utilizationPct >= rest.redThresholdPct) {
      const alertCode = `ALT-CAP-RED-${batchCode}`;
      const existingAlert = await db
        .select()
        .from(emergencyAlerts)
        .where(eq(emergencyAlerts.alertCode, alertCode));
      if (existingAlert.length === 0) {
        await db.insert(emergencyAlerts).values({
          alertCode,
          severity: 'red',
          category: 'capacity',
          title: `Red capacity alert on ${batchCode} (${rest.name})`,
          description: `Batch ${batchCode} reached ${utilizationPct.toFixed(1)}% of confirmed capacity (${totalUnits}/${capacityLimit} units), exceeding the ${rest.redThresholdPct}% red threshold.`,
          restaurantId: rest.id,
          batchId,
          affectedOrderIds: groupOrderIds,
          status: 'open',
          resolutionDeadline: requiredPrepDeadline,
          isDemo: group.isDemo,
        });
        await createNotification({
          recipientType: 'supervisor',
          recipientRef: 'all',
          eventType: 'emergency_update',
          title: `Red alert: ${batchCode} over capacity`,
          message: `${rest.name} batch for ${loc.name} (${shift.label}) is at ${utilizationPct.toFixed(0)}% capacity.`,
        });
      }
    } else if (utilizationPct >= rest.amberThresholdPct) {
      const alertCode = `ALT-CAP-AMB-${batchCode}`;
      const existingAlert = await db
        .select()
        .from(emergencyAlerts)
        .where(eq(emergencyAlerts.alertCode, alertCode));
      if (existingAlert.length === 0) {
        await db.insert(emergencyAlerts).values({
          alertCode,
          severity: 'amber',
          category: 'capacity',
          title: `Amber capacity warning on ${batchCode} (${rest.name})`,
          description: `Batch ${batchCode} is at ${utilizationPct.toFixed(1)}% of confirmed capacity (${totalUnits}/${capacityLimit} units), above the ${rest.amberThresholdPct}% amber threshold.`,
          restaurantId: rest.id,
          batchId,
          affectedOrderIds: groupOrderIds,
          status: 'open',
          resolutionDeadline: requiredPrepDeadline,
          isDemo: group.isDemo,
        });
      }
    }

    processedCount += 1;
  }

  return processedCount;
}
