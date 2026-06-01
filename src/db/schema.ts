import { pgTable, serial, varchar, text, timestamp, boolean, integer, decimal, jsonb, foreignKey, uuid, pgEnum, index } from 'drizzle-orm/pg-core';
import { relations } from 'drizzle-orm';

export const userRoleEnum = pgEnum('user_role', ['admin', 'owner', 'receptionist', 'service_advisor', 'mechanic', 'customer', 'accountant']);
export const approvalStatusEnum = pgEnum('approval_status', ['pending', 'approved', 'rejected', 'expired', 'cancelled']);
export const approvalTriggerEnum = pgEnum('approval_trigger', ['amount_threshold', 'status_change', 'discount_threshold', 'part_addition', 'labor_change']);
export const skillLevelEnum = pgEnum('skill_level', ['beginner', 'intermediate', 'advanced', 'expert', 'master']);
export const alertTypeEnum = pgEnum('alert_type', ['mileage_based', 'time_based', 'pattern_based', 'obd_code']);
export const alertSeverityEnum = pgEnum('alert_severity', ['low', 'medium', 'high', 'critical']);
export const alertStatusEnum = pgEnum('alert_status', ['active', 'dismissed', 'completed']);
export const workOrderStatusEnum = pgEnum('work_order_status', ['draft', 'pending_approval', 'approved', 'in_progress', 'on_hold', 'quality_check', 'completed', 'invoiced', 'paid', 'cancelled']);
export const priorityEnum = pgEnum('priority', ['low', 'normal', 'high', 'urgent']);
export const vehicleStatusEnum = pgEnum('vehicle_status', ['active', 'in_shop', 'waiting_parts', 'completed', 'delivered']);

// Tenants (Shops)
export const tenants = pgTable('tenants', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: varchar('name', { length: 255 }).notNull(),
  slug: varchar('slug', { length: 100 }).notNull().unique(),
  logo: text('logo'),
  address: text('address'),
  phone: varchar('phone', { length: 50 }),
  email: varchar('email', { length: 255 }),
  taxId: varchar('tax_id', { length: 100 }),
  currency: varchar('currency', { length: 3 }).default('USD').notNull(),
  timezone: varchar('timezone', { length: 50 }).default('America/Mexico_City').notNull(),
  plan: varchar('plan', { length: 50 }).default('starter').notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  maxUsers: integer('max_users').default(3).notNull(),
  maxLocations: integer('max_locations').default(1).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// Users
export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  email: varchar('email', { length: 255 }).notNull(),
  password: text('password').notNull(),
  firstName: varchar('first_name', { length: 100 }).notNull(),
  lastName: varchar('last_name', { length: 100 }).notNull(),
  role: userRoleEnum('role').notNull(),
  phone: varchar('phone', { length: 50 }),
  avatar: text('avatar'),
  hourlyRate: decimal('hourly_rate', { precision: 10, scale: 2 }),
  isActive: boolean('is_active').default(true).notNull(),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  tenantEmailIdx: { columns: [table.tenantId, table.email], unique: true },
}));

