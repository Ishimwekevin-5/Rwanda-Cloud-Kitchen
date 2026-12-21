import {
  boolean,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

// 1. Users (synced with Firebase Auth)
export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull().unique(),
  fullName: text('full_name').notNull().default(''),
  phone: text('phone').notNull().default(''),
  isActive: boolean('is_active').notNull().default(true),
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 2. User Roles (RBAC — owner-only super_admin enforced server-side)
export const userRoles = pgTable('user_roles', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  role: text('role').notNull(), // 'super_admin' | 'supervisor' | 'restaurant_partner' | 'delivery_staff' | 'employee'
  assignedLocationIds: jsonb('assigned_location_ids').$type<string[]>().default([]).notNull(),
  assignedRestaurantIds: jsonb('assigned_restaurant_ids').$type<string[]>().default([]).notNull(),
  assignedByEmail: text('assigned_by_email').notNull().default(''),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 3. Locations (CCI Remera, CCI Kacyiru, expandable)
export const locations = pgTable('locations', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  organizationName: text('organization_name').notNull().default('CCI Rwanda'),
  address: text('address').notNull().default(''),
  approvedStorageNotes: text('approved_storage_notes').notNull().default(''),
  allowsUnattendedPerishables: boolean('allows_unattended_perishables').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 4. Shifts (4 initial shifts, configurable target arrival & cutoffs)
export const shifts = pgTable('shifts', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: text('code').notNull().unique(),
  label: text('label').notNull(),
  startTime: text('start_time').notNull(),
  endTime: text('end_time').notNull(),
  targetArrivalTime: text('target_arrival_time').notNull(),
  orderCutoffMinutes: integer('order_cutoff_minutes').notNull().default(90),
  sortOrder: integer('sort_order').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 5. Employees (no login required to place an order)
export const employees = pgTable('employees', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
  fullName: text('full_name').notNull(),
  phone: text('phone').notNull(),
  defaultLocationId: uuid('default_location_id').references(() => locations.id, {
    onDelete: 'set null',
  }),
  organizationName: text('organization_name').notNull().default('CCI Rwanda'),
  isActive: boolean('is_active').notNull().default(true),
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 6. Restaurants
export const restaurants = pgTable('restaurants', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  primaryPhone: text('primary_phone').notNull(),
  address: text('address').notNull().default(''),
  zone: text('zone').notNull().default('Kigali'),
  prepLeadMinutes: integer('prep_lead_minutes').notNull().default(60),
  maxBatchCapacity: integer('max_batch_capacity').notNull().default(30),
  amberThresholdPct: integer('amber_threshold_pct').notNull().default(75),
  redThresholdPct: integer('red_threshold_pct').notNull().default(95),
  operatingHours: text('operating_hours').notNull().default('09:00 – 23:30'),
  backupRestaurantId: uuid('backup_restaurant_id'),
  packagingCostPerItem: integer('packaging_cost_per_item').notNull().default(300),
  deliveryFeeBase: integer('delivery_fee_base').notNull().default(1500),
  isActive: boolean('is_active').notNull().default(true),
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 7. Restaurant Contacts (verified phone directory)
export const restaurantContacts = pgTable('restaurant_contacts', {
  id: uuid('id').defaultRandom().primaryKey(),
  restaurantId: uuid('restaurant_id')
    .references(() => restaurants.id, { onDelete: 'cascade' })
    .notNull(),
  contactName: text('contact_name').notNull(),
  role: text('role').notNull().default('Kitchen Manager'),
  phone: text('phone').notNull(),
  isVerified: boolean('is_verified').notNull().default(false),
  isPrimary: boolean('is_primary').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 8. Products (Menu items)
export const products = pgTable('products', {
  id: uuid('id').defaultRandom().primaryKey(),
  restaurantId: uuid('restaurant_id')
    .references(() => restaurants.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  category: text('category').notNull().default('meal'), // 'meal' | 'wrap' | 'drink' | 'side'
  imageUrl: text('image_url').notNull().default(''),
  priceRwf: integer('price_rwf').notNull(),
  costRwf: integer('cost_rwf').notNull(),
  packagingCostRwf: integer('packaging_cost_rwf').notNull().default(300),
  maxDailyQty: integer('max_daily_qty').notNull().default(50),
  prepMinutes: integer('prep_minutes').notNull().default(30),
  isDailySpecial: boolean('is_daily_special').notNull().default(false),
  requiresRefrigeration: boolean('requires_refrigeration').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 9. Product Availability
export const productAvailability = pgTable('product_availability', {
  id: uuid('id').defaultRandom().primaryKey(),
  productId: uuid('product_id')
    .references(() => products.id, { onDelete: 'cascade' })
    .notNull(),
  availableDate: text('available_date').notNull(), // YYYY-MM-DD
  remainingQty: integer('remaining_qty').notNull().default(50),
  isAvailable: boolean('is_available').notNull().default(true),
  unavailableReason: text('unavailable_reason').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 10. Orders
export const orders = pgTable('orders', {
  id: uuid('id').defaultRandom().primaryKey(),
  orderNumber: text('order_number').notNull().unique(),
  employeeId: uuid('employee_id')
    .references(() => employees.id, { onDelete: 'restrict' })
    .notNull(),
  employeeName: text('employee_name').notNull(),
  employeePhone: text('employee_phone').notNull(),
  locationId: uuid('location_id')
    .references(() => locations.id, { onDelete: 'restrict' })
    .notNull(),
  shiftId: uuid('shift_id').references(() => shifts.id, { onDelete: 'set null' }),
  primaryRestaurantId: uuid('primary_restaurant_id')
    .references(() => restaurants.id, { onDelete: 'restrict' })
    .notNull(),
  orderStatus: text('order_status').notNull().default('Awaiting payment'),
  paymentStatus: text('payment_status').notNull().default('Awaiting payment'),
  totalAmountRwf: integer('total_amount_rwf').notNull().default(0),
  foodCostRwf: integer('food_cost_rwf').notNull().default(0),
  packagingCostRwf: integer('packaging_cost_rwf').notNull().default(0),
  deliveryCostRwf: integer('delivery_cost_rwf').notNull().default(500),
  shiftStartTime: text('shift_start_time').notNull().default(''),
  targetArrivalTime: text('target_arrival_time').notNull().default(''),
  expectedDate: text('expected_date').notNull(), // YYYY-MM-DD
  prepMinutesTotal: integer('prep_minutes_total').notNull().default(30),
  totalRequiredMinutes: integer('total_required_minutes').notNull().default(80),
  teamDeadlineAt: timestamp('team_deadline_at'),
  isTightWindow: boolean('is_tight_window').notNull().default(false),
  depositPlan: text('deposit_plan').notNull().default('direct_handover'), // 'direct_handover' | 'main_floor_cabinets'
  customerEmail: text('customer_email').notNull().default(''),
  reminderSentAt: timestamp('reminder_sent_at'),
  teamAlertSentAt: timestamp('team_alert_sent_at'),
  fulfillmentMethod: text('fulfillment_method').notNull().default('direct_handover'), // 'direct_handover' | 'approved_storage' | 'main_floor_cabinets'
  lookupCode: text('lookup_code').notNull(),
  internalNotes: text('internal_notes').notNull().default(''),
  cancelReason: text('cancel_reason').notNull().default(''),
  isAtRisk: boolean('is_at_risk').notNull().default(false),
  riskLevel: text('risk_level').notNull().default('green'), // 'green' | 'amber' | 'red'
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 11. Order Items
export const orderItems = pgTable('order_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  orderId: uuid('order_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull(),
  productId: uuid('product_id')
    .references(() => products.id, { onDelete: 'restrict' })
    .notNull(),
  restaurantId: uuid('restaurant_id')
    .references(() => restaurants.id, { onDelete: 'restrict' })
    .notNull(),
  productNameSnapshot: text('product_name_snapshot').notNull(),
  quantity: integer('quantity').notNull(),
  unitPriceRwf: integer('unit_price_rwf').notNull(),
  unitCostRwf: integer('unit_cost_rwf').notNull(),
  packagingCostRwf: integer('packaging_cost_rwf').notNull().default(300),
  lineTotalRwf: integer('line_total_rwf').notNull(),
  substitutionApproved: boolean('substitution_approved').notNull().default(false),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 12. Payments
export const payments = pgTable('payments', {
  id: uuid('id').defaultRandom().primaryKey(),
  orderId: uuid('order_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull(),
  method: text('method').notNull().default('mtn_momo'), // 'mtn_momo' | 'airtel_money' | 'bank_transfer'
  amountRwf: integer('amount_rwf').notNull(),
  currency: text('currency').notNull().default('RWF'),
  referenceCode: text('reference_code').notNull().default(''),
  payerPhone: text('payer_phone').notNull().default(''),
  status: text('status').notNull().default('pending'), // 'pending' | 'under_review' | 'verified' | 'rejected' | 'refund_pending' | 'refunded'
  submittedAt: timestamp('submitted_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 13. Payment Verifications
export const paymentVerifications = pgTable('payment_verifications', {
  id: uuid('id').defaultRandom().primaryKey(),
  paymentId: uuid('payment_id')
    .references(() => payments.id, { onDelete: 'cascade' })
    .notNull(),
  orderId: uuid('order_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull(),
  verifiedByUserId: uuid('verified_by_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  verifiedByEmail: text('verified_by_email').notNull(),
  decision: text('decision').notNull(), // 'verified' | 'rejected' | 'flagged'
  externalRefChecked: boolean('external_ref_checked').notNull().default(false),
  notes: text('notes').notNull().default(''),
  verifiedAt: timestamp('verified_at').defaultNow().notNull(),
});

// 14. Production Batches (clustered by restaurant, location, shift, date)
export const productionBatches = pgTable('production_batches', {
  id: uuid('id').defaultRandom().primaryKey(),
  batchCode: text('batch_code').notNull().unique(),
  restaurantId: uuid('restaurant_id')
    .references(() => restaurants.id, { onDelete: 'restrict' })
    .notNull(),
  locationId: uuid('location_id')
    .references(() => locations.id, { onDelete: 'restrict' })
    .notNull(),
  shiftId: uuid('shift_id')
    .references(() => shifts.id, { onDelete: 'restrict' })
    .notNull(),
  serviceDate: text('service_date').notNull(),
  requiredPrepDeadline: text('required_prep_deadline').notNull().default(''),
  requiredDispatchTime: text('required_dispatch_time').notNull().default(''),
  requiredArrivalTime: text('required_arrival_time').notNull().default(''),
  totalOrders: integer('total_orders').notNull().default(0),
  totalUnits: integer('total_units').notNull().default(0),
  totalAmountRwf: integer('total_amount_rwf').notNull().default(0),
  capacityLimit: integer('capacity_limit').notNull().default(30),
  capacityUtilizationPct: numeric('capacity_utilization_pct', { precision: 6, scale: 2 })
    .notNull()
    .default('0'),
  riskLevel: text('risk_level').notNull().default('green'), // 'green' | 'amber' | 'red'
  confirmationStatus: text('confirmation_status').notNull().default('pending'), // 'pending' | 'confirmed' | 'delayed' | 'capacity_insufficient' | 'item_unavailable' | 'rejected' | 'ready' | 'escalated'
  estimatedReadyTime: text('estimated_ready_time').notNull().default(''),
  lastContactedAt: timestamp('last_contacted_at'),
  lastContactOutcome: text('last_contact_outcome').notNull().default(''),
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 15. Production Batch Items (aggregated product counts)
export const productionBatchItems = pgTable('production_batch_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  batchId: uuid('batch_id')
    .references(() => productionBatches.id, { onDelete: 'cascade' })
    .notNull(),
  productId: uuid('product_id')
    .references(() => products.id, { onDelete: 'restrict' })
    .notNull(),
  productName: text('product_name').notNull(),
  totalQuantity: integer('total_quantity').notNull().default(0),
  unavailableQuantity: integer('unavailable_quantity').notNull().default(0),
  unitCostRwf: integer('unit_cost_rwf').notNull().default(0),
  lineTotalRwf: integer('line_total_rwf').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 16. Batch Order Allocations (retaining every individual order record)
export const batchOrderAllocations = pgTable('batch_order_allocations', {
  id: uuid('id').defaultRandom().primaryKey(),
  batchId: uuid('batch_id')
    .references(() => productionBatches.id, { onDelete: 'cascade' })
    .notNull(),
  orderId: uuid('order_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull(),
  orderItemId: uuid('order_item_id')
    .references(() => orderItems.id, { onDelete: 'cascade' })
    .notNull(),
  packagingLabel: text('packaging_label').notNull(),
  allocationStatus: text('allocation_status').notNull().default('allocated'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 17. Restaurant Confirmations (phone calls & portal responses)
export const restaurantConfirmations = pgTable('restaurant_confirmations', {
  id: uuid('id').defaultRandom().primaryKey(),
  batchId: uuid('batch_id')
    .references(() => productionBatches.id, { onDelete: 'cascade' })
    .notNull(),
  restaurantId: uuid('restaurant_id')
    .references(() => restaurants.id, { onDelete: 'cascade' })
    .notNull(),
  recordedByEmail: text('recorded_by_email').notNull(),
  channel: text('channel').notNull().default('phone_call'), // 'phone_call' | 'restaurant_portal' | 'in_person'
  outcome: text('outcome').notNull(), // 'confirmed' | 'no_answer' | 'delayed' | 'capacity_insufficient' | 'item_unavailable' | 'rejected' | 'escalated' | 'ready'
  estimatedCompletionTime: text('estimated_completion_time').notNull().default(''),
  unavailableProductsNote: text('unavailable_products_note').notNull().default(''),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 18. Delivery Batches
export const deliveryBatches = pgTable('delivery_batches', {
  id: uuid('id').defaultRandom().primaryKey(),
  deliveryCode: text('delivery_code').notNull().unique(),
  locationId: uuid('location_id')
    .references(() => locations.id, { onDelete: 'restrict' })
    .notNull(),
  shiftId: uuid('shift_id')
    .references(() => shifts.id, { onDelete: 'restrict' })
    .notNull(),
  serviceDate: text('service_date').notNull(),
  status: text('status').notNull().default('pending'), // 'pending' | 'packed' | 'dispatched' | 'arrived' | 'completed' | 'delayed' | 'failed'
  assignedDriverName: text('assigned_driver_name').notNull().default(''),
  assignedDriverPhone: text('assigned_driver_phone').notNull().default(''),
  dispatchedAt: timestamp('dispatched_at'),
  arrivedAt: timestamp('arrived_at'),
  receivedByName: text('received_by_name').notNull().default(''),
  receivedByRole: text('received_by_role').notNull().default(''),
  storageLocation: text('storage_location').notNull().default(''),
  safetyNotes: text('safety_notes').notNull().default(''),
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 19. Delivery Assignments
export const deliveryAssignments = pgTable('delivery_assignments', {
  id: uuid('id').defaultRandom().primaryKey(),
  deliveryBatchId: uuid('delivery_batch_id')
    .references(() => deliveryBatches.id, { onDelete: 'cascade' })
    .notNull(),
  orderId: uuid('order_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull(),
  fulfillmentMethod: text('fulfillment_method').notNull().default('direct_handover'),
  collectionStatus: text('collection_status').notNull().default('pending'), // 'pending' | 'stored' | 'collected' | 'failed' | 'delayed'
  collectedAt: timestamp('collected_at'),
  collectedBy: text('collected_by').notNull().default(''),
  failureReason: text('failure_reason').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 20. Delivery Events
export const deliveryEvents = pgTable('delivery_events', {
  id: uuid('id').defaultRandom().primaryKey(),
  deliveryBatchId: uuid('delivery_batch_id')
    .references(() => deliveryBatches.id, { onDelete: 'cascade' })
    .notNull(),
  orderId: uuid('order_id').references(() => orders.id, { onDelete: 'set null' }),
  eventType: text('event_type').notNull(),
  description: text('description').notNull(),
  recordedByEmail: text('recorded_by_email').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 21. Storage Records (Approved cafeteria storage placements)
export const storageRecords = pgTable('storage_records', {
  id: uuid('id').defaultRandom().primaryKey(),
  deliveryBatchId: uuid('delivery_batch_id')
    .references(() => deliveryBatches.id, { onDelete: 'cascade' })
    .notNull(),
  orderId: uuid('order_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull(),
  locationId: uuid('location_id')
    .references(() => locations.id, { onDelete: 'restrict' })
    .notNull(),
  storageAreaName: text('storage_area_name').notNull(),
  cabinetPosition: text('cabinet_position').notNull().default(''),
  cabinetImageDataUrl: text('cabinet_image_data_url').notNull().default(''),
  acceptedByPerson: text('accepted_by_person').notNull(),
  isRefrigerated: boolean('is_refrigerated').notNull().default(false),
  temperatureCheckNote: text('temperature_check_note').notNull().default(''),
  safetyConfirmed: boolean('safety_confirmed').notNull().default(false),
  depositedAt: timestamp('deposited_at').defaultNow().notNull(),
  collectedAt: timestamp('collected_at'),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 22. Emergency Alerts (Amber / Red)
export const emergencyAlerts = pgTable('emergency_alerts', {
  id: uuid('id').defaultRandom().primaryKey(),
  alertCode: text('alert_code').notNull().unique(),
  severity: text('severity').notNull(), // 'amber' | 'red'
  category: text('category').notNull(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  restaurantId: uuid('restaurant_id').references(() => restaurants.id, { onDelete: 'set null' }),
  batchId: uuid('batch_id').references(() => productionBatches.id, { onDelete: 'set null' }),
  affectedOrderIds: jsonb('affected_order_ids').$type<string[]>().default([]).notNull(),
  assignedSupervisorId: uuid('assigned_supervisor_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  assignedSupervisorEmail: text('assigned_supervisor_email').notNull().default(''),
  status: text('status').notNull().default('open'), // 'open' | 'acknowledged' | 'in_progress' | 'escalated' | 'resolved'
  acknowledgedAt: timestamp('acknowledged_at'),
  acknowledgedByEmail: text('acknowledged_by_email').notNull().default(''),
  resolutionCommitment: text('resolution_commitment').notNull().default(''),
  resolutionDeadline: text('resolution_deadline').notNull().default(''),
  escalationTime: timestamp('escalation_time'),
  resolutionDetails: text('resolution_details').notNull().default(''),
  closedAt: timestamp('closed_at'),
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 23. Emergency Reviews (commitment logs & backup approvals)
export const emergencyReviews = pgTable('emergency_reviews', {
  id: uuid('id').defaultRandom().primaryKey(),
  alertId: uuid('alert_id')
    .references(() => emergencyAlerts.id, { onDelete: 'cascade' })
    .notNull(),
  reviewerEmail: text('reviewer_email').notNull(),
  actionType: text('action_type').notNull(), // 'acknowledge' | 'commitment' | 'reassignment_proposal' | 'escalate' | 'resolve'
  commitmentNote: text('commitment_note').notNull().default(''),
  newEta: text('new_eta').notNull().default(''),
  backupRestaurantId: uuid('backup_restaurant_id').references(() => restaurants.id, {
    onDelete: 'set null',
  }),
  approvalStatus: text('approval_status').notNull().default('pending'), // 'pending' | 'approved' | 'rejected'
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 24. Refunds
export const refunds = pgTable('refunds', {
  id: uuid('id').defaultRandom().primaryKey(),
  orderId: uuid('order_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull(),
  paymentId: uuid('payment_id').references(() => payments.id, { onDelete: 'set null' }),
  amountRwf: integer('amount_rwf').notNull(),
  reason: text('reason').notNull(),
  status: text('status').notNull().default('pending'), // 'pending' | 'approved' | 'processed' | 'rejected'
  processedByEmail: text('processed_by_email').notNull().default(''),
  processedAt: timestamp('processed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 25. Notifications (In-app foundation)
export const notifications = pgTable('notifications', {
  id: uuid('id').defaultRandom().primaryKey(),
  recipientType: text('recipient_type').notNull(), // 'employee' | 'admin' | 'supervisor' | 'restaurant'
  recipientRef: text('recipient_ref').notNull(),
  orderId: uuid('order_id').references(() => orders.id, { onDelete: 'cascade' }),
  eventType: text('event_type').notNull(),
  title: text('title').notNull(),
  message: text('message').notNull(),
  isRead: boolean('is_read').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 26. Audit Logs
export const auditLogs = pgTable('audit_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  actorEmail: text('actor_email').notNull(),
  actorRole: text('actor_role').notNull(),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull(),
  previousValue: jsonb('previous_value'),
  newValue: jsonb('new_value'),
  reason: text('reason').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 27. System Settings
export const systemSettings = pgTable('system_settings', {
  id: uuid('id').defaultRandom().primaryKey(),
  settingKey: text('setting_key').notNull().unique(),
  settingValue: jsonb('setting_value').notNull(),
  description: text('description').notNull().default(''),
  updatedByEmail: text('updated_by_email').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});
