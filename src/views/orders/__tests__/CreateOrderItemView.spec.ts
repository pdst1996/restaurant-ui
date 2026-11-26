import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMWrapper, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, ref, toRaw } from 'vue'
import ElementPlus, { ElBadge, ElDialog, ElNotification, ElSelect } from 'element-plus'
import { createI18n } from 'vue-i18n'
import type { ItemResponse, OrderItemResponse, OrderResponse } from '@/api/types'
import APICallsProvider from '@/common/APICallsProvider'
import es from '@/locales/es.json'
import { setLocale } from '@/locales'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import CreateOrderItemView from '../CreateOrderItemView.vue'

vi.mock('@/common/APICallsProvider', () => ({
  default: {
    getItems: vi.fn<typeof APICallsProvider.getItems>(),
    getCategories: vi.fn<typeof APICallsProvider.getCategories>(),
    getOrders: vi.fn<typeof APICallsProvider.getOrders>(),
    saveOrderItem: vi.fn<typeof APICallsProvider.saveOrderItem>(),
    deleteOrderItem: vi.fn<typeof APICallsProvider.deleteOrderItem>(),
  },
}))

const menuItem: ItemResponse = {
  id: 12,
  categoryId: 1,
  displayName: { es: 'Café' },
  price: 30,
  sizes: [{ id: 7, sizeKey: 'REGULAR' }],
}
const savedLine: OrderItemResponse = {
  id: 102,
  orderId: 42,
  item: menuItem,
  quantity: 1,
  size: menuItem.sizes![0],
  attributes: [],
  unitPrice: 30,
  notes: '',
  status: 'PENDING',
}
const order = ref<OrderResponse>()
let serverOrder: OrderResponse
let wrapper: VueWrapper

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

beforeEach(async () => {
  vi.resetAllMocks()
  setLocale('es')
  vi.spyOn(ElNotification, 'success').mockReturnValue({ close: vi.fn<() => void>() })
  vi.spyOn(ElNotification, 'error').mockReturnValue({ close: vi.fn<() => void>() })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(APICallsProvider.getItems).mockResolvedValue([menuItem])
  vi.mocked(APICallsProvider.getCategories).mockResolvedValue([
    { id: 1, categoryKey: 'BREAKFAST', displayName: { es: 'Desayuno' } },
  ])
  vi.mocked(APICallsProvider.saveOrderItem).mockResolvedValue(savedLine)
  vi.mocked(APICallsProvider.deleteOrderItem).mockResolvedValue({ message: 'Eliminado' })
  vi.mocked(APICallsProvider.getOrders).mockImplementation(async () => [serverOrder])
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn<() => void>(),
      removeEventListener: vi.fn<() => void>(),
    })),
  )
  order.value = {
    id: 42,
    status: 'DRAFT',
    orderNumber: 'BORRADOR-42',
    currency: 'USD',
    decimals: 2,
    customer: 'Cliente sin guardar',
    table: { id: 3 },
    allergies: [{ id: 5 }],
    otherAllergies: 'Kiwi',
    notes: 'Notas sin guardar',
    togo: true,
    items: [
      {
        id: 101,
        orderId: 42,
        item: { id: 9, displayName: { es: 'Producto no disponible' } },
        quantity: 3,
        size: { id: 4, sizeKey: 'LARGE' },
        attributes: [{ id: 8, displayName: { es: 'Sin azúcar' } }],
        unitPrice: 25,
        notes: 'Para llevar',
        createdAt: '2026-11-05T12:00:00Z',
        status: 'PENDING',
      },
    ],
  }
  serverOrder = {
    id: 42,
    customer: 'Cliente del servidor',
    notes: 'Notas anteriores',
    items: [...structuredClone(toRaw(order.value).items)!, savedLine],
    itemsQty: 4,
    total: 105,
  }

  const Host = defineComponent({
    components: { CreateOrderItemView },
    setup: () => ({ order, open: ref(true) }),
    template: '<CreateOrderItemView v-model="open" v-model:current-order="order" />',
  })
  wrapper = mount(Host, {
    attachTo: document.body,
    global: {
      plugins: [ElementPlus, createI18n({ legacy: false, locale: 'es', messages: { es } })],
    },
  })
  await flushPromises()
})