// Customers
export const customers = pgTable('customers', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  firstName: varchar('first_name', { length: 100 }).notNull(),
  lastName: varchar('last_name', { length: 100 }).notNull(),
  email: varchar('email', { length: 255 }),
  phone: varchar('phone', { length: 50 }).notNull(),
  phoneSecondary: varchar('phone_secondary', { length: 50 }),
  whatsappNumber: varchar('whatsapp_number', { length: 50 }),
  address: text('address'),
  city: varchar('city', { length: 100 }),
  state: varchar('state', { length: 100 }),
  zipCode: varchar('zip_code', { length: 20 }),
  taxId: varchar('tax_id', { length: 100 }),
  notes: text('notes'),
  loyaltyPoints: integer('loyalty_points').default(0),
  totalSpent: decimal('total_spent', { precision: 12, scale: 2 }).default('0'),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// Vehicles
export const vehicles = pgTable('vehicles', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  customerId: uuid('customer_id').notNull().references(() => customers.id),
  make: varchar('make', { length: 100 }).notNull(),
  model: varchar('model', { length: 100 }).notNull(),
  year: integer('year').notNull(),
  vin: varchar('vin', { length: 17 }),
  licensePlate: varchar('license_plate', { length: 20 }),
  color: varchar('color', { length: 50 }),
  engineType: varchar('engine_type', { length: 50 }),
  transmission: varchar('transmission', { length: 50 }),
  mileage: integer('mileage'),
  currentMileage: integer('current_mileage'),
  lastServiceDate: timestamp('last_service_date', { withTimezone: true }),
  nextServiceDate: timestamp('next_service_date', { withTimezone: true }),
  status: vehicleStatusEnum('status').default('active').notNull(),
  notes: text('notes'),
  obdDeviceId: varchar('obd_device_id', { length: 100 }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// Work Orders (The core entity)
export const workOrders = pgTable('work_orders', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  woNumber: varchar('wo_number', { length: 50 }).notNull(),
  customerId: uuid('customer_id').notNull().references(() => customers.id),
  vehicleId: uuid('vehicle_id').notNull().references(() => vehicles.id),
  serviceAdvisorId: uuid('service_advisor_id').references(() => users.id),
  assignedTo: uuid('assigned_to').references(() => users.id),
  status: workOrderStatusEnum('status').default('draft').notNull(),
  priority: priorityEnum('priority').default('normal').notNull(),
  title: varchar('title', { length: 255 }).notNull(),
  description: text('description'),
  customerConcerns: text('customer_concerns'),
  diagnosis: text('diagnosis'),
  recommendedActions: text('recommended_actions'),
  estimatedLaborHours: decimal('estimated_labor_hours', { precision: 8, scale: 2 }),
  actualLaborHours: decimal('actual_labor_hours', { precision: 8, scale: 2 }),
  laborRate: decimal('labor_rate', { precision: 10, scale: 2 }),
  partsTotal: decimal('parts_total', { precision: 12, scale: 2 }).default('0'),
  laborTotal: decimal('labor_total', { precision: 12, scale: 2 }).default('0'),
  subtotal: decimal('subtotal', { precision: 12, scale: 2 }).default('0'),
  taxAmount: decimal('tax_amount', { precision: 12, scale: 2 }).default('0'),
  discountAmount: decimal('discount_amount', { precision: 12, scale: 2 }).default('0'),
  total: decimal('total', { precision: 12, scale: 2 }).default('0'),
  profit: decimal('profit', { precision: 12, scale: 2 }).default('0'),
  profitMargin: decimal('profit_margin', { precision: 5, scale: 2 }),
  
  // Timeline
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  estimatedStartDate: timestamp('estimated_start_date', { withTimezone: true }),
  estimatedCompletionDate: timestamp('estimated_completion_date', { withTimezone: true }),
  startedAt: timestamp('started_at', { withTimezone: true }),
  completedAt: timestamp('completed_at', { withTimezone: true }),
  deliveredAt: timestamp('delivered_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  tenantWoIdx: { columns: [table.tenantId, table.woNumber], unique: true },
}));

// Work Order Items (Line items for parts/services)
export const workOrderItems = pgTable('work_order_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  workOrderId: uuid('work_order_id').notNull().references(() => workOrders.id),
  type: varchar('type', { length: 20 }).notNull(), // 'labor', 'part', 'service_package'
  description: text('description').notNull(),
  quantity: decimal('quantity', { precision: 10, scale: 3 }).default('1').notNull(),
  unitCost: decimal('unit_cost', { precision: 12, scale: 2 }).default('0'),
  unitPrice: decimal('unit_price', { precision: 12, scale: 2 }).default('0').notNull(),
  totalPrice: decimal('total_price', { precision: 12, scale: 2 }).default('0').notNull(),
  supplierName: varchar('supplier_name', { length: 255 }),
  partNumber: varchar('part_number', { length: 100 }),
  isBillable: boolean('is_billable').default(true).notNull(),
  discountPercent: decimal('discount_percent', { precision: 5, scale: 2 }).default('0'),
  discountAmount: decimal('discount_amount', { precision: 12, scale: 2 }).default('0'),
  taxPercent: decimal('tax_percent', { precision: 5, scale: 2 }).default('0'),
  taxAmount: decimal('tax_amount', { precision: 12, scale: 2 }).default('0'),
  sortOrder: integer('sort_order').default(0),
  mechanicId: uuid('mechanic_id').references(() => users.id),
  status: varchar('status', { length: 30 }).default('pending'),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// Digital Vehicle Inspections
export const inspections = pgTable('inspections', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  workOrderId: uuid('work_order_id').references(() => workOrders.id),
  vehicleId: uuid('vehicle_id').notNull().references(() => vehicles.id),
  mechanicId: uuid('mechanic_id').references(() => users.id),
  templateName: varchar('template_name', { length: 255 }).notNull(),
  status: varchar('status', { length: 30 }).default('in_progress').notNull(),
  overallScore: integer('overall_score'),
  findings: jsonb('findings').default([]),
  recommendations: text('recommendations'),
  customerApproved: boolean('customer_approved').default(false),
  customerApprovedAt: timestamp('customer_approved_at', { withTimezone: true }),
  photos: jsonb('photos').default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// Inventory
export const inventoryItems = pgTable('inventory_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  sku: varchar('sku', { length: 100 }),
  name: varchar('name', { length: 255 }).notNull(),
  description: text('description'),
  category: varchar('category', { length: 100 }),
  brand: varchar('brand', { length: 100 }),
  supplier: varchar('supplier', { length: 255 }),
  partNumber: varchar('part_number', { length: 100 }),
  location: varchar('location', { length: 100 }),
  quantityOnHand: decimal('quantity_on_hand', { precision: 10, scale: 2 }).default('0'),
  quantityReserved: decimal('quantity_reserved', { precision: 10, scale: 2 }).default('0'),
  reorderPoint: decimal('reorder_point', { precision: 10, scale: 2 }).default('0'),
  reorderQuantity: decimal('reorder_quantity', { precision: 10, scale: 2 }).default('0'),
  unitCost: decimal('unit_cost', { precision: 12, scale: 2 }).default('0'),
  unitPrice: decimal('unit_price', { precision: 12, scale: 2 }).default('0'),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// Appointments
export const appointments = pgTable('appointments', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  customerId: uuid('customer_id').notNull().references(() => customers.id),
  vehicleId: uuid('vehicle_id').references(() => vehicles.id),
  title: varchar('title', { length: 255 }).notNull(),
  description: text('description'),
  scheduledDate: timestamp('scheduled_date', { withTimezone: true }).notNull(),
  estimatedDuration: integer('estimated_duration'), // minutes
  bayNumber: integer('bay_number'),
  serviceType: varchar('service_type', { length: 100 }),
  status: varchar('status', { length: 30 }).default('scheduled').notNull(),
  isConfirmed: boolean('is_confirmed').default(false),
  confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
  reminderSent: boolean('reminder_sent').default(false),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// Communications (WhatsApp/SMS/Email timeline)
export const communications = pgTable('communications', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  customerId: uuid('customer_id').notNull().references(() => customers.id),
  workOrderId: uuid('work_order_id').references(() => workOrders.id),
  channel: varchar('channel', { length: 20 }).notNull(), // 'whatsapp', 'sms', 'email', 'phone', 'in_app'
  direction: varchar('direction', { length: 10 }).notNull(), // 'inbound', 'outbound'
  status: varchar('status', { length: 20 }).default('sent').notNull(),
  subject: varchar('subject', { length: 255 }),
  content: text('content').notNull(),
  attachments: jsonb('attachments').default([]),
  metadata: jsonb('metadata').default({}),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  deliveredAt: timestamp('delivered_at', { withTimezone: true }),
  readAt: timestamp('read_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// Notifications
export const notifications = pgTable('notifications', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  userId: uuid('user_id').references(() => users.id),
  title: varchar('title', { length: 255 }).notNull(),
  content: text('content').notNull(),
  type: varchar('type', { length: 50 }).notNull(), // 'work_order', 'appointment', 'inventory', 'system'
  entityId: varchar('entity_id', { length: 100 }), // ID of related entity
  entityType: varchar('entity_type', { length: 50 }), // 'work_order', 'appointment', etc.
  isRead: boolean('is_read').default(false).notNull(),
  readAt: timestamp('read_at', { withTimezone: true }),
  channel: varchar('channel', { length: 20 }).default('in_app').notNull(), // 'in_app', 'email', 'whatsapp', 'push'
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// Shop Settings
export const shopSettings = pgTable('shop_settings', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id).unique(),
  // Business info
  businessName: varchar('business_name', { length: 255 }),
  taxRate: decimal('tax_rate', { precision: 5, scale: 2 }).default('0'),
  currency: varchar('currency', { length: 3 }).default('USD'),
  // Work settings
  defaultLaborRate: decimal('default_labor_rate', { precision: 10, scale: 2 }).default('50'),
  workingHoursStart: varchar('working_hours_start', { length: 5 }).default('08:00'),
  workingHoursEnd: varchar('working_hours_end', { length: 5 }).default('18:00'),
  workingDays: jsonb('working_days').default([1, 2, 3, 4, 5]), // 0=Sunday, 6=Saturday
  bayCount: integer('bay_count').default(4),
  // Notifications
  autoNotifyCustomer: boolean('auto_notify_customer').default(true),
  notifyOnStatusChange: boolean('notify_on_status_change').default(true),
  notifyOnCompletion: boolean('notify_on_completion').default(true),
  reminderHoursBefore: integer('reminder_hours_before').default(24),
  // WhatsApp
  whatsappEnabled: boolean('whatsapp_enabled').default(false),
  whatsappApiKey: text('whatsapp_api_key'),
  whatsappPhoneNumber: varchar('whatsapp_phone_number', { length: 50 }),
  // QuickBooks
  quickbooksEnabled: boolean('quickbooks_enabled').default(false),
  quickbooksClientId: text('quickbooks_client_id'),
  quickbooksClientSecret: text('quickbooks_client_secret'),
  quickbooksRealmId: text('quickbooks_realm_id'),
  // Branding
  primaryColor: varchar('primary_color', { length: 7 }).default('#150f23'),
  accentColor: varchar('accent_color', { length: 7 }).default('#c2ef4e'),
  logoUrl: text('logo_url'),
  // Features
  enableInvoicing: boolean('enable_invoicing').default(true),
  enableDigitalInspection: boolean('enable_digital_inspection').default(true),
  enableCustomerPortal: boolean('enable_customer_portal').default(false),
  enableLoyaltyProgram: boolean('enable_loyalty_program').default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// Inventory Movement Log
export const inventoryMovements = pgTable('inventory_movements', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  inventoryItemId: uuid('inventory_item_id').notNull().references(() => inventoryItems.id),
  type: varchar('type', { length: 20 }).notNull(), // 'in', 'out', 'adjustment', 'return'
  quantity: decimal('quantity', { precision: 10, scale: 2 }).notNull(),
  unitCost: decimal('unit_cost', { precision: 12, scale: 2 }),
  referenceId: varchar('reference_id', { length: 100 }), // work order number or PO number
  referenceType: varchar('reference_type', { length: 30 }), // 'work_order', 'purchase_order', 'manual'
  reason: text('reason'),
  performedBy: uuid('performed_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// Relations
export const tenantRelations = relations(tenants, ({ many }) => ({
  users: many(users),
  customers: many(customers),
  vehicles: many(vehicles),
  workOrders: many(workOrders),
  inventory: many(inventoryItems),
  appointments: many(appointments),
  notifications: many(notifications),
  shopSettings: many(shopSettings),
}));

export const customerRelations = relations(customers, ({ many, one }) => ({
  tenant: one(tenants, { fields: [customers.tenantId], references: [tenants.id] }),
  vehicles: many(vehicles),
  workOrders: many(workOrders),
  appointments: many(appointments),
  communications: many(communications),
}));

export const vehicleRelations = relations(vehicles, ({ one, many }) => ({
  tenant: one(tenants, { fields: [vehicles.tenantId], references: [tenants.id] }),
  customer: one(customers, { fields: [vehicles.customerId], references: [customers.id] }),
  workOrders: many(workOrders),
  inspections: many(inspections),
}));

export const workOrderRelations = relations(workOrders, ({ one, many }) => ({
  tenant: one(tenants, { fields: [workOrders.tenantId], references: [tenants.id] }),
  customer: one(customers, { fields: [workOrders.customerId], references: [customers.id] }),
  vehicle: one(vehicles, { fields: [workOrders.vehicleId], references: [vehicles.id] }),
  serviceAdvisor: one(users, { fields: [workOrders.serviceAdvisorId], references: [users.id] }),
  mechanic: one(users, { fields: [workOrders.assignedTo], references: [users.id] }),
  items: many(workOrderItems),
  inspections: many(inspections),
  communications: many(communications),
}));

// Invoices
export const invoices = pgTable('invoices', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  workOrderId: uuid('work_order_id').references(() => workOrders.id),
  customerId: uuid('customer_id').notNull().references(() => customers.id),
  invoiceNumber: varchar('invoice_number', { length: 50 }).notNull(),
  status: varchar('status', { length: 30 }).default('draft').notNull(), // draft, sent, paid, overdue, cancelled
  subtotal: decimal('subtotal', { precision: 12, scale: 2 }).default('0'),
  taxAmount: decimal('tax_amount', { precision: 12, scale: 2 }).default('0'),
  discountAmount: decimal('discount_amount', { precision: 12, scale: 2 }).default('0'),
  total: decimal('total', { precision: 12, scale: 2 }).default('0'),
  amountPaid: decimal('amount_paid', { precision: 12, scale: 2 }).default('0'),
  dueDate: timestamp('due_date', { withTimezone: true }),
  paidAt: timestamp('paid_at', { withTimezone: true }),
  notes: text('notes'),
  terms: text('terms'),
  paymentMethod: varchar('payment_method', { length: 50 }),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  tenantInvoiceIdx: { columns: [table.tenantId, table.invoiceNumber], unique: true },
}));

export const invoiceItems = pgTable('invoice_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  invoiceId: uuid('invoice_id').notNull().references(() => invoices.id),
  description: text('description').notNull(),
  quantity: decimal('quantity', { precision: 10, scale: 3 }).default('1').notNull(),
  unitPrice: decimal('unit_price', { precision: 12, scale: 2 }).default('0').notNull(),
  totalPrice: decimal('total_price', { precision: 12, scale: 2 }).default('0').notNull(),
  taxPercent: decimal('tax_percent', { precision: 5, scale: 2 }).default('0'),
  taxAmount: decimal('tax_amount', { precision: 12, scale: 2 }).default('0'),
  sortOrder: integer('sort_order').default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// Inspection Photos
export const inspectionPhotos = pgTable('inspection_photos', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  inspectionId: uuid('inspection_id').notNull().references(() => inspections.id),
  workOrderId: uuid('work_order_id').references(() => workOrders.id),
  photoUrl: text('photo_url').notNull(),
  thumbnailUrl: text('thumbnail_url'),
  area: varchar('area', { length: 100 }), // e.g. 'brakes', 'engine', 'tires'
  condition: varchar('condition', { length: 20 }), // good, fair, poor, critical
  notes: text('notes'),
  aiDetected: boolean('ai_detected').default(false),
  aiNotes: text('ai_notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// Work Order Photos (general photos not tied to inspection)
export const workOrderPhotos = pgTable('work_order_photos', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  workOrderId: uuid('work_order_id').notNull().references(() => workOrders.id),
  photoUrl: text('photo_url').notNull(),
  thumbnailUrl: text('thumbnail_url'),
  caption: text('caption'),
  uploadedBy: uuid('uploaded_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// Relations continuation
export const userRelations = relations(users, ({ one, many }) => ({
  tenant: one(tenants, { fields: [users.tenantId], references: [tenants.id] }),
  assignedWorkOrders: many(workOrders, { relationName: 'mechanic' }),
  serviceAdvisorWorkOrders: many(workOrders, { relationName: 'serviceAdvisor' }),
}));

export const inspectionRelations = relations(inspections, ({ one, many }) => ({
  tenant: one(tenants, { fields: [inspections.tenantId], references: [tenants.id] }),
  workOrder: one(workOrders, { fields: [inspections.workOrderId], references: [workOrders.id] }),
  vehicle: one(vehicles, { fields: [inspections.vehicleId], references: [vehicles.id] }),
  mechanic: one(users, { fields: [inspections.mechanicId], references: [users.id] }),
  photos: many(inspectionPhotos),
}));

export const inventoryItemRelations = relations(inventoryItems, ({ one, many }) => ({
  tenant: one(tenants, { fields: [inventoryItems.tenantId], references: [tenants.id] }),
  movements: many(inventoryMovements),
}));

export const inventoryMovementRelations = relations(inventoryMovements, ({ one }) => ({
  tenant: one(tenants, { fields: [inventoryMovements.tenantId], references: [tenants.id] }),
  item: one(inventoryItems, { fields: [inventoryMovements.inventoryItemId], references: [inventoryItems.id] }),
}));

export const invoiceRelations = relations(invoices, ({ one, many }) => ({
  tenant: one(tenants, { fields: [invoices.tenantId], references: [tenants.id] }),
  workOrder: one(workOrders, { fields: [invoices.workOrderId], references: [workOrders.id] }),
  customer: one(customers, { fields: [invoices.customerId], references: [customers.id] }),
  items: many(invoiceItems),
}));

export const invoiceItemRelations = relations(invoiceItems, ({ one }) => ({
  invoice: one(invoices, { fields: [invoiceItems.invoiceId], references: [invoices.id] }),
}));

export const inspectionPhotoRelations = relations(inspectionPhotos, ({ one }) => ({
  inspection: one(inspections, { fields: [inspectionPhotos.inspectionId], references: [inspections.id] }),
  workOrder: one(workOrders, { fields: [inspectionPhotos.workOrderId], references: [workOrders.id] }),
}));

export const workOrderPhotoRelations = relations(workOrderPhotos, ({ one }) => ({
  workOrder: one(workOrders, { fields: [workOrderPhotos.workOrderId], references: [workOrders.id] }),
  uploadedByUser: one(users, { fields: [workOrderPhotos.uploadedBy], references: [users.id] }),
}));

export const workOrderItemRelations = relations(workOrderItems, ({ one }) => ({
  workOrder: one(workOrders, { fields: [workOrderItems.workOrderId], references: [workOrders.id] }),
  mechanic: one(users, { fields: [workOrderItems.mechanicId], references: [users.id] }),
}));

export const appointmentRelations = relations(appointments, ({ one }) => ({
  tenant: one(tenants, { fields: [appointments.tenantId], references: [tenants.id] }),
  customer: one(customers, { fields: [appointments.customerId], references: [customers.id] }),
  vehicle: one(vehicles, { fields: [appointments.vehicleId], references: [vehicles.id] }),
}));

export const notificationRelations = relations(notifications, ({ one }) => ({
  tenant: one(tenants, { fields: [notifications.tenantId], references: [tenants.id] }),
  user: one(users, { fields: [notifications.userId], references: [users.id] }),
}));

export const communicationRelations = relations(communications, ({ one }) => ({
  tenant: one(tenants, { fields: [communications.tenantId], references: [tenants.id] }),
  customer: one(customers, { fields: [communications.customerId], references: [customers.id] }),
  workOrder: one(workOrders, { fields: [communications.workOrderId], references: [workOrders.id] }),
}));


// AI Copilot Conversations
export const aiConversations = pgTable('ai_conversations', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  role: varchar('role', { length: 20 }).notNull(), // 'user' | 'assistant'
  content: text('content').notNull(),
  functionName: varchar('function_name', { length: 50 }),
  metadata: jsonb('metadata').default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// Photo Estimates
export const photoEstimates = pgTable('photo_estimates', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  workOrderId: uuid('work_order_id').references(() => workOrders.id),
  customerId: uuid('customer_id').notNull().references(() => customers.id),
  vehicleId: uuid('vehicle_id').references(() => vehicles.id),
  photos: jsonb('photos').default([]),
  analysis: jsonb('analysis').default({}),
  status: varchar('status', { length: 30 }).default('pending').notNull(), // pending, analyzed, generated, approved, rejected
  totalEstimate: decimal('total_estimate', { precision: 12, scale: 2 }).default('0'),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// Marketing Campaigns
export const marketingCampaigns = pgTable('marketing_campaigns', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  name: varchar('name', { length: 255 }).notNull(),
  type: varchar('type', { length: 20 }).notNull(), // 'sms' | 'email' | 'whatsapp'
  content: text('content').notNull(),
  status: varchar('status', { length: 30 }).default('draft').notNull(), // draft, scheduled, sent, cancelled
  scheduledAt: timestamp('scheduled_at', { withTimezone: true }),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  metrics: jsonb('metrics').default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// Marketing Leads
export const marketingLeads = pgTable('marketing_leads', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  customerId: uuid('customer_id').notNull().references(() => customers.id),
  source: varchar('source', { length: 100 }).notNull(),
  status: varchar('status', { length: 30 }).default('new').notNull(), // new, contacted, qualified, converted, lost
  estimatedValue: decimal('estimated_value', { precision: 12, scale: 2 }).default('0'),
  lastContact: timestamp('last_contact', { withTimezone: true }),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// Loyalty Config
export const loyaltyConfig = pgTable('loyalty_config', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id).unique(),
  pointsPerDollar: decimal('points_per_dollar', { precision: 10, scale: 2 }).default('1'),
  redemptionRate: decimal('redemption_rate', { precision: 10, scale: 2 }).default('0.01'), // $ per point
  tiers: jsonb('tiers').default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// Automation Rules
export const automationRules = pgTable('automation_rules', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  name: varchar('name', { length: 255 }).notNull(),
  trigger: varchar('trigger', { length: 50 }).notNull(), // 'mileage', 'days_since_service', 'status_change', 'lead_inactive'
  action: varchar('action', { length: 50 }).notNull(), // 'send_sms', 'send_email', 'send_whatsapp', 'request_review', 'create_reminder'
  conditions: jsonb('conditions').default({}),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// Marketing Analytics
export const marketingAnalytics = pgTable('marketing_analytics', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  campaignId: uuid('campaign_id').references(() => marketingCampaigns.id),
  date: timestamp('date', { withTimezone: true }).notNull(),
  impressions: integer('impressions').default(0),
  clicks: integer('clicks').default(0),
  conversions: integer('conversions').default(0),
  revenue: decimal('revenue', { precision: 12, scale: 2 }).default('0'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const approvalWorkflows = pgTable('approval_workflows', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  name: varchar('name', { length: 100 }).notNull(),
  description: text('description'),
  trigger: approvalTriggerEnum('trigger').notNull(),
  amountThreshold: decimal('amount_threshold', { precision: 12, scale: 2 }),
  discountThreshold: decimal('discount_threshold', { precision: 5, scale: 2 }),
  requiredRole: userRoleEnum('required_role').notNull().default('service_advisor'),
  allowedRoles: jsonb('allowed_roles').$type<string[]>().default([]),
  requiresMultipleApprovals: boolean('requires_multiple_approvals').default(false),
  requiredApprovalCount: integer('required_approval_count').default(1),
  isActive: boolean('is_active').default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  tenantIdx: index('approval_workflows_tenant_idx').on(table.tenantId),
}));

export const approvalRequests = pgTable('approval_requests', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  workflowId: uuid('workflow_id').references(() => approvalWorkflows.id),
  requestType: varchar('request_type', { length: 50 }).notNull(), // 'work_order', 'invoice', 'discount'
  requestId: uuid('request_id').notNull(), // ID of the entity being approved (work_order_id, invoice_id)
  requesterId: uuid('requester_id').notNull().references(() => users.id),
  requestedAmount: decimal('requested_amount', { precision: 12, scale: 2 }),
  description: text('description'),
  status: approvalStatusEnum('status').notNull().default('pending'),
  approverId: uuid('approver_id').references(() => users.id),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  rejectedAt: timestamp('rejected_at', { withTimezone: true }),
  rejectionReason: text('rejection_reason'),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  tenantIdx: index('approval_requests_tenant_idx').on(table.tenantId),
  statusIdx: index('approval_requests_status_idx').on(table.status),
}));

export const mechanicSkills = pgTable('mechanic_skills', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  userId: uuid('user_id').notNull().references(() => users.id),
  skillName: varchar('skill_name', { length: 100 }).notNull(),
  level: skillLevelEnum('level').notNull().default('intermediate'),
  certificationNumber: varchar('certification_number', { length: 100 }),
  certifiedBy: varchar('certified_by', { length: 100 }),
  certifiedAt: timestamp('certified_at', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  isVerified: boolean('is_verified').default(false),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  tenantIdx: index('mechanic_skills_tenant_idx').on(table.tenantId),
  userIdx: index('mechanic_skills_user_idx').on(table.userId),
}));

export const mechanicTimeLogs = pgTable('mechanic_time_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  userId: uuid('user_id').notNull().references(() => users.id),
  workOrderId: uuid('work_order_id').notNull().references(() => workOrders.id),
  workOrderItemId: uuid('work_order_item_id').references(() => workOrderItems.id),
  startTime: timestamp('start_time', { withTimezone: true }).notNull(),
  endTime: timestamp('end_time', { withTimezone: true }),
  duration: integer('duration'), // in minutes
  isPaused: boolean('is_paused').default(false),
  pauseReason: varchar('pause_reason', { length: 100 }),
  isBillable: boolean('is_billable').default(true),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  tenantIdx: index('mechanic_time_logs_tenant_idx').on(table.tenantId),
  userIdx: index('mechanic_time_logs_user_idx').on(table.userId),
  workOrderIdx: index('mechanic_time_logs_work_order_idx').on(table.workOrderId),
}));

export const mechanicAchievements = pgTable('mechanic_achievements', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  userId: uuid('user_id').notNull().references(() => users.id),
  achievementType: varchar('achievement_type', { length: 50 }).notNull(), // 'jobs_completed', 'hours_billable', 'on_time', 'zero_rework', 'customer_rating'
  achievementName: varchar('achievement_name', { length: 100 }).notNull(),
  description: text('description'),
  badge: varchar('badge', { length: 50 }), // emoji/icon
  points: integer('points').default(0),
  period: varchar('period', { length: 20 }), // 'weekly', 'monthly', 'all_time'
  periodValue: integer('period_value'), // week/month number
  metricValue: decimal('metric_value', { precision: 12, scale: 2 }), // actual value (e.g. 47 hours)
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  tenantIdx: index('mechanic_achievements_tenant_idx').on(table.tenantId),
  userIdx: index('mechanic_achievements_user_idx').on(table.userId),
}));
export const aiConversationRelations = relations(aiConversations, ({ one }) => ({
  tenant: one(tenants, { fields: [aiConversations.tenantId], references: [tenants.id] }),
  user: one(users, { fields: [aiConversations.userId], references: [users.id] }),
}));

export const photoEstimateRelations = relations(photoEstimates, ({ one }) => ({
  tenant: one(tenants, { fields: [photoEstimates.tenantId], references: [tenants.id] }),
  workOrder: one(workOrders, { fields: [photoEstimates.workOrderId], references: [workOrders.id] }),
  customer: one(customers, { fields: [photoEstimates.customerId], references: [customers.id] }),
  vehicle: one(vehicles, { fields: [photoEstimates.vehicleId], references: [vehicles.id] }),
}));

export const marketingCampaignRelations = relations(marketingCampaigns, ({ one, many }) => ({
  tenant: one(tenants, { fields: [marketingCampaigns.tenantId], references: [tenants.id] }),
  analytics: many(marketingAnalytics),
}));

export const marketingLeadRelations = relations(marketingLeads, ({ one }) => ({
  tenant: one(tenants, { fields: [marketingLeads.tenantId], references: [tenants.id] }),
  customer: one(customers, { fields: [marketingLeads.customerId], references: [customers.id] }),
}));

export const loyaltyConfigRelations = relations(loyaltyConfig, ({ one }) => ({
  tenant: one(tenants, { fields: [loyaltyConfig.tenantId], references: [tenants.id] }),
}));

export const automationRuleRelations = relations(automationRules, ({ one }) => ({
  tenant: one(tenants, { fields: [automationRules.tenantId], references: [tenants.id] }),
}));

export const marketingAnalyticsRelations = relations(marketingAnalytics, ({ one }) => ({
  tenant: one(tenants, { fields: [marketingAnalytics.tenantId], references: [tenants.id] }),
  campaign: one(marketingCampaigns, { fields: [marketingAnalytics.campaignId], references: [marketingCampaigns.id] }),
}));

export const approvalWorkflowRelations = relations(approvalWorkflows, ({ one }) => ({
  tenant: one(tenants, { fields: [approvalWorkflows.tenantId], references: [tenants.id] }),
}));

export const approvalRequestRelations = relations(approvalRequests, ({ one }) => ({
  tenant: one(tenants, { fields: [approvalRequests.tenantId], references: [tenants.id] }),
  workflow: one(approvalWorkflows, { fields: [approvalRequests.workflowId], references: [approvalWorkflows.id] }),
  requester: one(users, { fields: [approvalRequests.requesterId], references: [users.id] }),
  approver: one(users, { fields: [approvalRequests.approverId], references: [users.id] }),
}));

export const mechanicSkillRelations = relations(mechanicSkills, ({ one }) => ({
  tenant: one(tenants, { fields: [mechanicSkills.tenantId], references: [tenants.id] }),
  user: one(users, { fields: [mechanicSkills.userId], references: [users.id] }),
}));

export const mechanicTimeLogRelations = relations(mechanicTimeLogs, ({ one }) => ({
  tenant: one(tenants, { fields: [mechanicTimeLogs.tenantId], references: [tenants.id] }),
  user: one(users, { fields: [mechanicTimeLogs.userId], references: [users.id] }),
  workOrder: one(workOrders, { fields: [mechanicTimeLogs.workOrderId], references: [workOrders.id] }),
  workOrderItem: one(workOrderItems, { fields: [mechanicTimeLogs.workOrderItemId], references: [workOrderItems.id] }),
}));

export const mechanicAchievementRelations = relations(mechanicAchievements, ({ one }) => ({
  tenant: one(tenants, { fields: [mechanicAchievements.tenantId], references: [tenants.id] }),
  user: one(users, { fields: [mechanicAchievements.userId], references: [users.id] }),
}));

// Predictive Maintenance Alerts
export const predictiveMaintenanceAlerts = pgTable('predictive_maintenance_alerts', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  vehicleId: uuid('vehicle_id').notNull().references(() => vehicles.id),
  alertType: alertTypeEnum('alert_type').notNull(),
  title: varchar('title', { length: 255 }).notNull(),
  description: text('description').notNull(),
  severity: alertSeverityEnum('severity').notNull(),
  predictedService: varchar('predicted_service', { length: 100 }),
  predictedCost: decimal('predicted_cost', { precision: 12, scale: 2 }),
  recommendedActions: jsonb('recommended_actions').default([]),
  status: alertStatusEnum('status').default('active').notNull(),
  triggeredAt: timestamp('triggered_at', { withTimezone: true }).defaultNow().notNull(),
  completedAt: timestamp('completed_at', { withTimezone: true }),
  odometerAtTrigger: integer('odometer_at_trigger'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  tenantIdx: index('predictive_maintenance_alerts_tenant_idx').on(table.tenantId),
  vehicleIdx: index('predictive_maintenance_alerts_vehicle_idx').on(table.vehicleId),
  statusIdx: index('predictive_maintenance_alerts_status_idx').on(table.status),
}));

// Vehicle OBD Logs
export const vehicleOBDLogs = pgTable('vehicle_obd_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  vehicleId: uuid('vehicle_id').notNull().references(() => vehicles.id),
  obdCode: varchar('obd_code', { length: 10 }).notNull(),
  description: text('description').notNull(),
  severity: alertSeverityEnum('severity').notNull(),
  mileageAtLog: integer('mileage_at_log'),
  loggedAt: timestamp('logged_at', { withTimezone: true }).defaultNow().notNull(),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  notes: text('notes'),
}, (table) => ({
  tenantIdx: index('vehicle_obd_logs_tenant_idx').on(table.tenantId),
  vehicleIdx: index('vehicle_obd_logs_vehicle_idx').on(table.vehicleId),
}));

// Maintenance Intervals (OEM-style recommendations per make/model/year)
export const maintenanceIntervals = pgTable('maintenance_intervals', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  make: varchar('make', { length: 100 }).notNull(),
  model: varchar('model', { length: 100 }).notNull(),
  yearStart: integer('year_start'),
  yearEnd: integer('year_end'),
  serviceType: varchar('service_type', { length: 100 }).notNull(), // 'oil_change', 'brake_pads', etc.
  intervalMiles: integer('interval_miles'),
  intervalMonths: integer('interval_months'),
  description: text('description'),
  priority: varchar('priority', { length: 20 }).default('normal').notNull(), // 'low', 'normal', 'high', 'critical'
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  tenantIdx: index('maintenance_intervals_tenant_idx').on(table.tenantId),
  vehicleIdx: index('maintenance_intervals_vehicle_idx').on(table.make, table.model, table.yearStart, table.yearEnd),
}));

// Revenue Forecast Snapshots
export const revenueForecasts = pgTable('revenue_forecasts', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  forecastPeriod: varchar('forecast_period', { length: 20 }).notNull(), // 'daily', 'weekly', 'monthly'
  periodStart: timestamp('period_start', { withTimezone: true }).notNull(),
  periodEnd: timestamp('period_end', { withTimezone: true }).notNull(),
  projectedRevenue: decimal('projected_revenue', { precision: 12, scale: 2 }).default('0'),
  projectedProfit: decimal('projected_profit', { precision: 12, scale: 2 }).default('0'),
  confidenceLow: decimal('confidence_low', { precision: 12, scale: 2 }).default('0'),
  confidenceHigh: decimal('confidence_high', { precision: 12, scale: 2 }).default('0'),
  projectedWoCount: integer('projected_wo_count').default(0),
  projectedAppointmentCount: integer('projected_appointment_count').default(0),
  historicalAvgRevenue: decimal('historical_avg_revenue', { precision: 12, scale: 2 }).default('0'),
  seasonalityFactor: decimal('seasonality_factor', { precision: 5, scale: 2 }).default('1.0'),
  conversionRateUsed: decimal('conversion_rate_used', { precision: 5, scale: 2 }).default('0.85'),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  tenantPeriodIdx: index('revenue_forecasts_tenant_period_idx').on(table.tenantId, table.forecastPeriod, table.periodStart),
}));

// Workload Forecast Snapshots
export const workloadForecasts = pgTable('workload_forecasts', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  forecastDate: timestamp('forecast_date', { withTimezone: true }).notNull(),
  totalBayHours: integer('total_bay_hours').default(0),
  scheduledHours: integer('scheduled_hours').default(0),
  projectedWoHours: integer('projected_wo_hours').default(0),
  availableHours: integer('available_hours').default(0),
  utilizationPct: decimal('utilization_pct', { precision: 5, scale: 2 }).default('0'),
  mechanicCount: integer('mechanic_count').default(0),
  bayCount: integer('bay_count').default(0),
  overloadFlag: boolean('overload_flag').default(false),
  underloadFlag: boolean('underload_flag').default(false),
  recommendation: text('recommendation'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  tenantDateIdx: index('workload_forecasts_tenant_date_idx').on(table.tenantId, table.forecastDate),
}));

// Vehicle Service Patterns (aggregated per make/model for local pattern learning)
export const vehicleServicePatterns = pgTable('vehicle_service_patterns', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  make: varchar('make', { length: 100 }).notNull(),
  model: varchar('model', { length: 100 }).notNull(),
  yearStart: integer('year_start'),
  yearEnd: integer('year_end'),
  serviceType: varchar('service_type', { length: 100 }).notNull(),
  avgIntervalMiles: integer('avg_interval_miles'),
  avgIntervalDays: integer('avg_interval_days'),
  sampleSize: integer('sample_size').default(0),
  minIntervalMiles: integer('min_interval_miles'),
  maxIntervalMiles: integer('max_interval_miles'),
  stddevIntervalMiles: decimal('stddev_interval_miles', { precision: 10, scale: 2 }),
  stddevIntervalDays: decimal('stddev_interval_days', { precision: 10, scale: 2 }),
  lastCalculatedAt: timestamp('last_calculated_at', { withTimezone: true }).defaultNow(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  tenantIdx: index('vehicle_service_patterns_tenant_idx').on(table.tenantId),
  vehicleIdx: index('vehicle_service_patterns_vehicle_idx').on(table.make, table.model, table.yearStart, table.yearEnd),
}));

// Predictive Alert Settings (per-tenant thresholds)
export const predictiveAlertSettings = pgTable('predictive_alert_settings', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id).unique(),
  mileageThreshold: integer('mileage_threshold').default(1000), // Alert when X km remaining
  daysThreshold: integer('days_threshold').default(7), // Alert when X days remaining
  oilChangeInterval: integer('oil_change_interval').default(5000),
  brakePadInterval: integer('brake_pad_interval').default(45000),
  tireRotationInterval: integer('tire_rotation_interval').default(10000),
  transmissionFlushInterval: integer('transmission_flush_interval').default(80000),
  timingBeltInterval: integer('timing_belt_interval').default(100000),
  airFilterInterval: integer('air_filter_interval').default(30000),
  fuelFilterInterval: integer('fuel_filter_interval').default(60000),
  sparkPlugInterval: integer('spark_plug_interval').default(60000),
  coolantFlushInterval: integer('coolant_flush_interval').default(60000),
  brakeFluidInterval: integer('brake_fluid_interval').default(40000),
  useLocalPatterns: boolean('use_local_patterns').default(true), // Use local patterns instead of OEM
  obdMonitoringEnabled: boolean('obd_monitoring_enabled').default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// Relations for new predictive tables
export const maintenanceIntervalRelations = relations(maintenanceIntervals, ({ one }) => ({
  tenant: one(tenants, { fields: [maintenanceIntervals.tenantId], references: [tenants.id] }),
}));

export const revenueForecastRelations = relations(revenueForecasts, ({ one }) => ({
  tenant: one(tenants, { fields: [revenueForecasts.tenantId], references: [tenants.id] }),
}));

export const workloadForecastRelations = relations(workloadForecasts, ({ one }) => ({
  tenant: one(tenants, { fields: [workloadForecasts.tenantId], references: [tenants.id] }),
}));

export const vehicleServicePatternRelations = relations(vehicleServicePatterns, ({ one }) => ({
  tenant: one(tenants, { fields: [vehicleServicePatterns.tenantId], references: [tenants.id] }),
}));

export const predictiveAlertSettingRelations = relations(predictiveAlertSettings, ({ one }) => ({
  tenant: one(tenants, { fields: [predictiveAlertSettings.tenantId], references: [tenants.id] }),
}));

// Relations for existing predictive tables
export const predictiveMaintenanceAlertRelations = relations(predictiveMaintenanceAlerts, ({ one }) => ({
  tenant: one(tenants, { fields: [predictiveMaintenanceAlerts.tenantId], references: [tenants.id] }),
  vehicle: one(vehicles, { fields: [predictiveMaintenanceAlerts.vehicleId], references: [vehicles.id] }),
}));

export const vehicleOBDLogRelations = relations(vehicleOBDLogs, ({ one }) => ({
  tenant: one(tenants, { fields: [vehicleOBDLogs.tenantId], references: [tenants.id] }),
  vehicle: one(vehicles, { fields: [vehicleOBDLogs.vehicleId], references: [vehicles.id] }),
}));

// WhatsApp Messages
export const whatsappMessages = pgTable('whatsapp_messages', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  customerId: uuid('customer_id').references(() => customers.id),
  phoneNumber: varchar('phone_number', { length: 50 }).notNull(),
  direction: varchar('direction', { length: 20 }).notNull(), // 'inbound', 'outbound'
  messageType: varchar('message_type', { length: 50 }).default('text'), // 'text', 'image', 'document', 'template'
  content: text('content').notNull(),
  mediaUrl: text('media_url'),
  status: varchar('status', { length: 50 }).default('sent'), // 'sent', 'delivered', 'read', 'failed'
  externalId: varchar('external_id', { length: 255 }), // WhatsApp message ID from provider
  templateName: varchar('template_name', { length: 100 }), // If using a template
  contextMessageId: uuid('context_message_id'), // For reply threading
  workOrderId: uuid('work_order_id').references(() => workOrders.id),
  appointmentId: uuid('appointment_id').references(() => appointments.id),
  invoiceId: uuid('invoice_id').references(() => invoices.id),
  sentAt: timestamp('sent_at', { withTimezone: true }).defaultNow(),
  deliveredAt: timestamp('delivered_at', { withTimezone: true }),
  readAt: timestamp('read_at', { withTimezone: true }),
  failedAt: timestamp('failed_at', { withTimezone: true }),
  errorMessage: text('error_message'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  tenantIdx: index('whatsapp_messages_tenant_idx').on(table.tenantId),
  phoneIdx: index('whatsapp_messages_phone_idx').on(table.phoneNumber),
  customerIdx: index('whatsapp_messages_customer_idx').on(table.customerId),
  directionIdx: index('whatsapp_messages_direction_idx').on(table.direction),
}));

// WhatsApp Templates
export const whatsappTemplates = pgTable('whatsapp_templates', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  name: varchar('name', { length: 100 }).notNull(),
  description: text('description'),
  category: varchar('category', { length: 50 }).default('utility'), // 'utility', 'marketing', 'authentication'
  language: varchar('language', { length: 10 }).default('es').notNull(),
  body: text('body').notNull(),
  headerType: varchar('header_type', { length: 50 }), // 'text', 'image', 'document', 'video'
  headerContent: text('header_content'),
  footer: text('footer'),
  buttons: jsonb('buttons').$type<Array<{ type: string; text: string; url?: string; phone?: string }>>().default([]),
  variables: jsonb('variables').$type<string[]>().default([]),
  isActive: boolean('is_active').default(true),
  approvedStatus: varchar('approved_status', { length: 50 }).default('pending'), // 'pending', 'approved', 'rejected'
  providerTemplateId: varchar('provider_template_id', { length: 255 }), // From WhatsApp Business API
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  tenantIdx: index('whatsapp_templates_tenant_idx').on(table.tenantId),
  nameIdx: index('whatsapp_templates_name_idx').on(table.name),
}));

// WhatsApp Tenant Settings
export const whatsappSettings = pgTable('whatsapp_settings', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id).unique(),
  isEnabled: boolean('is_enabled').default(false),
  provider: varchar('provider', { length: 50 }).default('twilio'), // 'twilio', 'meta', 'messagebird'
  phoneNumber: varchar('phone_number', { length: 50 }),
  apiKey: text('api_key'),
  apiSecret: text('api_secret'),
  webhookUrl: text('webhook_url'),
  businessAccountId: varchar('business_account_id', { length: 255 }),
  welcomeMessage: text('welcome_message').default('¡Hola! Gracias por contactar a nuestro taller. ¿En qué podemos ayudarte?'),
  autoReplyEnabled: boolean('auto_reply_enabled').default(true),
  autoReplyMessage: text('auto_reply_message').default('Gracias por tu mensaje. Te responderemos lo antes posible. Horario de atención: Lunes a Viernes 8:00-18:00, Sábados 8:00-13:00.'),
  workingHoursStart: varchar('working_hours_start', { length: 10 }).default('08:00'),
  workingHoursEnd: varchar('working_hours_end', { length: 10 }).default('18:00'),
  workingDays: jsonb('working_days').$type<number[]>().default([1, 2, 3, 4, 5]), // 0=Sunday, 1=Monday, etc.
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// Accounting / Tax Records
export const taxRecords = pgTable('tax_records', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  periodStart: timestamp('period_start', { withTimezone: true }).notNull(),
  periodEnd: timestamp('period_end', { withTimezone: true }).notNull(),
  recordType: varchar('record_type', { length: 50 }).notNull(), // 'vat', 'income_tax', 'sales_summary', 'purchase_summary'
  totalRevenue: decimal('total_revenue', { precision: 12, scale: 2 }).default('0'),
  totalTaxable: decimal('total_taxable', { precision: 12, scale: 2 }).default('0'),
  totalTax: decimal('total_tax', { precision: 12, scale: 2 }).default('0'),
  totalExempt: decimal('total_exempt', { precision: 12, scale: 2 }).default('0'),
  currency: varchar('currency', { length: 3 }).default('USD'),
  status: varchar('status', { length: 50 }).default('draft'), // 'draft', 'submitted', 'approved', 'filed'
  jurisdiction: varchar('jurisdiction', { length: 100 }), // 'MX', 'CO', 'CL', 'ES', etc.
  taxRate: decimal('tax_rate', { precision: 5, scale: 2 }).default('16.00'), // Default VAT rate
  notes: text('notes'),
  filedAt: timestamp('filed_at', { withTimezone: true }),
  filedBy: uuid('filed_by').references(() => users.id),
  documentUrl: text('document_url'), // Link to generated PDF
  externalId: varchar('external_id', { length: 255 }), // External tax authority reference
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  tenantIdx: index('tax_records_tenant_idx').on(table.tenantId),
  periodIdx: index('tax_records_period_idx').on(table.periodStart, table.periodEnd),
}));

