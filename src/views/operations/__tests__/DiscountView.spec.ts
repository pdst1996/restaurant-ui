import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { beforeEach, expect, it, vi } from 'vitest'
import { discountApi } from '@/api/discounts'
import i18n, { setLocale } from '@/locales'
import DiscountView from '../DiscountView.vue'

vi.mock('vue-router', () => ({ useRoute: () => ({ query: {} }) }))
vi.mock('@/api/discounts', () => ({
  discountApi: { state: vi.fn<typeof discountApi.state>(), change: vi.fn<typeof discountApi.change>() },
}))

beforeEach(() => {
  setLocale('en')
  vi.resetAllMocks()
  localStorage.clear()
})

it('requests the manager only when the server requires approval, and clears the password after submitting', async () => {
  const state = { folio: 'ORDER-1', currency: 'MXN', decimals: 2, total: 100, grossSubtotal: 100, discount: 0,
    limit: 0.1, orderDiscount: 0, editable: true, lines: [{ id: 7, name: { en: 'Soup' }, sku: 'SOUP', quantity: 1, gross: 100, discount: 0 }] }
  vi.mocked(discountApi.state).mockResolvedValue(state)
  vi.mocked(discountApi.change).mockRejectedValueOnce({
    isAxiosError: true, response: { data: { error: { code: 'DISCOUNT_APPROVAL_REQUIRED' } } },
  }).mockImplementationOnce(async (_, body) => {
    expect(body.approval).toEqual({ identifier: 'supervisor', password: 'test-password' })
    return { ...state, total: 75, discount: 25, orderDiscount: 25, scope: 'ORDER' }
  })
  const view = mount(DiscountView, { props: { id: '12' }, global: { plugins: [ElementPlus, i18n], stubs: { RouterLink: RouterLinkStub } } })
  await flushPromises()
  expect(view.getComponent(RouterLinkStub).props('to')).toEqual({ name: 'dashboard' })
  expect(view.find('input[type=password]').exists()).toBe(false)
  await view.get('input[type=number]').setValue('25')
  await view.get('textarea').setValue('Promotion')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(view.text()).toContain('Manager approval')
  await view.get('input[autocomplete=off]:not([type=password])').setValue('supervisor')
  await view.get('input[type=password]').setValue('test-password')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(view.find('input[type=password]').exists()).toBe(false)
  expect(view.text()).toContain('75.00')
  expect(Object.values(localStorage)).not.toContain('test-password')
  view.unmount()
})
