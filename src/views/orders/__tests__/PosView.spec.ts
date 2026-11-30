import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ElementPlus from 'element-plus'
import i18n, { setLocale } from '@/locales'
import PosView from '../PosView.vue'
import { posApi } from '@/api/pos'
import { kitchenApi, type Ticket } from '@/api/kitchen'
import { itemPath, operations } from '@/api/operations'

const goBack = vi.hoisted(() => vi.fn<() => void>())
vi.mock('vue-router', () => ({ onBeforeRouteLeave: vi.fn<() => void>(), useRouter: () => ({ back: goBack }) }))
vi.mock('@/stores/auth', () => ({
  useAuthStore: () => ({ user: { id: 5 }, token: null, can: () => true, isAuthenticated: true }),
}))
vi.mock('@/api/pos', () => ({
  posApi: { quote: vi.fn<typeof posApi.quote>(), save: vi.fn<typeof posApi.save>(), waiters: vi.fn<typeof posApi.waiters>(),
    editor: vi.fn<typeof posApi.editor>() },
}))
vi.mock('@/api/operations', () => ({
  itemPath: '/item/items', operations: { list: vi.fn<typeof operations.list>(), updateOrder: vi.fn<typeof operations.updateOrder>() },
}))
vi.mock('@/api/kitchen', () => ({ kitchenApi: {
  quote: vi.fn<typeof kitchenApi.quote>(), add: vi.fn<typeof kitchenApi.add>(), send: vi.fn<typeof kitchenApi.send>(),
} }))
const mountPos = (props: { orderId?: string; seedTable?: number } = {}) =>
  mount(PosView, { props, global: { plugins: [ElementPlus, i18n], stubs: { RouterLink: RouterLinkStub } } })

const kitchenTicket = (id: number, round: number, folio: string, status: Ticket['status']): Ticket => ({
  id, round, folio, status, orderId: 19, orderNumber: 'ORD-20261126-003',
  station: { id, label: 'Bar', code: 'BAR', name: { en: 'Bar' }, color: '#000', active: true, displayOrder: 0 },
  allergies: [], createdAt: '', updatedAt: '', items: [],
})

