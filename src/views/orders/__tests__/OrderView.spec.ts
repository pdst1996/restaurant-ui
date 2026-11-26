import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import ElementPlus, { ElDialog } from 'element-plus'
import { ref } from 'vue'
import type { OrderResponse, UserResponse } from '@/api/types'
import APICallsProvider from '@/common/APICallsProvider'
import DataTable from '@/components/DataTable.vue'
import CreateOrderView from '../CreateOrderView.vue'
import OrderView from '../OrderView.vue'

vi.mock('@/common/APICallsProvider', () => ({
  default: { getOrders: vi.fn<typeof APICallsProvider.getOrders>() },
}))
const auth = vi.hoisted(() => ({ user: undefined as unknown, can: () => true }))
vi.mock('@/composables/useAuth', () => ({ useAuth: () => auth }))
const navigate = vi.hoisted(() => vi.fn<(route: { name: string }) => void>())
vi.mock('vue-router', () => ({ useRouter: () => ({ push: navigate }) }))

const orders: OrderResponse[] = Array.from({ length: 30 }, (_, index) => ({
  id: index + 1,
  customer: `Cliente ${index + 1}`,
  user: { id: index % 3 === 0 ? 7 : 8, fullName: index % 3 === 0 ? 'Poncho' : 'María' },
  total: 100,
  createdAt: '2026-11-03T12:00:00Z',
}))

let wrapper: VueWrapper

beforeEach(() => {
  vi.resetAllMocks()
  auth.user = ref<UserResponse | null>({ id: 7 })
  vi.mocked(APICallsProvider.getOrders).mockImplementation(async filter =>
    filter.waiterId ? orders.filter(order => order.user?.id === filter.waiterId) : orders,
  )
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  wrapper = mount(OrderView, {
    attachTo: document.body,
    global: {
      plugins: [ElementPlus],
      stubs: { CreateOrderView: true },
    },
  })
})

afterEach(() => {
  wrapper.unmount()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

async function openOrders(view: 'active' | 'mine') {
  await wrapper.get(`.action-card--${view} button`).trigger('click')
  await flushPromises()
  return wrapper.getComponent(DataTable)
}

async function closeOrders() {
  await wrapper.getComponent(ElDialog).get('.el-dialog__footer button').trigger('click')
  await flushPromises()
}

describe('Panel de órdenes', () => {
  it('muestra tres tarjetas y deja las estadísticas al pie de la vista', () => {
    expect(wrapper.findAll('.action-card')).toHaveLength(3)
    expect(wrapper.findAll('.statistic-card')).toHaveLength(3)
    expect(wrapper.get('.orders-page').element.lastElementChild).toBe(
      wrapper.get('footer.statistics-section').element,
    )
    expect(wrapper.getComponent(ElDialog).props('modelValue')).toBe(false)
  })

  it('abre el POS para crear una orden sin usar el editor legado', async () => {
    const form = wrapper.getComponent(CreateOrderView)
    expect(form.props('modelValue')).toBe(false)
    await wrapper.get('.action-card--create button').trigger('click')
    expect(navigate).toHaveBeenCalledExactlyOnceWith({ name: 'pos' })
    expect(form.props('modelValue')).toBe(false)
    expect(form.props('orderToModify')).toBeUndefined()
  })

  it.each(['active', 'mine'] as const)('abre Modificar con la fila del listado %s', async (view) => {
    const table = await openOrders(view)
    const selected = (table.props('data') as OrderResponse[])[0]
    const editButton = table.findAll('button').find((button) => button.text() === 'Modificar')!
    await editButton.trigger('click')

    const form = wrapper.getComponent(CreateOrderView)
    expect(form.props('modelValue')).toBe(true)
    expect(form.props('orderToModify')).toEqual(selected)
    expect(wrapper.getComponent(ElDialog).props('modelValue')).toBe(false)

    vi.mocked(APICallsProvider.getOrders).mockClear()
    form.vm.$emit('update:modelValue', false)
    await flushPromises()
    expect(APICallsProvider.getOrders).toHaveBeenCalledTimes(2)

    await wrapper.get('.action-card--create button').trigger('click')
    expect(navigate).toHaveBeenCalledExactlyOnceWith({ name: 'pos' })
    expect(form.props('modelValue')).toBe(false)
  })

  it('abre las órdenes activas en un modal paginado y permite cerrarlo', async () => {
    const table = await openOrders('active')

    expect(wrapper.getComponent(ElDialog).props('title')).toBe('Órdenes activas')
    expect(table.props('data')).toHaveLength(30)
    expect(table.props('showPagination')).toBe(true)
    expect(table.findAll('.el-table__body-wrapper .el-table__row')).toHaveLength(10)

    await closeOrders()
    expect(wrapper.getComponent(ElDialog).props('modelValue')).toBe(false)
  })

  it('muestra en Mis órdenes únicamente la colección personal existente', async () => {
    const activeTable = await openOrders('active')
    const orders = activeTable.props('data') as OrderResponse[]
    await closeOrders()

    const personalTable = await openOrders('mine')

    expect(wrapper.getComponent(ElDialog).props('title')).toBe('Mis órdenes')
    expect(personalTable.props('data')).toEqual(orders.filter((order) => order.user?.id === 7))
    expect(personalTable.props('data').length).toBeGreaterThan(0)
    expect(APICallsProvider.getOrders).toHaveBeenCalledWith({ waiterId: 7 })
  })

  it('conserva la paginación de cada listado de forma independiente', async () => {
    const activeTable = await openOrders('active')
    await activeTable.get('button.btn-next').trigger('click')
    expect(activeTable.props('currentPage')).toBe(2)
    await closeOrders()

    const personalTable = await openOrders('mine')
    expect(personalTable.props('currentPage')).toBe(1)
    personalTable.vm.$emit('update:pageSize', 20)
    await flushPromises()
    expect(personalTable.props('pageSize')).toBe(20)
    await closeOrders()

    const reopenedActiveTable = await openOrders('active')
    expect(reopenedActiveTable.props('currentPage')).toBe(2)
    expect(reopenedActiveTable.props('pageSize')).toBe(10)
    await closeOrders()

    const reopenedPersonalTable = await openOrders('mine')
    expect(reopenedPersonalTable.props('currentPage')).toBe(1)
    expect(reopenedPersonalTable.props('pageSize')).toBe(20)
  })

  it('bloquea el botón de nueva orden mientras se consulta o guarda', async () => {
    const form = wrapper.getComponent(CreateOrderView)
    form.vm.$emit('loading', true)
    await flushPromises()
    expect(wrapper.get('.action-card--create button').attributes('disabled')).toBeDefined()

    form.vm.$emit('loading', false)
    await flushPromises()
    expect(wrapper.get('.action-card--create button').attributes('disabled')).toBeUndefined()
  })

  it('actualiza los listados cuando se crea una orden en la base de datos', async () => {
    await flushPromises()
    vi.mocked(APICallsProvider.getOrders).mockClear()
    wrapper.getComponent(CreateOrderView).vm.$emit('created', { id: 31 })
    await flushPromises()
    expect(APICallsProvider.getOrders).toHaveBeenCalledTimes(2)
    expect(APICallsProvider.getOrders).toHaveBeenCalledWith({ waiterId: 7 })
  })
})
