import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, ref } from 'vue'
import ElementPlus, {
  ElButton,
  ElDialog,
  ElInput,
  ElMessage,
  ElNotification,
  ElSelect,
  ElSwitch,
} from 'element-plus'
import { createI18n } from 'vue-i18n'
import type { OrderResponse, UserResponse } from '@/api/types'
import APICallsProvider from '@/common/APICallsProvider'
import es from '@/locales/es.json'
import CreateOrderView from '../CreateOrderView.vue'
import CreateOrderItemView from '../CreateOrderItemView.vue'
import RestaurantCheckbox from '@/components/RestaurantCheckbox.vue'

vi.mock('@/common/APICallsProvider', () => ({
  default: {
    getOrders: vi.fn<typeof APICallsProvider.getOrders>(),
    saveOrder: vi.fn<typeof APICallsProvider.saveOrder>(),
    updateOrder: vi.fn<typeof APICallsProvider.updateOrder>(),
    cancelOrder: vi.fn<typeof APICallsProvider.cancelOrder>(),
    getTables: vi.fn<typeof APICallsProvider.getTables>(),
    getAllergies: vi.fn<typeof APICallsProvider.getAllergies>(),
  },
}))

const auth = vi.hoisted(() => ({ user: undefined as unknown, can: () => true }))
vi.mock('@/composables/useAuth', () => ({ useAuth: () => auth }))

let wrapper: VueWrapper
let user: ReturnType<typeof ref<UserResponse | null>>
let orderToModify: ReturnType<typeof ref<OrderResponse | undefined>>

const draft: OrderResponse = {
  id: 42,
  orderNumber: 'BORRADOR-42',
  user: { id: 7 },
  status: 'DRAFT',
  customer: 'Ana',
  table: { id: 3, tableName: 'Terraza' },
  allergies: [{ id: 5 }],
  otherAllergies: 'Kiwi',
  notes: 'Sin sal',
  togo: true,
  items: [{ id: 52, orderId: 42, item: { id: 9 }, quantity: 2, size: { id: 4 }, unitPrice: 25, status: 'PENDING' }],
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(ElMessage, 'success').mockReturnValue({ close: vi.fn<() => void>() })
  vi.spyOn(ElNotification, 'success').mockReturnValue({ close: vi.fn<() => void>() })
  user = ref<UserResponse | null>({ id: 7 })
  auth.user = user
  vi.mocked(APICallsProvider.getOrders).mockResolvedValue([])
  vi.mocked(APICallsProvider.saveOrder).mockImplementation(async (params) => ({
    ...params,
    id: 99,
    user: { id: params.waiterId },
  }))
  vi.mocked(APICallsProvider.getTables).mockResolvedValue([{ id: 3, tableName: 'Terraza' }])
  vi.mocked(APICallsProvider.updateOrder).mockImplementation(async (order) => ({ ...order }))
  vi.mocked(APICallsProvider.getAllergies).mockResolvedValue([
    { id: 5, displayName: { es: 'Leche' } },
  ])
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  const Host = defineComponent({
    components: { CreateOrderView },
    setup: () => {
      orderToModify = ref<OrderResponse>()
      return { open: ref(false), orderToModify }
    },
    template: '<CreateOrderView v-model="open" :order-to-modify="orderToModify" />',
  })
  wrapper = mount(Host, {
    attachTo: document.body,
    global: {
      plugins: [ElementPlus, createI18n({ legacy: false, locale: 'es', messages: { es } })],
      stubs: { CreateOrderItemView: true },
    },
  })
})

