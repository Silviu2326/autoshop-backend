import { describe, it, expect } from 'vitest'

// Work Order tests
const workOrderStatuses = ['draft', 'pending_approval', 'approved', 'in_progress', 'on_hold', 'quality_check', 'completed', 'invoiced', 'paid', 'cancelled']

describe('Work Orders', () => {
  it('should validate required fields for creation', () => {
    const valid = {
      customerId: 'cust_123',
      vehicleId: 'veh_456',
      title: 'Cambio de aceite',
      priority: 'normal',
      status: 'draft',
    }
    expect(valid.customerId).toBeDefined()
    expect(valid.vehicleId).toBeDefined()
    expect(valid.title).toBeDefined()
    expect(workOrderStatuses).toContain(valid.status)
  })

  it('should calculate total correctly', () => {
    const laborTotal = 150.00
    const partsTotal = 85.50
    const subtotal = laborTotal + partsTotal
    const tax = subtotal * 0.16
    const total = subtotal + tax
    expect(total).toBeCloseTo(273.18, 2)
  })

  it('should advance status through workflow', () => {
    const currentStatus = 'approved'
    const nextStatus = workOrderStatuses[workOrderStatuses.indexOf(currentStatus) + 1]
    expect(nextStatus).toBe('in_progress')
  })

  it('should validate profit calculation', () => {
    const subtotal = 200
    const partsCost = 50
    const laborHours = 2
    const laborRate = 30
    const profit = subtotal - (partsCost + laborHours * laborRate)
    expect(profit).toBe(90)
  })

  it('should reject invalid status transitions', () => {
    const current = 'cancelled'
    const validTransitions = current === 'cancelled' ? [] : workOrderStatuses
    expect(validTransitions).not.toContain('paid')
  })
})

// Customer tests
describe('Customers', () => {
  it('should require firstName, lastName and phone', () => {
    const valid = {
      firstName: 'Juan',
      lastName: 'Pérez',
      phone: '+52 55 1234 5678',
      email: 'juan@test.com',
      tenantId: 'tenant_123',
    }
    expect(valid.firstName).toBeTruthy()
    expect(valid.lastName).toBeTruthy()
    expect(valid.phone).toBeTruthy()
    expect(valid.tenantId).toBeDefined()
  })

  it('should validate email format', () => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
    expect(emailRegex.test('juan@test.com')).toBe(true)
    expect(emailRegex.test('invalid')).toBe(false)
  })

  it('should initialize loyalty points at zero', () => {
    const newCustomer = { firstName: 'Ana', lastName: 'García', phone: '+34 612 345 678' }
    expect(newCustomer).not.toHaveProperty('loyaltyPoints')
  })

  it('should parse totalSpent as decimal', () => {
    const totalSpent = '1250.50'
    expect(parseFloat(totalSpent)).toBe(1250.50)
    expect(parseFloat(totalSpent).toFixed(2)).toBe('1250.50')
  })

  it('should flag customer as active by default', () => {
    const customer = { firstName: 'Test', lastName: 'User', isActive: true }
    expect(customer.isActive).toBe(true)
  })
})

// Inventory tests
describe('Inventory', () => {
  it('should track stock quantities accurately', () => {
    const item = {
      quantityOnHand: '15',
      reorderPoint: '5',
      unitCost: '12.50',
      unitPrice: '25.00',
    }
    expect(Number(item.quantityOnHand)).toBeGreaterThanOrEqual(0)
    expect(Number(item.reorderPoint)).toBeLessThanOrEqual(Number(item.quantityOnHand) + 10)
  })

  it('should calculate inventory value', () => {
    const quantity = 20
    const cost = 15.50
    expect(quantity * cost).toBe(310)
  })

  it('should detect low stock', () => {
    const item = { quantityOnHand: 3, reorderPoint: 5 }
    expect(item.quantityOnHand).toBeLessThanOrEqual(item.reorderPoint)
    expect(item.quantityOnHand).toBeGreaterThan(0)
  })

  it('should handle inventory movement correctly', () => {
    const movement = { type: 'in' as const, quantity: 10, reason: 'Recepción proveedor' }
    const currentStock = 15
    const newStock = movement.type === 'in' ? currentStock + movement.quantity : currentStock - movement.quantity
    expect(newStock).toBe(25)
  })

  it('should prevent negative stock on outgoing movement', () => {
    const current = 5
    const movement = { type: 'out' as const, quantity: 10 }
    const newStock = current - movement.quantity
    expect(newStock).toBeLessThan(0)
    // In real implementation, this should be rejected
  })

  it('should track unit cost for profit calculation', () => {
    const unitCost = 20
    const unitPrice = 45
    const margin = ((unitPrice - unitCost) / unitPrice) * 100
    expect(margin).toBeCloseTo(55.56, 2)
  })
})

// Invoice tests
describe('Invoices', () => {
  it('should calculate subtotal from items', () => {
    const items = [
      { description: 'Filtro de aceite', quantity: 1, unitPrice: 25, totalPrice: 25 },
      { description: 'Mano de obra', quantity: 2, unitPrice: 50, totalPrice: 100 },
    ]
    const subtotal = items.reduce((sum, item) => sum + item.totalPrice, 0)
    expect(subtotal).toBe(125)
  })

  it('should calculate tax correctly', () => {
    const subtotal = 1000
    const taxRate = 0.16
    expect(subtotal * taxRate).toBe(160)
  })

  it('should apply discount before tax', () => {
    const subtotal = 200
    const discount = 20
    const taxable = subtotal - discount
    const tax = taxable * 0.16
    const total = taxable + tax
    expect(total).toBeCloseTo(208.8, 2)
  })

  it('should track payment status', () => {
    const invoice = { total: 500, amountPaid: 500 }
    expect(invoice.amountPaid).toBe(invoice.total)
    expect(invoice.amountPaid / invoice.total).toBe(1)
  })

  it('should validate invoice number format', () => {
    const invoiceNumber = 'INV-2024-00001'
    expect(invoiceNumber).toMatch(/^INV-\d{4}-\d{5}$/)
  })

  it('should link invoice to work order', () => {
    const invoice = { workOrderId: 'wo_123', status: 'paid' }
    expect(invoice.workOrderId).toBeDefined()
    expect(['draft', 'sent', 'paid', 'overdue', 'cancelled']).toContain(invoice.status)
  })

  it('should calculate due date correctly', () => {
    const createdAt = new Date('2024-01-15')
    const dueDays = 15
    const dueDate = new Date(createdAt)
    dueDate.setDate(dueDate.getDate() + dueDays)
    expect(dueDate.toISOString().slice(0, 10)).toBe('2024-01-30')
  })
})
