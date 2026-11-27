import { describe, expect, it } from 'vitest'
import { previewOrderNumber } from '../orderNumberPattern'

describe('order number preview', () => {
  const instant = new Date('2026-11-26T03:00:00Z')
  it('formats in store time and handles escaped tokens', () => {
    expect(previewOrderNumber("ORD-yyyymmdd-ccc", 'America/Mexico_City', instant)).toBe('ORD-20261125-001')
    expect(previewOrderNumber("'c-yyyy'-ccc", 'America/Mexico_City', instant)).toBe('c-yyyy-001')
  })
  it.each(['', 'ORD-yyyy', 'c-c', 'c/c', 'c\n', "'abc-ccc", "''-ccc", 'c'.repeat(19)])('rejects %j', (pattern) => {
    expect(previewOrderNumber(pattern, 'UTC', instant)).toBeUndefined()
  })
})