describe('POS catalog and ticket', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.stubGlobal('matchMedia', vi.fn(() => ({
      matches: false, addEventListener: vi.fn<() => void>(), removeEventListener: vi.fn<() => void>(),
    })))
    sessionStorage.clear()
    setLocale('en')
    vi.mocked(operations.list).mockImplementation(async (path) => path === itemPath ? [
      { id: 1, sku: 'pizza', displayName: { en: 'Pizza' }, price: 10, available: true, sizes: [{ id: 2 }] },
      { id: 2, sku: 'salad', displayName: { en: 'Salad' }, price: 8, available: false, sizes: [{ id: 2 }] },
    ] as never : path === '/table/tables' ? [{ id: 9, tableName: 'T9' }] as never : [])
    vi.mocked(posApi.waiters).mockResolvedValue([{ id: 5, name: 'Alex' }])
    vi.mocked(posApi.quote).mockResolvedValue({ total: 10, subtotal: 10, currency: 'USD', decimals: 2 })
  })

  it('returns to the previous screen when opened from the home panel', async () => {
    const originalState = window.history.state
    window.history.replaceState({ back: '/' }, '')
    const wrapper = mountPos()
    try {
      await wrapper.get('.pos-toolbar-actions button').trigger('click')
      expect(goBack).toHaveBeenCalledOnce()
    } finally {
      wrapper.unmount()
      window.history.replaceState(originalState, '')
    }
  })
  afterEach(() => vi.unstubAllGlobals())

  it('keeps the catalog node and scroll position while adding and restoring a draft', async () => {
    const wrapper = mountPos()
    await flushPromises()
    const scroll = wrapper.get<HTMLElement>('[data-testid="catalog-scroll"]').element
    scroll.scrollTop = 120
    const product = wrapper.findAll('button.add-item-button')
    expect(product[1]?.attributes('disabled')).toBeDefined()
    const node = product[0]?.element
    await product[0]!.trigger('click')
    expect(wrapper.get('[data-testid="catalog-scroll"]').element).toBe(scroll)
    expect(scroll.scrollTop).toBe(120)
    expect(wrapper.findAll('button.add-item-button')[0]?.element).toBe(node)
    expect(wrapper.get('.item-counter').text()).toBe('1')
    expect(wrapper.get('[data-testid="pending-items"] .el-collapse-item__header').attributes('aria-expanded')).toBe('true')
    expect(wrapper.get('.line-top').text()).toContain('Pizza')
    expect(sessionStorage.getItem('restaurant.pos.v1.5')).toContain('"quantity":1')
    wrapper.unmount()
    const restored = mountPos()
    await flushPromises()
    expect(restored.get('.line-top').text()).toContain('Pizza')
    restored.unmount()
  })

  it('creates via POS with the seeded table and shows the assigned folio', async () => {
    vi.mocked(posApi.save).mockResolvedValue({ id: 31, orderNumber: 'ORD-20261126-001' })
    const wrapper = mountPos({ seedTable: 9 })
    await flushPromises()
    await wrapper.get('button.add-item-button').trigger('click')
    await vi.waitFor(() => expect(wrapper.get('.actions button').attributes('disabled')).toBeUndefined())
    await wrapper.get('.actions button').trigger('click')
    await flushPromises()
    expect(posApi.save).toHaveBeenCalledWith(expect.objectContaining({
      tableId: 9, send: false, expectedTotal: 10, lines: [expect.objectContaining({ itemId: 1, quantity: 1 })],
    }))
    expect(wrapper.get('.saved').text()).toContain('ORD-20261126-001')
    wrapper.unmount()
  })

  it('loads existing items, table, ticket status and totals, and saves order details separately', async () => {
    const data = {
      order: { id: 19, orderNumber: 'ORD-20261126-003', user: { id: 5 }, status: 'OPEN' as const,
        table: { id: 8, tableName: 'T8' }, items: [{ id: 22, quantity: 2, unitPrice: 10, kitchenTicketId: 31,
          item: { displayName: { en: 'Existing dish' } } }], customer: 'Ana', notes: 'No ice' },
      tickets: [kitchenTicket(31, 1, 'ORD-20261126-003-1-BAR', 'PREPARING')],
      totals: { total: 20, subtotal: 20, tax: 0, currency: 'USD', decimals: 2 },
    }
    vi.mocked(posApi.editor).mockResolvedValue(data)
    vi.mocked(operations.updateOrder).mockImplementation(async (_id, update) => {
      data.order = { ...data.order, customer: update.customer ?? '' }
      return data.order
    })
    const wrapper = mountPos({ orderId: '19' })
    await flushPromises()
    expect(wrapper.get('h1').text()).toBe('ORD-20261126-003')
    await wrapper.get('[data-testid="order-details"] .el-collapse-item__header').trigger('click')
    await wrapper.get('[data-testid="saved-items"] .el-collapse-item__header').trigger('click')
    expect(wrapper.get('.saved-line').text()).toContain('2 × Existing dish')
    expect(wrapper.get('.saved-line').text()).toContain('Preparing')
    expect(wrapper.findAll('.details .el-select').map(select => select.text()).join(' ')).toContain('T8')
    expect(wrapper.get('.ticket-total').text()).toContain('20.00')
    await wrapper.findAll('.details input').find(input => (input.element as HTMLInputElement).value === 'Ana')!.setValue('Luis')
    await wrapper.findAll('button').find(button => button.text() === 'Save order details')!.trigger('click')
    await flushPromises()
    expect(operations.updateOrder).toHaveBeenCalledExactlyOnceWith(19, expect.objectContaining({
      customer: 'Luis', waiterId: 5, type: 'TABLE', tableId: 8, notes: 'No ice',
    }))
    expect(wrapper.get('.saved-line').text()).toContain('2 × Existing dish')
    expect(posApi.save).not.toHaveBeenCalled()
    expect(kitchenApi.add).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('shows kitchen rounds only when there are tickets, grouped separately from saved items', async () => {
    const data = {
      order: { id: 19, orderNumber: 'ORD-20261126-003', user: { id: 5 }, status: 'OPEN' as const },
      tickets: [] as Ticket[],
      totals: { total: 0 },
    }
    vi.mocked(posApi.editor).mockResolvedValue(data)
    const wrapper = mountPos({ orderId: '19' })
    await flushPromises()
    expect(wrapper.find('[data-testid="kitchen-rounds"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="saved-items"]').exists()).toBe(false)

    vi.mocked(posApi.editor).mockResolvedValue({ ...data, tickets: [
      kitchenTicket(33, 2, 'ADD-2', 'PENDING'),
      kitchenTicket(31, 1, 'BAR-1', 'READY'),
      kitchenTicket(32, 1, 'KITCHEN-1', 'PREPARING'),
    ] })
    await wrapper.get('.pos-toolbar-actions button').trigger('click')
    await flushPromises()
    const panel = wrapper.get('[data-testid="kitchen-rounds"]')
    const toggle = panel.get('.el-collapse-item__header')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    await toggle.trigger('click')
    expect(toggle.attributes('aria-expanded')).toBe('true')
    const rounds = panel.findAll('.kitchen-round')
    expect(rounds.map(round => round.get('h3').text())).toEqual(['Round #1', 'Add-on #2'])
    expect(rounds[0]?.findAll('li').map(ticket => ticket.text())).toEqual([
      expect.stringContaining('BAR-1'), expect.stringContaining('KITCHEN-1'),
    ])
    expect(rounds[1]?.text()).toContain('Pending')
    expect(wrapper.find('[data-testid="saved-items"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('keeps saved items visible without creating an empty kitchen panel', async () => {
    vi.mocked(posApi.editor).mockResolvedValue({
      order: { id: 19, items: [
        { id: 21, quantity: 1, item: { name: 'Coffee' } },
        { id: 22, quantity: 1, item: { name: 'Tea' }, cancellationReason: 'Out of stock' },
      ] },
      tickets: [], totals: { total: 10 },
    })
    const wrapper = mountPos({ orderId: '19' })
    await flushPromises()
    const panel = wrapper.get('[data-testid="saved-items"]')
    await panel.get('.el-collapse-item__header').trigger('click')
    const lines = panel.findAll('.saved-line')
    expect(lines[0]?.text()).toContain('Not sent to kitchen')
    expect(lines[1]?.text()).toContain('Cancellation: Out of stock')
    expect(wrapper.find('[data-testid="kitchen-rounds"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('requires a reason when adding items to reopen a paid order', async () => {
    vi.mocked(posApi.editor).mockResolvedValue({
      order: { id: 19, orderNumber: 'PAID-19', user: { id: 5 }, status: 'PAID' }, tickets: [], totals: { total: 20 },
    })
    vi.mocked(kitchenApi.quote).mockResolvedValue({ total: 30 })
    vi.mocked(kitchenApi.add).mockResolvedValue({ id: 19, status: 'PREPARING' })
    const wrapper = mountPos({ orderId: '19' })
    await flushPromises()
    await wrapper.get('button.add-item-button').trigger('click')
    await vi.waitFor(() => expect(kitchenApi.quote).toHaveBeenCalled())
    const reopen = wrapper.findAll('button').find(button => button.text() === 'Reopen and send add-on')!
    expect(reopen.attributes('disabled')).toBeDefined()
    await wrapper.get('input[data-testid="reopen-reason"]').setValue('Extra coffee')
    await reopen.trigger('click')
    await flushPromises()
    expect(kitchenApi.add).toHaveBeenCalledExactlyOnceWith(19, expect.any(Array), 30, 'Extra coffee')
    wrapper.unmount()
  })
})