afterEach(() => {
  wrapper.unmount()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const view = () => wrapper.getComponent(CreateOrderView)
const draftDialog = () => view().findAllComponents(ElDialog)[0]!
const orderDialog = () => view().findAllComponents(ElDialog)[1]!

async function openFlow() {
  view().vm.$emit('update:modelValue', true)
  await flushPromises()
}

async function clickDraftButton(text: string) {
  const button = draftDialog()
    .findAll('button')
    .find((button) => button.text() === text)
  expect(button, `No se encontró el botón ${text}`).toBeDefined()
  await button!.trigger('click')
  await flushPromises()
}

describe('Inicio de una orden', () => {
  it('no consulta ni crea órdenes hasta abrir el flujo', () => {
    expect(APICallsProvider.getOrders).not.toHaveBeenCalled()
    expect(APICallsProvider.saveOrder).not.toHaveBeenCalled()
  })

  it('espera la consulta del mesero antes de crear un nuevo borrador', async () => {
    const pending = deferred<OrderResponse[] | null>()
    vi.mocked(APICallsProvider.getOrders).mockReturnValue(pending.promise)
    await openFlow()

    expect(APICallsProvider.getOrders).toHaveBeenCalledExactlyOnceWith({
      waiterId: 7,
      status: 'DRAFT',
    })
    expect(APICallsProvider.saveOrder).not.toHaveBeenCalled()
    expect(orderDialog().props('modelValue')).toBe(false)
    expect(view().emitted('loading')).toEqual([[true]])

    pending.resolve([])
    await flushPromises()

    expect(APICallsProvider.saveOrder).toHaveBeenCalledExactlyOnceWith({
      waiterId: 7,
      customer: '',
      orderNumber: expect.any(String),
      status: 'DRAFT',
    })
    expect(orderDialog().props('modelValue')).toBe(true)
    expect(draftDialog().props('modelValue')).toBe(false)
    expect(view().getComponent(CreateOrderItemView).props('currentOrder')?.id).toBe(99)
    expect(orderDialog().get('.order-header h3').text()).toBe(es.orders.create.titleCreate)
    expect(view().emitted('created')).toHaveLength(1)
    expect(view().emitted('loading')).toEqual([[true], [false]])
  })

  it('muestra los borradores y retoma una orden con sus datos sin crear otra', async () => {
    vi.mocked(APICallsProvider.getOrders).mockResolvedValue([draft])
    await openFlow()

    expect(draftDialog().props('modelValue')).toBe(true)
    expect(draftDialog().text()).toContain('BORRADOR-42')
    expect(orderDialog().props('modelValue')).toBe(false)
    expect(APICallsProvider.saveOrder).not.toHaveBeenCalled()

    await clickDraftButton('Retomar')

    expect(orderDialog().props('modelValue')).toBe(true)
    expect(draftDialog().props('modelValue')).toBe(false)
    expect(
      orderDialog()
        .findAllComponents(ElInput)
        .map((input) => input.props('modelValue')),
    ).toEqual(expect.arrayContaining(['Ana', 'Kiwi', 'Sin sal']))
    expect(view().getComponent(CreateOrderItemView).props('currentOrder')).toEqual(draft)
    expect(orderDialog().get('.order-header h3').text()).toBe('Modificar orden: BORRADOR-42')
    expect(APICallsProvider.saveOrder).not.toHaveBeenCalled()
  })

  it('permite crear otra orden y bloquea clics repetidos mientras se guarda', async () => {
    vi.mocked(APICallsProvider.getOrders).mockResolvedValue([draft])
    await openFlow()
    const pending = deferred<OrderResponse | null>()
    vi.mocked(APICallsProvider.saveOrder).mockReturnValue(pending.promise)

    await clickDraftButton('Crear nueva orden')
    await clickDraftButton('Crear nueva orden')

    expect(APICallsProvider.saveOrder).toHaveBeenCalledTimes(1)
    expect(draftDialog().props('showClose')).toBe(false)
    pending.resolve({ id: 100, orderNumber: 'NUEVA', status: 'DRAFT' })
    await flushPromises()
    expect(orderDialog().props('modelValue')).toBe(true)
    expect(view().getComponent(CreateOrderItemView).props('currentOrder')?.id).toBe(100)
  })

  it.each(['Retomar', 'Crear nueva orden'])(
    'mantiene el formulario abierto al terminar el cierre de borradores tras %s',
    async (action) => {
      vi.mocked(APICallsProvider.getOrders).mockResolvedValue([draft])
      await openFlow()
      await clickDraftButton(action)

      expect(orderDialog().props('modelValue')).toBe(true)
      const order = view().getComponent(CreateOrderItemView).props('currentOrder')

      // ElDialog emite este evento al terminar la animación, incluso si se cerró por código.
      draftDialog().vm.$emit('update:modelValue', false)
      await flushPromises()

      expect(view().props('modelValue')).toBe(true)
      expect(orderDialog().props('modelValue')).toBe(true)
      expect(view().getComponent(CreateOrderItemView).props('currentOrder')).toEqual(order)
    },
  )

  it('cerrar el selector de borradores cancela el flujo sin crear una orden', async () => {
    vi.mocked(APICallsProvider.getOrders).mockResolvedValue([draft])
    await openFlow()

    draftDialog().vm.$emit('update:modelValue', false)
    await flushPromises()

    expect(view().props('modelValue')).toBe(false)
    expect(orderDialog().props('modelValue')).toBe(false)
    expect(APICallsProvider.saveOrder).not.toHaveBeenCalled()
  })

  it('cancelar la selección no crea una orden y volver a abrir consulta de nuevo', async () => {
    vi.mocked(APICallsProvider.getOrders).mockResolvedValue([draft])
    await openFlow()
    await clickDraftButton('Cancelar')
    expect(view().props('modelValue')).toBe(false)
    expect(APICallsProvider.saveOrder).not.toHaveBeenCalled()

    await openFlow()
    expect(APICallsProvider.getOrders).toHaveBeenCalledTimes(2)
  })

  it('no crea órdenes si la consulta falla y permite intentar de nuevo', async () => {
    vi.mocked(APICallsProvider.getOrders).mockResolvedValueOnce(null)
    await openFlow()
    expect(APICallsProvider.saveOrder).not.toHaveBeenCalled()
    expect(view().props('modelValue')).toBe(false)

    await openFlow()
    expect(APICallsProvider.saveOrder).toHaveBeenCalledTimes(1)
  })

  it('no abre el formulario si falla el guardado y vuelve a consultar al reintentar', async () => {
    vi.mocked(APICallsProvider.saveOrder).mockResolvedValueOnce(null)
    await openFlow()
    expect(view().props('modelValue')).toBe(false)
    expect(orderDialog().props('modelValue')).toBe(false)
    expect(view().emitted('created')).toBeUndefined()

    await openFlow()
    expect(APICallsProvider.getOrders).toHaveBeenCalledTimes(2)
    expect(orderDialog().props('modelValue')).toBe(true)
  })

  it('no consulta ni guarda con un mesero desconocido', async () => {
    user.value = null
    await openFlow()
    expect(APICallsProvider.getOrders).not.toHaveBeenCalled()
    expect(APICallsProvider.saveOrder).not.toHaveBeenCalled()
    expect(view().props('modelValue')).toBe(false)
  })

  it('no crea una orden si el usuario cambia mientras se consultan sus borradores', async () => {
    const pending = deferred<OrderResponse[] | null>()
    vi.mocked(APICallsProvider.getOrders).mockReturnValue(pending.promise)
    await openFlow()
    user.value = { id: 8 }
    pending.resolve([])
    await flushPromises()
    expect(APICallsProvider.saveOrder).not.toHaveBeenCalled()
    expect(view().props('modelValue')).toBe(false)
  })

  it('usa el ID de la mesa al retomar y crea un número distinto en cada orden nueva', async () => {
    vi.mocked(APICallsProvider.getOrders)
      .mockResolvedValueOnce([{ ...draft, togo: false }])
      .mockResolvedValueOnce([{ ...draft, togo: false }])
    await openFlow()
    await clickDraftButton('Retomar')
    expect(orderDialog().getComponent(ElSelect).props('modelValue')).toBe(3)
    await orderDialog().get('.order-header__actions button').trigger('click')
    await flushPromises()
    await openFlow()
    const firstNumber = vi.mocked(APICallsProvider.saveOrder).mock.calls[0]![0].orderNumber
    await orderDialog().get('.order-header__actions button').trigger('click')
    await flushPromises()
    await openFlow()
    expect(vi.mocked(APICallsProvider.saveOrder).mock.calls[1]![0].orderNumber).not.toBe(
      firstNumber,
    )
  })
})

describe('Modificar una orden desde el listado', () => {
  it.each(['DRAFT', 'PREPARING'] as const)(
    'abre la orden seleccionada con su estado actual (%s) en lugar de crear otra',
    async (status) => {
      orderToModify.value = { id: 42, status: status === 'DRAFT' ? 'OPEN' : 'DRAFT' }
      const latest: OrderResponse = {
        ...draft,
        status,
        user: { id: 8 },
        items: [...draft.items!, { id: 53, item: { id: 10 }, status: 'SERVED' }],
      }
      vi.mocked(APICallsProvider.getOrders).mockResolvedValue([latest])

      await openFlow()

      expect(APICallsProvider.getOrders).toHaveBeenCalledExactlyOnceWith({ id: 42 })
      expect(APICallsProvider.saveOrder).not.toHaveBeenCalled()
      expect(draftDialog().props('modelValue')).toBe(false)
      expect(orderDialog().get('.order-header h3').text()).toBe('Modificar orden: BORRADOR-42')
      expect(view().getComponent(CreateOrderItemView).props('currentOrder')).toEqual(latest)
      const [pendingCard, servedCard] = orderDialog().findAll('.item-card')
      expect(pendingCard!.find('.remove-item-button').exists()).toBe(true)
      expect(servedCard!.find('.remove-item-button').exists()).toBe(false)
      expect(orderDialog().text()).toContain(es.orders.create.messages.onlyPendingItemsRemovable)
      expect(orderDialog().get('.add-item-btn').attributes('disabled')).toBeUndefined()
    },
  )

  it('no crea un borrador como alternativa si no encuentra la orden seleccionada', async () => {
    orderToModify.value = { id: 123 }
    await openFlow()

    expect(APICallsProvider.getOrders).toHaveBeenCalledExactlyOnceWith({ id: 123 })
    expect(APICallsProvider.saveOrder).not.toHaveBeenCalled()
    expect(view().props('modelValue')).toBe(false)
    expect(orderDialog().props('modelValue')).toBe(false)
  })

  it('guarda los cambios sin regresar la orden a borrador ni cambiar su estado', async () => {
    orderToModify.value = { id: 42 }
    const latest = { ...draft, status: 'PREPARING' as const }
    vi.mocked(APICallsProvider.getOrders).mockResolvedValue([latest])
    await openFlow()

    const actions = orderDialog().get('.order-header__actions')
    expect(actions.text()).not.toContain(es.orders.create.draft)
    await actions.get('button:last-child').trigger('click')
    const confirm = view().findAllComponents(ElButton).find((button) => button.props('type') === 'success')!
    await confirm.trigger('click')
    await flushPromises()

    expect(APICallsProvider.updateOrder).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: 42, status: 'PREPARING' }),
    )
    expect(ElNotification.success).toHaveBeenCalledWith(es.orders.create.messages.orderUpdated)
    expect(view().props('modelValue')).toBe(false)
  })
})

