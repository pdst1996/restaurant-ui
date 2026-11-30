import { describe, expect, it, vi } from 'vitest'
import router from '..'

vi.mock('@/layouts/MainLayout.vue', () => ({ default: {} }))
vi.mock('@/stores/auth', () => ({
  useAuthStore: () => ({ user: { role: { permissions: [] } }, checkSession: () => true, can: () => true }),
}))

describe('unified order routes', () => {
  const component = () => {
    const { matched } = router.currentRoute.value
    return matched[matched.length - 1]?.components?.default
  }
  it.each(['/orders', '/dashboard'])('redirects %s to the home panel with its query and hash', async path => {
    await router.push(`${path}?table=2#list`)

    expect(router.currentRoute.value.name).toBe('home')
    expect(router.currentRoute.value.fullPath).toBe('/?table=2#list')
  })

  it('redirects legacy new order links with the table query', async () => {
    await router.push('/pos/new?table=12#pos-ticket')
    expect(router.currentRoute.value.fullPath).toBe('/orders/new?table=12#pos-ticket')
    expect(router.currentRoute.value.name).toBe('order-new')
  })

  it('redirects legacy edit links and uses the same component', async () => {
    await router.push({ name: 'order-new' })
    const newOrder = component()
    expect(newOrder).toBeDefined()
    expect(router.currentRoute.value.fullPath).toBe('/orders/new')
    await router.push('/pos/order/27?from=waiter')
    expect(router.currentRoute.value.fullPath).toBe('/orders/27?from=waiter')
    expect(router.currentRoute.value.params).toEqual({ id: '27' })
    expect(component()).toBe(newOrder)
  })
})
