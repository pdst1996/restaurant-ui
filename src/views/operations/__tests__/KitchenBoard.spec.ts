import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ElementPlus from 'element-plus'
import KitchenBoard from '../KitchenBoard.vue'
import { kitchenApi, type Ticket } from '@/api/kitchen'
import i18n, { setLocale } from '@/locales'
import { useKitchenUpdates } from '@/composables/useKitchenUpdates'

vi.mock('@/api/kitchen', async (original) => {
  const actual = await original<typeof import('@/api/kitchen')>()
  return { ...actual, kitchenApi: { ...actual.kitchenApi,
    board: vi.fn<typeof kitchenApi.board>(), myStations: vi.fn<typeof kitchenApi.myStations>(),
    change: vi.fn<typeof kitchenApi.change>(),
  } }
})
vi.mock('@/stores/auth', () => ({ useAuthStore: () => ({ can: () => true }) }))
vi.mock('@/composables/useKitchenUpdates', () => ({ useKitchenUpdates: vi.fn<(callback: () => void) => void>() }))

const station = { id: 5, code: 'GRILL', label: 'Grill', active: true, displayOrder: 0, color: '#112233', name: { en: 'Grill' } }
const pending: Ticket = {
  id: 10, orderId: 45, orderNumber: 'TEST', folio: 'TEST-2-GRILL', round: 2, station,
  table: 'T3', status: 'PENDING', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
  allergies: ['Peanuts'], items: [
    { id: 1, quantity: 2, name: 'Tacos', size: 'Regular', attributes: [], modifiers: ['Extra lime'], notes: 'No salt' },
    { id: 2, quantity: 1, name: 'Coffee', size: '', attributes: [], modifiers: [], cancellationReason: 'Sold out' },
  ],
}

describe('Kitchen tickets', () => {
  afterEach(() => vi.restoreAllMocks())
  it('filters assigned tickets, shows changes and prints only the selected ticket', async () => {
    setLocale('en')
    let current = pending
    vi.mocked(kitchenApi.myStations).mockResolvedValue([station])
    vi.mocked(kitchenApi.board).mockImplementation(async () => ({
      tickets: [current], lateMinutes: 4, preparationMinutes: 7, sound: false, paperMm: 58,
    }))
    vi.mocked(kitchenApi.change).mockImplementation(async (_id, status) => (current = { ...current, status }))
    const print = vi.spyOn(window, 'print').mockImplementation(() => {
      const slip = document.body.querySelector<HTMLElement>('.thermal-kitchen-print')
      expect(slip?.dataset.station).toBe('GRILL')
      expect(slip?.style.width).toBe('52mm')
      expect(slip?.textContent).toContain('TEST-2-GRILL')
      expect(slip?.textContent).toContain('Extra lime')
    })
    const wrapper = mount(KitchenBoard, { attachTo: document.body, global: { plugins: [ElementPlus, i18n] } })
    await flushPromises()
    expect(wrapper.text()).toContain('Add-on #2')
    expect(wrapper.text()).toContain('Overdue')
    expect(wrapper.text()).toContain('No salt')
    expect(wrapper.text()).toContain('Cancellation: Sold out')
    expect(wrapper.text()).toContain('Peanuts')
    await wrapper.get('.el-select__wrapper').trigger('click')
    const option = Array.from(document.querySelectorAll<HTMLElement>('[role="option"]'))
      .find(entry => entry.textContent?.trim() === 'Grill')
    expect(option).toBeDefined()
    option!.click()
    await flushPromises()
    const [, pendingFilter, preparingFilter] = wrapper.findAll('.status-filters button')
    await pendingFilter!.trigger('click')
    await preparingFilter!.trigger('click')
    expect(preparingFilter!.attributes('aria-pressed')).toBe('true')
    const filters = { stationId: 5, statuses: ['PENDING', 'PREPARING'], page: 0 }
    expect(kitchenApi.board).toHaveBeenLastCalledWith(filters)
    vi.mocked(kitchenApi.board).mockClear()
    vi.mocked(useKitchenUpdates).mock.lastCall![0]()
    expect(kitchenApi.board).toHaveBeenLastCalledWith(filters)
    await wrapper.findAll('button').find((button) => button.text() === 'Start preparation')!.trigger('click')
    await flushPromises()
    expect(kitchenApi.change).toHaveBeenCalledExactlyOnceWith(10, 'PREPARING')
    expect(wrapper.text()).toContain('Mark ready')
    await wrapper.findAll('button').find((button) => button.text() === 'Print ticket')!.trigger('click')
    await flushPromises()
    expect(print).toHaveBeenCalledOnce()
    window.dispatchEvent(new Event('afterprint'))
    await flushPromises()
    expect(document.body.querySelector('.thermal-kitchen-print')).toBeNull()
    wrapper.unmount()
  })
})
