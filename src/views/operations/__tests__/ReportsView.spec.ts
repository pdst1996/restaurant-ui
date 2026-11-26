import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { reportApi } from '@/api/reports'
import i18n, { setLocale } from '@/locales'
import ReportsView from '../ReportsView.vue'

vi.mock('@/composables/useAuth', async () => {
  const { ref } = await import('vue')
  return { useAuth: () => ({ can: () => false, user: ref({ id: 9 }) }) }
})
vi.mock('@/api/reports', async importOriginal => {
  const real = await importOriginal<typeof import('@/api/reports')>()
  return { ...real, reportApi: { catalog: vi.fn<typeof real.reportApi.catalog>(),
    report: vi.fn<typeof real.reportApi.report>(), csv: vi.fn<typeof real.reportApi.csv>() } }
})

describe('report filters and scope', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    localStorage.clear()
    setLocale('en')
    vi.mocked(reportApi.catalog).mockResolvedValue({
      ownOnly: true, reports: ['SALES', 'ITEMS'], waiters: [{ id: 9, name: 'Me' }],
      stations: [{ id: 2, name: 'Grill' }], shifts: [], timeZone: 'America/Mexico_City',
    })
    vi.mocked(reportApi.report).mockResolvedValue({
      columns: ['bucket', 'net'], total: 1, timeZone: 'America/Mexico_City',
      rows: [{ bucket: '2026-03-15', net: 120, currency: 'MXN', decimals: 2 }],
      kpis: [{ net: 120, currency: 'MXN', decimals: 2, orders: 2 }],
    })
  })

  it('hydrates local filters, caps choices to its scope and sorts on the server', async () => {
    localStorage.setItem('restaurant.report-filters.9', JSON.stringify({
      kind: 'SHIFTS', filters: { from: '2026-03-15', to: '2026-03-20', waiter: 999, station: 2 },
    }))
    const view = mount(ReportsView, { global: { plugins: [ElementPlus, i18n] } })
    await flushPromises()
    expect(reportApi.report).toHaveBeenCalledWith('SALES', expect.objectContaining({
      from: '2026-03-15', to: '2026-03-20', waiter: undefined, station: 2,
    }))
    expect(view.text()).toContain('Only your own sales')
    expect(view.text()).not.toContain('Export CSV')
    expect(view.text()).not.toContain('Cash reports and differences')
    expect(view.get('.chart').text()).toContain('Net sales')
    await view.findAll('th button')[1]!.trigger('click')
    await flushPromises()
    expect(reportApi.report).toHaveBeenLastCalledWith('SALES', expect.objectContaining({ sort: 'net', direction: 'ASC', page: 0 }))
    expect(view.findAll('th')[1]?.attributes('aria-sort')).toBe('ascending')
    view.unmount()
  })
})
