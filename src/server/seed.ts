import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  locations,
  shifts,
  restaurants,
  restaurantContacts,
  products,
  productAvailability,
  employees,
  orders,
  orderItems,
  payments,
  paymentVerifications,
  refunds,
  productionBatches,
  restaurantConfirmations,
  deliveryBatches,
  deliveryAssignments,
  deliveryEvents,
  storageRecords,
  emergencyAlerts,
  notifications,
  systemSettings,
  auditLogs,
} from '../db/schema.ts';
import { OWNER_EMAIL, getTodayKigali, generateSafeLookupCode } from './constants.ts';
import { rebuildProductionBatches } from './triage.ts';

export async function seedDemoDataIfNeeded(): Promise<{ seeded: boolean; message: string }> {
  const existingLocs = await db.select().from(locations);
  const existingRests = await db.select().from(restaurants);
  const existingOrders = await db.select().from(orders);
  if (existingLocs.length > 0 || existingRests.length > 0 || existingOrders.length > 0) {
    return { seeded: false, message: 'Database already initialized.' };
  }

  const today = getTodayKigali();

  // 1. Default System Settings (platform configuration, not mock transactional records)
  await db
    .insert(systemSettings)
    .values([
      {
        settingKey: 'payment_instructions',
        settingValue: {
          mode: 'manual_verification',
          providerNote:
            'No live payment gateway is connected yet. Employees pay via MoMo/Airtel transfer and submit the transaction ID for supervisor verification. Never treat a screenshot alone as conclusive proof.',
          mtnMomoCode: '123456',
          mtnMomoName: 'Rwanda Cloud Kitchens Ltd (Pilot)',
          airtelMoneyNumber: '+250 730 000 100',
          bankAccount: 'Bank of Kigali · 00040-00000000-00',
          verificationSlaMinutes: 15,
        },
        description: 'Configurable payment instructions shown after employee order submission.',
        updatedByEmail: OWNER_EMAIL,
      },
      {
        settingKey: 'operational_rules',
        settingValue: {
          defaultLeadArrivalMinutes: 30,
          defaultDeliveryCostRwf: 500,
          defaultPackagingCostRwf: 300,
          enforcePrePaymentBeforePrep: true,
          unattendedPerishableStorageBlocked: true,
          storageSafetyPolicy:
            'Cafeteria furniture is shared and non-secure. Do not use employee lockers without explicit authorization. Microwaves are for reheating only, never storage.',
        },
        description: 'Platform-wide ordering, delivery window, and food safety rules.',
        updatedByEmail: OWNER_EMAIL,
      },
      {
        settingKey: 'platform_info',
        settingValue: {
          brandName: 'Rwanda Cloud Kitchens',
          shortName: 'RCK',
          currency: 'RWF',
          pilotPartner: 'CCI Rwanda',
          supportPhone: '+250 788 000 200',
          organizationExpansionEnabled: true,
        },
        description: 'Public platform branding and support details.',
        updatedByEmail: OWNER_EMAIL,
      },
    ])
    .onConflictDoNothing();

  // 2. Both CCI Rwanda Pilot Locations (Remera & Kacyiru)
  const insertedLocs = await db
    .insert(locations)
    .values([
      {
        code: 'remera',
        name: 'CCI Remera',
        organizationName: 'CCI Rwanda',
        address: 'KG 11 Ave, Remera, Gasabo, Kigali',
        approvedStorageNotes:
          'Ground-floor cafeteria pickup table near Reception. Direct handover preferred; keep cold drinks in insulated cooler until employee pickup.',
        allowsUnattendedPerishables: false,
        isActive: true,
        isDemo: false,
      },
      {
        code: 'kacyiru',
        name: 'CCI Kacyiru',
        organizationName: 'CCI Rwanda',
        address: 'KG 548 St, Kacyiru, Gasabo, Kigali',
        approvedStorageNotes:
          'Level 2 approved cafeteria staging shelf monitored by Floor Coordinator. Do not place meals inside microwaves or employee lockers.',
        allowsUnattendedPerishables: false,
        isActive: true,
        isDemo: false,
      },
    ])
    .returning();
  const remera = insertedLocs.find((l) => l.code === 'remera')!;

  // 3. Exactly 1 mock Shift (owner-only visibility)
  const [shift6pm] = await db
    .insert(shifts)
    .values({
      code: 'shift-6pm',
      label: '6:00 PM – 4:00 AM',
      startTime: '6:00 PM',
      endTime: '4:00 AM',
      targetArrivalTime: '5:30 PM',
      orderCutoffMinutes: 90,
      sortOrder: 1,
      isActive: true,
      isDemo: false,
    })
    .returning();

  // 4. Exactly 1 mock Restaurant + 1 Contact (owner-only visibility)
  const [spice] = await db
    .insert(restaurants)
    .values({
      code: 'remera-spice',
      name: 'Remera Spice Kitchen',
      primaryPhone: '+250788310112',
      address: 'KG 17 Ave, Remera',
      zone: 'Remera',
      prepLeadMinutes: 55,
      maxBatchCapacity: 25,
      amberThresholdPct: 75,
      redThresholdPct: 95,
      operatingHours: '09:00 – 23:30',
      packagingCostPerItem: 300,
      deliveryFeeBase: 1500,
      isActive: true,
      isDemo: false,
    })
    .returning();

  await db.insert(restaurantContacts).values({
    restaurantId: spice.id,
    contactName: 'Eric Niyonzima',
    role: 'Kitchen Lead',
    phone: '+250788310112',
    isVerified: true,
    isPrimary: true,
  });

  // 5. Mock Menu of 2 items (food + drink, owner-only visibility)
  const [pChicken] = await db
    .insert(products)
    .values({
      restaurantId: spice.id,
      name: 'Pilau, Chicken Wing, Chips & Meat Soup',
      description: 'Spiced pilau rice, crispy chicken wing, golden chips, and hot savory meat soup.',
      category: 'meal',
      imageUrl: '/src/assets/images/pilau_wings_chips_soup_1797841176490.jpg',
      priceRwf: 6000,
      costRwf: 4200,
      packagingCostRwf: 300,
      maxDailyQty: 40,
      prepMinutes: 35,
      isDailySpecial: true,
      requiresRefrigeration: false,
      isActive: true,
      isDemo: false,
    })
    .returning();

  const [pMangoJuice] = await db
    .insert(products)
    .values({
      restaurantId: spice.id,
      name: 'Mango Juice (Inyange)',
      description: 'Chilled Inyange mango fruit juice served fresh.',
      category: 'drink',
      imageUrl: '/src/assets/images/mango_juice_inyange_1797841177572.jpg',
      priceRwf: 1000,
      costRwf: 700,
      packagingCostRwf: 100,
      maxDailyQty: 50,
      prepMinutes: 5,
      isDailySpecial: false,
      requiresRefrigeration: true,
      isActive: true,
      isDemo: false,
    })
    .returning();

  await db.insert(productAvailability).values([
    {
      productId: pChicken.id,
      availableDate: today,
      remainingQty: pChicken.maxDailyQty,
      isAvailable: true,
      unavailableReason: '',
    },
    {
      productId: pMangoJuice.id,
      availableDate: today,
      remainingQty: pMangoJuice.maxDailyQty,
      isAvailable: true,
      unavailableReason: '',
    },
  ]);

  // 6. Exactly 1 mock Employee (owner-only visibility)
  const [emp] = await db
    .insert(employees)
    .values({
      fullName: 'Aline Mukamana',
      phone: '+250788101001',
      defaultLocationId: remera.id,
      organizationName: 'CCI Rwanda',
      isDemo: true,
    })
    .returning();

  // 7. Exactly 1 mock Order + 1 Order Item + 1 Payment + 1 Payment Verification + 1 Refund
  const qty = 2;
  const totalAmountRwf = pChicken.priceRwf * qty;
  const foodCostRwf = pChicken.costRwf * qty;
  const packagingCostRwf = pChicken.packagingCostRwf * qty;
  const deliveryCostRwf = 500;

  const [o1] = await db
    .insert(orders)
    .values({
      orderNumber: 'RCK-DEMO-1001',
      employeeId: emp.id,
      employeeName: emp.fullName,
      employeePhone: emp.phone,
      locationId: remera.id,
      shiftId: shift6pm.id,
      primaryRestaurantId: spice.id,
      orderStatus: 'Paid',
      paymentStatus: 'Paid',
      totalAmountRwf,
      foodCostRwf,
      packagingCostRwf,
      deliveryCostRwf,
      shiftStartTime: shift6pm.startTime,
      targetArrivalTime: shift6pm.targetArrivalTime,
      expectedDate: today,
      prepMinutesTotal: 35,
      totalRequiredMinutes: 85,
      teamDeadlineAt: new Date(Date.now() + 50 * 60 * 1000),
      isTightWindow: false,
      depositPlan: 'main_floor_cabinets',
      customerEmail: '',
      fulfillmentMethod: 'main_floor_cabinets',
      lookupCode: generateSafeLookupCode(),
      internalNotes: 'Owner-only demonstration order.',
      riskLevel: 'green',
      isAtRisk: false,
      isDemo: true,
    })
    .returning();

  await db.insert(orderItems).values({
    orderId: o1.id,
    productId: pChicken.id,
    restaurantId: spice.id,
    productNameSnapshot: pChicken.name,
    quantity: qty,
    unitPriceRwf: pChicken.priceRwf,
    unitCostRwf: pChicken.costRwf,
    packagingCostRwf: pChicken.packagingCostRwf,
    lineTotalRwf: totalAmountRwf,
  });

  const [pay] = await db
    .insert(payments)
    .values({
      orderId: o1.id,
      method: 'mtn_momo',
      amountRwf: totalAmountRwf,
      currency: 'RWF',
      referenceCode: 'MOMO-8841201',
      payerPhone: emp.phone,
      status: 'verified',
      submittedAt: new Date(),
    })
    .returning();

  await db.insert(paymentVerifications).values({
    paymentId: pay.id,
    orderId: o1.id,
    verifiedByEmail: OWNER_EMAIL,
    decision: 'verified',
    externalRefChecked: true,
    notes: 'Owner-only demo verification against MoMo ledger.',
  });

  await db.insert(refunds).values({
    orderId: o1.id,
    paymentId: pay.id,
    amountRwf: 4500,
    reason: 'Owner-only demo partial refund request.',
    status: 'pending',
  });

  // 8. Exactly 1 mock Production Batch (generated deterministically from the 1 paid demo order)
  await rebuildProductionBatches(today);

  const [batch] = await db.select().from(productionBatches);
  if (batch) {
    await db
      .update(productionBatches)
      .set({
        confirmationStatus: 'confirmed',
        estimatedReadyTime: '4:50 PM',
        lastContactedAt: new Date(),
        lastContactOutcome: 'confirmed',
        isDemo: true,
      })
      .where(eq(productionBatches.id, batch.id));

    await db.insert(restaurantConfirmations).values({
      batchId: batch.id,
      restaurantId: spice.id,
      recordedByEmail: OWNER_EMAIL,
      channel: 'phone_call',
      outcome: 'confirmed',
      estimatedCompletionTime: '4:50 PM',
      notes: 'Owner-only demo confirmation log.',
    });
  }

  // 9. Exactly 1 mock Emergency Alert
  await db
    .insert(emergencyAlerts)
    .values({
      alertCode: 'ALT-DEMO-RED-001',
      severity: 'red',
      category: 'confirmation_delay',
      title: 'Delayed confirmation on evening order RCK-DEMO-1001',
      description:
        'Owner-only demo emergency alert: Dispatch buffer check for Remera Spice Kitchen.',
      restaurantId: spice.id,
      batchId: batch?.id ?? null,
      affectedOrderIds: [o1.id],
      status: 'open',
      resolutionDeadline: '4:30 PM',
      isDemo: true,
    })
    .onConflictDoNothing();

  // 10. Exactly 1 mock Delivery Batch + 1 Assignment + 1 Storage Record + 1 Delivery Event
  const [dbRem] = await db
    .insert(deliveryBatches)
    .values({
      deliveryCode: 'DB-DEMO-REM-01',
      locationId: remera.id,
      shiftId: shift6pm.id,
      serviceDate: today,
      status: 'arrived',
      assignedDriverName: 'Jean Baptiste N.',
      assignedDriverPhone: '+250788600991',
      dispatchedAt: new Date(Date.now() - 45 * 60000),
      arrivedAt: new Date(Date.now() - 15 * 60000),
      receivedByName: 'Marie C.',
      receivedByRole: 'Site Coordinator',
      storageLocation: 'Ground-floor Cafeteria Pickup Table',
      safetyNotes: 'Owner-only demo record. Insulated bag verified; not placed in lockers or microwave.',
      isDemo: true,
    })
    .returning();

  await db.insert(deliveryAssignments).values({
    deliveryBatchId: dbRem.id,
    orderId: o1.id,
    fulfillmentMethod: 'approved_storage',
    collectionStatus: 'stored',
  });

  await db.insert(storageRecords).values({
    deliveryBatchId: dbRem.id,
    orderId: o1.id,
    locationId: remera.id,
    storageAreaName: 'Main Floor Cafeteria Cabinets',
    cabinetPosition: 'Cabinet A1, middle shelf',
    cabinetImageDataUrl: '',
    acceptedByPerson: 'Marie C. (Site Coordinator)',
    isRefrigerated: false,
    temperatureCheckNote: 'Hot insulated carrier verified at handover',
    safetyConfirmed: true,
    notes: 'Owner-only demo storage record.',
  });

  await db.insert(deliveryEvents).values({
    deliveryBatchId: dbRem.id,
    orderId: o1.id,
    eventType: 'stored',
    description: 'Order RCK-DEMO-1001 deposited at Ground-floor Cafeteria Pickup Table.',
    recordedByEmail: OWNER_EMAIL,
  });

  // 11. Exactly 1 mock Notification
  await db.insert(notifications).values({
    recipientType: 'admin',
    recipientRef: OWNER_EMAIL,
    orderId: o1.id,
    eventType: 'payment_verified',
    title: 'Demo order payment verified',
    message: 'RCK-DEMO-1001 (RWF 9,000) is verified and scheduled for CCI Remera (5:30 PM arrival).',
  });

  // 12. Exactly 1 mock Audit Log
  await db.insert(auditLogs).values({
    actorEmail: 'system',
    actorRole: 'system',
    action: 'SEED_DEMO_DATA',
    entityType: 'platform',
    entityId: 'rck-pilot',
    newValue: { perResourceDemoCount: 1, visibleTo: OWNER_EMAIL },
    reason: 'Single owner-only mock record seeded per section.',
  });

  return { seeded: true, message: 'Single owner-only mock record initialized per section.' };
}

export async function clearDemoTransactionalData(actorEmail: string) {
  await db.delete(emergencyAlerts).where(eq(emergencyAlerts.isDemo, true));
  await db.delete(deliveryBatches).where(eq(deliveryBatches.isDemo, true));
  await db.delete(productionBatches).where(eq(productionBatches.isDemo, true));
  await db.delete(orders).where(eq(orders.isDemo, true));
  await db.delete(employees).where(eq(employees.isDemo, true));
  await db.insert(auditLogs).values({
    actorEmail,
    actorRole: 'super_admin',
    action: 'CLEAR_DEMO_DATA',
    entityType: 'platform',
    entityId: 'demo-records',
    reason: 'Removed demonstration orders, batches, deliveries, alerts, and employees.',
  });
}
