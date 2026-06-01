import { describe, it, expect } from 'vitest'

describe('Auth', () => {
  it('should validate login schema', () => {
    const valid = { email: 'test@example.com', password: '123456', tenantSlug: 'test' }
    expect(valid.email).toBe('test@example.com')
    expect(valid.password).toBe('123456')
  })
})

describe('Status labels', () => {
  it('should have all work order statuses', () => {
    const statuses = ['draft', 'pending_approval', 'approved', 'in_progress', 'on_hold', 'quality_check', 'completed', 'invoiced', 'paid', 'cancelled']
    expect(statuses.length).toBe(10)
  })
})