describe('Guardado y sincronización de la orden', () => {
  const draftButton = () => orderDialog().get('.order-header__actions button:nth-child(2)')
  const submitButton = () => orderDialog().get('.order-header__actions button:last-child')
  const confirmButton = () =>
    view()
      .findAllComponents(ElButton)
      .find((button) => button.props('type') === 'success')!

  async function resumeOrder(order: OrderResponse = draft) {
    vi.mocked(APICallsProvider.getOrders).mockResolvedValue([order])
    await openFlow()
    await clickDraftButton('Retomar')
  }

  it('consulta la versión actual del borrador antes de retomarlo', async () => {
    const latestOrder = { ...draft, customer: 'Cliente actualizado', total: 120 }
    vi.mocked(APICallsProvider.getOrders)
      .mockResolvedValueOnce([draft])
      .mockResolvedValueOnce([latestOrder])
    await openFlow()
    await clickDraftButton('Retomar')

    expect(APICallsProvider.getOrders).toHaveBeenLastCalledWith({
      id: 42,
      waiterId: 7,
      status: 'DRAFT',
    })
    expect(view().getComponent(CreateOrderItemView).props('currentOrder')).toEqual(latestOrder)
  })

  it('edita y guarda la misma orden, sin un segundo objeto de formulario', async () => {
    await resumeOrder({ ...draft, togo: false })
    const input = orderDialog()
      .findAllComponents(ElInput)
      .find((input) => input.props('modelValue') === 'Ana')!
    input.vm.$emit('update:modelValue', '  Luis  ')
    await flushPromises()

    expect(view().getComponent(CreateOrderItemView).props('currentOrder')?.customer).toBe(
      '  Luis  ',
    )
    expect(draft.customer).toBe('Ana')
    await draftButton().trigger('click')
    await flushPromises()

    expect(APICallsProvider.updateOrder).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        id: 42,
        customer: 'Luis',
        status: 'DRAFT',
        user: { id: 7 },
        table: { id: 3, tableName: 'Terraza' },
        allergies: [{ id: 5 }],
        otherAllergies: 'Kiwi',
        items: draft.items,
      }),
    )
    expect(view().getComponent(CreateOrderItemView).props('currentOrder')?.customer).toBe('Luis')
    expect(view().props('modelValue')).toBe(true)
    expect(ElMessage.success).toHaveBeenCalledWith(es.orders.create.messages.draftSaved)
  })

  it('no envía la opción de alergia Otra como un ID al guardar', async () => {
    await resumeOrder()
    const checkboxes = orderDialog().findAllComponents(RestaurantCheckbox)
    expect(checkboxes[0]!.props('modelValue')).toEqual([5, 11111111])
    checkboxes[0]!.vm.$emit('update:modelValue', [5])
    await flushPromises()
    await draftButton().trigger('click')
    await flushPromises()

    expect(APICallsProvider.updateOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        allergies: [expect.objectContaining({ id: 5 })],
        otherAllergies: '',
      }),
    )
  })

  it('al borrar la mesa no conserva la selección anterior', async () => {
    await resumeOrder({ ...draft, togo: false })
    orderDialog().getComponent(ElSelect).vm.$emit('update:modelValue', undefined)
    await flushPromises()
    expect(submitButton().attributes('disabled')).toBeDefined()
    await draftButton().trigger('click')
    await flushPromises()
    expect(APICallsProvider.updateOrder).toHaveBeenCalledWith(
      expect.objectContaining({ table: undefined }),
    )
  })

  it.each(['null', 'exception'])(
    'libera el bloqueo y conserva los datos si guardar falla: %s',
    async (failure) => {
      await resumeOrder()
      if (failure === 'null') vi.mocked(APICallsProvider.updateOrder).mockResolvedValueOnce(null)
      else vi.mocked(APICallsProvider.updateOrder).mockRejectedValueOnce(new Error('Network error'))
      const originalOrder = view().getComponent(CreateOrderItemView).props('currentOrder')
      await draftButton().trigger('click')
      await flushPromises()

      expect(draftButton().attributes('disabled')).toBeUndefined()
      expect(view().props('modelValue')).toBe(true)
      expect(view().getComponent(CreateOrderItemView).props('currentOrder')).toBe(originalOrder)
      expect(ElMessage.success).not.toHaveBeenCalled()
      expect(view().emitted('loading')?.slice(-2)).toEqual([[true], [false]])
    },
  )

  it('confirma una sola vez y emite la respuesta persistida después del éxito', async () => {
    await resumeOrder()
    const pending = deferred<OrderResponse | null>()
    vi.mocked(APICallsProvider.updateOrder).mockReturnValueOnce(pending.promise)
    await submitButton().trigger('click')
    await flushPromises()
    await confirmButton().trigger('click')
    await confirmButton().trigger('click')
    expect(APICallsProvider.updateOrder).toHaveBeenCalledTimes(1)
    expect(view().emitted('submitted')).toBeUndefined()
    expect(view().props('modelValue')).toBe(true)
    expect(APICallsProvider.updateOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'OPEN',
        table: undefined,
        otherAllergies: 'Kiwi',
      }),
    )

    const savedOrder = { ...draft, status: 'OPEN' as const, total: 125 }
    pending.resolve(savedOrder)
    await flushPromises()
    expect(view().emitted('submitted')).toEqual([[savedOrder]])
    expect(view().props('modelValue')).toBe(false)
    expect(ElNotification.success).toHaveBeenCalled()
  })

  it('no cierra el resumen ni anuncia éxito si falla confirmar', async () => {
    await resumeOrder()
    vi.mocked(APICallsProvider.updateOrder).mockResolvedValueOnce(null)
    await submitButton().trigger('click')
    await flushPromises()
    await confirmButton().trigger('click')
    await flushPromises()

    expect(view().findAllComponents(ElDialog)[2]!.props('modelValue')).toBe(true)
    expect(view().emitted('submitted')).toBeUndefined()
    expect(ElNotification.success).not.toHaveBeenCalled()
    expect(confirmButton().props('disabled')).toBe(false)
  })

  it('bloquea guardar y confirmar mientras los ítems se guardan o esperan recarga', async () => {
    await resumeOrder()
    const itemsView = view().getComponent(CreateOrderItemView)
    itemsView.vm.$emit('loading', true)
    await flushPromises()
    expect(draftButton().attributes('disabled')).toBeDefined()
    expect(submitButton().attributes('disabled')).toBeDefined()
    expect(orderDialog().findAll('.el-loading-mask').some((mask) => mask.isVisible())).toBe(false)

    itemsView.vm.$emit('sync-pending', true)
    itemsView.vm.$emit('loading', false)
    await flushPromises()
    expect(draftButton().attributes('disabled')).toBeDefined()
    expect(submitButton().attributes('disabled')).toBeDefined()
    itemsView.vm.$emit('sync-pending', false)
    await flushPromises()
    expect(draftButton().attributes('disabled')).toBeUndefined()
    expect(submitButton().attributes('disabled')).toBeUndefined()
  })

  it('no oculta un borrador si el backend rechaza su cancelación', async () => {
    vi.mocked(APICallsProvider.getOrders).mockResolvedValue([draft])
    vi.mocked(APICallsProvider.cancelOrder).mockResolvedValueOnce(null)
    await openFlow()
    await clickDraftButton('Cancelar orden')
    const dialog = view().findAllComponents(ElDialog).slice(-1)[0]!
    await dialog.get('textarea').setValue('Cliente cambió de opinión')
    await dialog.get('.dialog-footer .el-button--danger').trigger('click')
    await flushPromises()
    expect(draftDialog().text()).toContain('BORRADOR-42')
    expect(ElMessage.success).not.toHaveBeenCalled()
  })

  it('vuelve a consultar los borradores después de cancelar, sin filtrar el arreglo local', async () => {
    vi.mocked(APICallsProvider.getOrders).mockResolvedValueOnce([draft]).mockResolvedValueOnce([])
    vi.mocked(APICallsProvider.cancelOrder).mockResolvedValueOnce({ ...draft, status: 'CANCELLED' })
    await openFlow()
    await clickDraftButton('Cancelar orden')
    const dialog = view().findAllComponents(ElDialog).slice(-1)[0]!
    await dialog.get('textarea').setValue('Cliente cambió de opinión')
    await dialog.get('.dialog-footer .el-button--danger').trigger('click')
    await flushPromises()
    expect(APICallsProvider.cancelOrder).toHaveBeenCalledWith(42, 'Cliente cambió de opinión')
    expect(APICallsProvider.getOrders).toHaveBeenLastCalledWith({ waiterId: 7, status: 'DRAFT' })
    expect(draftDialog().text()).not.toContain('BORRADOR-42')
  })
})

