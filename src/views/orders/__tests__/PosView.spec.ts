import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ElementPlus from 'element-plus'
import i18n, { setLocale } from '@/locales'
import PosView from '../PosView.vue'
import { posApi } from '@/api/pos'
import { itemPath, operations } from '@/api/operations'

vi.mock('vue-router', () => ({ onBeforeRouteLeave: vi.fn<() => void>() }))
vi.mock('@/stores/auth', () => ({
  useAuthStore: () => ({ user: { id: 5 }, token: null, can: () => true, isAuthenticated: true }),
}))
vi.mock('@/api/pos', () => ({
  posApi: { quote: vi.fn<typeof posApi.quote>(), save: vi.fn<typeof posApi.save>(), waiters: vi.fn<typeof posApi.waiters>() },
}))
vi.mock('@/api/operations', () => ({
  itemPath: '/item/items', operations: { list: vi.fn<typeof operations.list>() },
}))

describe('POS catalog and ticket', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    sessionStorage.clear()
    setLocale('en')
    vi.mocked(operations.list).mockImplementation(async (path) => path === itemPath ? [
      { id: 1, sku: 'pizza', displayName: { en: 'Pizza' }, price: 10, available: true, sizes: [{ id: 2 }] },
      { id: 2, sku: 'salad', displayName: { en: 'Salad' }, price: 8, available: false, sizes: [{ id: 2 }] },
    ] as never : [])
    vi.mocked(posApi.waiters).mockResolvedValue([{ id: 5, name: 'Alex' }])
    vi.mocked(posApi.quote).mockResolvedValue({ total: 10, subtotal: 10, currency: 'USD', decimals: 2 })
  })
  afterEach(() => vi.useRealTimers())

  it('keeps the catalog node and scroll position while adding and restoring a draft', async () => {
    const mountPos = () => mount(PosView, { global: { plugins: [ElementPlus, i18n], stubs: ['RouterLink'] } })
    const wrapper = mountPos()
    await flushPromises()
    const scroll = wrapper.get<HTMLElement>('[data-testid="catalog-scroll"]').element
    scroll.scrollTop = 120
    const product = wrapper.findAll('button.product')
    expect(product[1]?.attributes('disabled')).toBeDefined()
    const node = product[0]?.element
    await product[0]!.trigger('click')
    expect(wrapper.get('[data-testid="catalog-scroll"]').element).toBe(scroll)
    expect(scroll.scrollTop).toBe(120)
    expect(wrapper.findAll('button.product')[0]?.element).toBe(node)
    expect(wrapper.get('.line-top').text()).toContain('Pizza')
    expect(sessionStorage.getItem('restaurant.pos.v1.5')).toContain('"quantity":1')
    wrapper.unmount()
    const restored = mountPos()
    await flushPromises()
    expect(restored.get('.line-top').text()).toContain('Pizza')
    restored.unmount()
  })
})