// Relations for WhatsApp
export const whatsappMessageRelations = relations(whatsappMessages, ({ one }) => ({
  tenant: one(tenants, { fields: [whatsappMessages.tenantId], references: [tenants.id] }),
  customer: one(customers, { fields: [whatsappMessages.customerId], references: [customers.id] }),
  workOrder: one(workOrders, { fields: [whatsappMessages.workOrderId], references: [workOrders.id] }),
  appointment: one(appointments, { fields: [whatsappMessages.appointmentId], references: [appointments.id] }),
  invoice: one(invoices, { fields: [whatsappMessages.invoiceId], references: [invoices.id] }),
}));

export const whatsappTemplateRelations = relations(whatsappTemplates, ({ one }) => ({
  tenant: one(tenants, { fields: [whatsappTemplates.tenantId], references: [tenants.id] }),
}));

export const whatsappSettingRelations = relations(whatsappSettings, ({ one }) => ({
  tenant: one(tenants, { fields: [whatsappSettings.tenantId], references: [tenants.id] }),
}));

// Relations for Tax Records
export const taxRecordRelations = relations(taxRecords, ({ one }) => ({
  tenant: one(tenants, { fields: [taxRecords.tenantId], references: [tenants.id] }),
  filedByUser: one(users, { fields: [taxRecords.filedBy], references: [users.id] }),
}));