afterEach(() => {
  wrapper.unmount()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const view = () => wrapper.getComponent(CreateOrderItemView)
const dom = () => new DOMWrapper(document.body)
const addButton = () => dom().get('.details-footer .el-button--primary')
const removalDialog = () => view().findAllComponents(ElDialog)[1]!

async function openItemDetails() {
  await dom().get('.add-item-button').trigger('click')
  await flushPromises()
}

async function addMenuItem() {
  await openItemDetails()
  await addButton().trigger('click')
  await flushPromises()
}

async function confirmRemoval() {
  await flushPromises()
  const confirm = removalDialog().findAll('.dialog-footer button').find((button) => button.text() === es.common.confirm)
  expect(confirm).toBeDefined()
  await confirm!.trigger('click')
  await flushPromises()
}

describe('Productos de una orden sincronizados con el backend', () => {
  it('cuenta unidades y calcula el total cuando el servidor no lo incluye', () => {
    expect(view().getComponent(ElBadge).props('value')).toBe(3)
    expect(dom().get('.order-total').text()).toBe('75,00\u00a0US$')
  })

  it('usa el total devuelto por el servidor', async () => {
    order.value = { ...order.value, total: 82.5 }
    await flushPromises()
    expect(dom().get('.order-total').text()).toBe('82,50\u00a0US$')
  })

  it('guarda primero y reemplaza las líneas y los totales con la consulta, sin mutar la orden anterior', async () => {
    const originalOrder = order.value!
    const originalItems = structuredClone(toRaw(originalOrder).items)
    // El servidor puede agrupar cantidades y devolver una línea distinta de la guardada.
    serverOrder.items = [{ ...savedLine, id: 500, quantity: 4, unitPrice: 28 }]
    serverOrder.total = 112

    await addMenuItem()

    expect(APICallsProvider.saveOrderItem).toHaveBeenCalledExactlyOnceWith(
      {
        orderId: 42,
        itemId: 12,
        sizeId: 7,
        quantity: 1,
        attributeIds: [],
        unitPrice: 30,
        notes: '',
      },
      { showLoading: false },
    )
    expect(APICallsProvider.getOrders).toHaveBeenCalledExactlyOnceWith(
      { id: 42 },
      { showLoading: false },
    )
    expect(originalOrder.items).toEqual(originalItems)
    expect(order.value?.items).toEqual(serverOrder.items)
    expect(order.value?.itemsQty).toBe(4)
    expect(order.value?.total).toBe(112)
    expect(order.value).toMatchObject({
      customer: 'Cliente sin guardar',
      table: { id: 3 },
      allergies: [{ id: 5 }],
      otherAllergies: 'Kiwi',
      notes: 'Notas sin guardar',
      togo: true,
    })
    expect(dom().get('.item-counter').text()).toBe('4')
    expect(dom().get('.order-total').text()).toBe('112,00\u00a0US$')
    expect(view().emitted('loading')).toEqual([[true], [false]])
  })

  it('no consulta ni modifica la orden cuando falla el guardado', async () => {
    vi.mocked(APICallsProvider.saveOrderItem).mockResolvedValueOnce(null)
    const originalOrder = order.value
    await addMenuItem()

    expect(order.value).toBe(originalOrder)
    expect(APICallsProvider.getOrders).not.toHaveBeenCalled()
    expect(ElNotification.success).not.toHaveBeenCalled()
    expect(ElNotification.error).toHaveBeenCalled()
    expect(addButton().attributes('disabled')).toBeUndefined()
    expect(view().emitted('loading')).toEqual([[true], [false]])
  })

  it('libera el bloqueo también ante una excepción del guardado', async () => {
    vi.mocked(APICallsProvider.saveOrderItem).mockRejectedValueOnce(new Error('Network error'))
    await addMenuItem()

    expect(APICallsProvider.getOrders).not.toHaveBeenCalled()
    expect(addButton().attributes('disabled')).toBeUndefined()
    expect(view().emitted('loading')).toEqual([[true], [false]])
  })

  it('bloquea clics repetidos hasta guardar y recargar', async () => {
    const pendingSave = deferred<OrderItemResponse | null>()
    const pendingRefresh = deferred<OrderResponse[] | null>()
    vi.mocked(APICallsProvider.saveOrderItem).mockReturnValueOnce(pendingSave.promise)
    vi.mocked(APICallsProvider.getOrders).mockReturnValueOnce(pendingRefresh.promise)
    await openItemDetails()
    await addButton().trigger('click')
    await addButton().trigger('click')
    expect(APICallsProvider.saveOrderItem).toHaveBeenCalledTimes(1)
    expect(APICallsProvider.getOrders).not.toHaveBeenCalled()

    pendingSave.resolve(savedLine)
    await flushPromises()
    expect(view().emitted('loading')).toEqual([[true]])
    expect(dom().get('.add-item-button').attributes('disabled')).toBeDefined()

    pendingRefresh.resolve([serverOrder])
    await flushPromises()
    expect(view().emitted('loading')).toEqual([[true], [false]])
  })

  it.each(['agregar', 'eliminar'])(
    'conserva el catálogo sin destellos al %s un ítem',
    async (action) => {
      const pendingRefresh = deferred<OrderResponse[] | null>()
      vi.mocked(APICallsProvider.getOrders).mockReturnValueOnce(pendingRefresh.promise)
      await dom().get('.my-header input').setValue('Café')
      const card = dom().get('.item-card').element
      const image = dom().get('.item-image').element
      const catalog = dom().get('.form-new-order-product').element
      catalog.scrollTop = 80

      if (action === 'agregar') {
        await addMenuItem()
      } else {
        serverOrder = { id: 42, items: [], itemsQty: 0, total: 0 }
        view().vm.removeItemFromOrder(order.value!.items![0]!)
        await confirmRemoval()
      }

      expect(dom().get('.item-card').element).toBe(card)
      expect(dom().get('.item-image').element).toBe(image)
      expect(dom().find('.el-alert').exists()).toBe(false)
      expect(view().emitted('sync-pending')).toBeUndefined()
      expect(dom().get('.add-item-button').attributes('disabled')).toBeDefined()

      pendingRefresh.resolve([serverOrder])
      await flushPromises()

      expect(dom().get('.item-card').element).toBe(card)
      expect(dom().get('.item-image').element).toBe(image)
      expect(catalog.scrollTop).toBe(80)
      expect((dom().get('.my-header input').element as HTMLInputElement).value).toBe('Café')
      expect(APICallsProvider.getItems).toHaveBeenCalledTimes(1)
      expect(APICallsProvider.getCategories).toHaveBeenCalledTimes(1)
      expect(view().findAllComponents(ElDialog)[0]!.props('modelValue')).toBe(true)
      expect(view().emitted('sync-pending')).toBeUndefined()
    },
  )

  it('permite reintentar solo la lectura si el cambio se guardó y falló la recarga', async () => {
    vi.mocked(APICallsProvider.getOrders).mockResolvedValueOnce(null)
    const originalOrder = order.value
    await addMenuItem()

    expect(order.value).toBe(originalOrder)
    expect(view().emitted('sync-pending')).toEqual([[true]])
    expect(dom().get('.add-item-button').attributes('disabled')).toBeDefined()
    expect(dom().get('.el-alert').text()).toContain('El cambio se guardó')

    await dom().get('.el-alert button').trigger('click')
    await flushPromises()

    expect(APICallsProvider.saveOrderItem).toHaveBeenCalledTimes(1)
    expect(APICallsProvider.getOrders).toHaveBeenCalledTimes(2)
    expect(APICallsProvider.getOrders).toHaveBeenLastCalledWith({ id: 42 }, { showLoading: false })
    expect(order.value?.items).toEqual(serverOrder.items)
    expect(view().emitted('sync-pending')).toEqual([[true], [false]])
    expect(dom().find('.el-alert').exists()).toBe(false)
  })

  it('no acepta la respuesta de una orden distinta como recarga', async () => {
    vi.mocked(APICallsProvider.getOrders).mockResolvedValueOnce([{ id: 99, items: [] }])
    const originalOrder = order.value
    await addMenuItem()

    expect(order.value).toBe(originalOrder)
    expect(view().emitted('sync-pending')).toEqual([[true]])
    expect(ElNotification.success).not.toHaveBeenCalled()
  })

  it('elimina la línea confirmada por su ID y consulta la orden sin restar cantidades localmente', async () => {
    order.value = {
      id: 42,
      status: 'PREPARING',
      items: [
        { id: 102, item: { id: 103 }, quantity: 1, notes: 'Otra línea' },
        { id: 103, item: menuItem, quantity: 2, unitPrice: 30, notes: 'Sin leche', status: 'PENDING' },
      ],
    }
    await flushPromises()
    const originalOrder = order.value
    serverOrder = { id: 42, items: [order.value.items![0]!], total: 20, itemsQty: 1 }

    view().vm.removeItemFromOrder({ ...order.value.items![1]! })
    await flushPromises()
    expect(APICallsProvider.deleteOrderItem).not.toHaveBeenCalled()
    expect(order.value).toBe(originalOrder)
    await confirmRemoval()

    expect(APICallsProvider.deleteOrderItem).toHaveBeenCalledExactlyOnceWith(103, {
      showLoading: false,
    })
    expect(APICallsProvider.getOrders).toHaveBeenCalledExactlyOnceWith(
      { id: 42 },
      { showLoading: false },
    )
    expect(order.value?.items).toEqual(serverOrder.items)
    expect(originalOrder.items).toHaveLength(2)
    expect(order.value?.total).toBe(20)
  })

  it('el botón de catálogo selecciona la última línea pendiente aunque haya una servida más reciente', async () => {
    const firstLine = { ...savedLine, id: 201 }
    const servedLine = { ...savedLine, id: 203, status: 'SERVED' as const }
    order.value = {
      id: 42,
      status: 'READY',
      items: [firstLine, { ...savedLine, id: 202 }, servedLine],
    }
    serverOrder = { id: 42, items: [firstLine, servedLine] }
    await flushPromises()
    await dom().get('.remove-item-button').trigger('click')
    expect(APICallsProvider.deleteOrderItem).not.toHaveBeenCalled()
    await confirmRemoval()
    expect(APICallsProvider.deleteOrderItem).toHaveBeenCalledExactlyOnceWith(202, {
      showLoading: false,
    })
    expect(order.value?.items).toEqual(serverOrder.items)
  })

  it.each(['IN_PREPARATON', 'SERVED', undefined] as const)(
    'permite agregar pero no eliminar una línea con estado %s, incluso en un borrador',
    async (status) => {
      const lockedLine = { ...savedLine, status }
      order.value = { ...order.value, items: [lockedLine] }
      const newLine = { ...savedLine, id: 104 }
      serverOrder = { ...order.value, items: [lockedLine, newLine] }
      await flushPromises()

      expect(dom().get('.item-counter').text()).toBe('1')
      expect(dom().find('.remove-item-button').exists()).toBe(false)
      // La línea actual de la orden prevalece sobre una copia desactualizada.
      view().vm.removeItemFromOrder(savedLine)
      await flushPromises()
      expect(removalDialog().props('modelValue')).toBe(false)

      await addMenuItem()

      expect(APICallsProvider.deleteOrderItem).not.toHaveBeenCalled()
      expect(APICallsProvider.saveOrderItem).toHaveBeenCalledTimes(1)
      expect(order.value?.items).toEqual([lockedLine, newLine])
    },
  )

  it('bloquea la eliminación si la recarga indica que la línea dejó de estar pendiente', async () => {
    const line = order.value!.items![0]!
    serverOrder = { ...serverOrder, items: [{ ...line, status: 'IN_PREPARATON' }] }
    view().vm.removeItemFromOrder(line)
    await flushPromises()
    expect(removalDialog().props('modelValue')).toBe(true)

    await view().vm.refreshOrder()
    await flushPromises()

    expect(order.value?.items?.[0]?.status).toBe('IN_PREPARATON')
    expect(removalDialog().props('modelValue')).toBe(false)
    view().getComponent(ConfirmDialog).vm.$emit('confirm')
    expect(APICallsProvider.deleteOrderItem).not.toHaveBeenCalled()
  })

  it('mantiene la confirmación si cambia el estado de la orden pero no el de la línea', async () => {
    const line = order.value!.items![0]!
    view().vm.removeItemFromOrder(line)
    serverOrder = { ...serverOrder, status: 'PREPARING' }
    await view().vm.refreshOrder()
    await flushPromises()

    expect(order.value?.status).toBe('PREPARING')
    expect(removalDialog().props('modelValue')).toBe(true)
    serverOrder = { ...serverOrder, items: [savedLine] }
    await confirmRemoval()

    expect(APICallsProvider.deleteOrderItem).toHaveBeenCalledExactlyOnceWith(line.id, {
      showLoading: false,
    })
  })

  it('no cambia las líneas ni cierra la confirmación si falla la eliminación', async () => {
    vi.mocked(APICallsProvider.deleteOrderItem).mockResolvedValueOnce(null)
    const originalOrder = order.value
    view().vm.removeItemFromOrder(order.value!.items![0]!)
    await confirmRemoval()

    expect(order.value).toBe(originalOrder)
    expect(APICallsProvider.getOrders).not.toHaveBeenCalled()
    expect(removalDialog().props('modelValue')).toBe(true)
    expect(view().emitted('loading')).toEqual([[true], [false]])
  })

  it('cancelar la eliminación no envía solicitudes', async () => {
    view().vm.removeItemFromOrder(order.value!.items![0]!)
    await flushPromises()
    await removalDialog().get('.dialog-footer button').trigger('click')
    expect(APICallsProvider.deleteOrderItem).not.toHaveBeenCalled()
  })

  it('no elimina líneas sin ID, inexistentes o sin orden activa', async () => {
    view().vm.removeItemFromOrder({ id: 999 })
    view().vm.removeItemFromOrder({ item: { id: 9 } })
    await flushPromises()
    expect(removalDialog().props('modelValue')).toBe(false)
    order.value = undefined
    await flushPromises()
    view().vm.removeItemFromOrder({ id: 101 })
    expect(APICallsProvider.deleteOrderItem).not.toHaveBeenCalled()
  })

  it('descarta la recarga si cambia la orden mientras la consulta sigue pendiente', async () => {
    const pendingRefresh = deferred<OrderResponse[] | null>()
    vi.mocked(APICallsProvider.getOrders).mockReturnValueOnce(pendingRefresh.promise)
    await addMenuItem()
    order.value = { id: 99, customer: 'Otra orden', items: [] }
    await flushPromises()
    pendingRefresh.resolve([serverOrder])
    await flushPromises()

    expect(order.value).toEqual({ id: 99, customer: 'Otra orden', items: [] })
    expect(ElNotification.success).not.toHaveBeenCalled()
  })

  it('requiere elegir tamaño cuando hay varias opciones', async () => {
    vi.mocked(APICallsProvider.getItems).mockResolvedValue([
      {
        ...menuItem,
        sizes: [{ id: 7 }, { id: 8 }],
      },
    ])
    // El catálogo ya cargado mantiene la referencia a este producto.
    const originalSizes = menuItem.sizes
    menuItem.sizes = [{ id: 7 }, { id: 8 }]
    try {
      await openItemDetails()
      expect(addButton().attributes('disabled')).toBeDefined()
      const sizeSelect = wrapper
        .findAllComponents(ElSelect)
        .find((select) => select.props('modelValue') === undefined)!
      sizeSelect.vm.$emit('update:modelValue', 8)
      await flushPromises()
      await addButton().trigger('click')
      await flushPromises()
      expect(APICallsProvider.saveOrderItem).toHaveBeenCalledWith(
        expect.objectContaining({ sizeId: 8 }),
        { showLoading: false },
      )
    } finally {
      menuItem.sizes = originalSizes
    }
  })

  it('no agrega productos sin una orden activa', async () => {
    order.value = undefined
    await flushPromises()
    await dom().get('.add-item-button').trigger('click')
    expect(dom().find('.details-footer').exists()).toBe(false)
    expect(APICallsProvider.saveOrderItem).not.toHaveBeenCalled()
  })
})
