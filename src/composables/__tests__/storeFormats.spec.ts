import { describe, expect, it } from 'vitest'
import { formatDate, formatMoney } from '../useStoreSettings'
import type { Regional, StoreFormat } from '@/api/storeSettings'

const region: Regional = {
  currency: 'EUR', symbol: '€', symbolPosition: 'AFTER', groupSeparator: '.',
  decimalSeparator: ',', decimals: 2, language: 'es',
}

describe('store formats', () => {
  it('uses the configured symbol, position, separators and decimals even with another user language', () => {
    expect(formatMoney(-12345.67, 'en', region)).toBe('-12.345,67\u00a0€')
    expect(formatMoney(24, 'en', { ...region, decimals: 0, symbolPosition: 'BEFORE' })).toBe('€24')
  })

  it('does not mislabel amounts from a historical order in a different currency', () => {
    expect(formatMoney(100.25, 'en-US', region, 'USD', 2)).toBe('$100.25')
  })

  it('renders the date in the store timezone even if the date in UTC is already the next day', () => {
    const format = { timeZone: 'America/Mexico_City', dateStyle: 'LONG', timeStyle: 'H24' } as StoreFormat
    const result = formatDate('2026-11-26T02:30:00Z', 'en-US', format)
    expect(result).toContain('November 25, 2026')
    expect(result).toContain('20:30')
  })
})