describe('Validación al confirmar una orden', () => {
  const submitButton = () => orderDialog().get('.order-header__actions button:last-child')
  const confirmButton = () =>
    view()
      .findAllComponents(ElButton)
      .find((button) => button.props('type') === 'success')!

  it.each<{ name: string; changes: Partial<OrderResponse>; disabled: boolean }>([
    { name: 'sin productos', changes: { items: [] }, disabled: true },
    { name: 'sin lista de productos', changes: { items: undefined }, disabled: true },
    { name: 'con cantidad cero', changes: { items: [{ quantity: 0 }] }, disabled: true },
    { name: 'con cantidad negativa', changes: { items: [{ quantity: -1 }] }, disabled: true },
    { name: 'sin cantidad', changes: { items: [{}] }, disabled: true },
    { name: 'sin cliente', changes: { customer: '' }, disabled: true },
    { name: 'con cliente en blanco', changes: { customer: '   ' }, disabled: true },
    { name: 'en restaurante sin mesa', changes: { togo: false, table: undefined }, disabled: true },
    { name: 'en restaurante con mesa', changes: { togo: false }, disabled: false },
    { name: 'para llevar sin mesa', changes: { togo: true, table: undefined }, disabled: false },
  ])('$name', async ({ changes, disabled }) => {
    vi.mocked(APICallsProvider.getOrders).mockResolvedValue([{ ...draft, ...changes }])
    await openFlow()
    await clickDraftButton('Retomar')

    expect(submitButton().attributes('disabled') !== undefined).toBe(disabled)
  })

  it('revalida ambos botones cuando cambian los productos y los datos del formulario', async () => {
    vi.mocked(APICallsProvider.getOrders).mockResolvedValue([{ ...draft, togo: false }])
    await openFlow()
    await clickDraftButton('Retomar')
    await submitButton().trigger('click')
    await flushPromises()
    expect(confirmButton().props('disabled')).toBe(false)

    const itemsView = view().getComponent(CreateOrderItemView)
    itemsView.vm.$emit('update:currentOrder', { ...draft, togo: false, items: [] })
    await flushPromises()
    expect(submitButton().attributes('disabled')).toBeDefined()
    expect(confirmButton().props('disabled')).toBe(true)

    itemsView.vm.$emit('update:currentOrder', { ...draft, togo: false })
    await flushPromises()
    expect(confirmButton().props('disabled')).toBe(false)

    const customerInput = orderDialog()
      .findAllComponents(ElInput)
      .find((input) => input.props('modelValue') === 'Ana')!
    customerInput.vm.$emit('update:modelValue', '  ')
    await flushPromises()
    expect(confirmButton().props('disabled')).toBe(true)
    customerInput.vm.$emit('update:modelValue', 'Luis')
    orderDialog().getComponent(ElSelect).vm.$emit('update:modelValue', undefined)
    await flushPromises()
    expect(confirmButton().props('disabled')).toBe(true)
    orderDialog().getComponent(ElSwitch).vm.$emit('update:modelValue', true)
    await flushPromises()
    expect(submitButton().attributes('disabled')).toBeUndefined()
    expect(confirmButton().props('disabled')).toBe(false)
  })
})
