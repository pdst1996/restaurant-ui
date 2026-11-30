import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus, { ElDrawer, ElMenu, ElMenuItem, ElSubMenu } from 'element-plus'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import i18n, { setLocale } from '@/locales'
import Menu from '../Menu.vue'

vi.mock('@/common/theme', async () => {
  const { ref } = await import('vue')
  return { isDarkTheme: ref(false), setThemeMode: vi.fn() }
})
const auth = vi.hoisted(() => ({ permissions: [] as string[], role: 'admin', logout: vi.fn() }))
vi.mock('@/composables/useAuth', async () => {
  const { ref } = await import('vue')
  return { useAuth: () => ({
    can: (permission: string) => auth.permissions.includes(permission),
    user: ref({ role: { name: auth.role } }),
    logout: auth.logout,
  }) }
})

const permitted = [
  'orders:view', 'orders:serve', 'orders:prepare', 'inventory:view', 'items:view', 'items:manage',
  'stations:manage', 'settings:view', 'users:manage', 'roles:manage',
  'payments:view', 'shifts:open', 'reports:view', 'audit:view',
]

async function mountMenu(permissions = permitted, role = 'admin') {
  auth.permissions = permissions
  auth.role = role
  setLocale('es')
  const emptyView = { render: () => null }
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { path: '/cash/:id(\\d+)', name: 'checkout', component: emptyView },
    { path: '/:pathMatch(.*)*', component: emptyView },
  ] })
  await router.push('/')
  const wrapper = mount(Menu, {
    attachTo: document.body,
    global: { plugins: [ElementPlus, i18n, router], stubs: { LocaleSelector: true, Loader: true } },
  })
  return { wrapper, router }
}

afterEach(() => { document.body.replaceChildren() })

describe('Menú principal', () => {
  it('agrupa las opciones en el orden indicado y conserva el grupo activo en caja', async () => {
    const { wrapper, router } = await mountMenu()
    try {
      const desktop = wrapper.getComponent(ElMenu)
      expect(wrapper.findAll('.desktop-menu > li').map(item =>
        item.get(':scope > span, :scope > .el-sub-menu__title > span').text())).toEqual([
        'Panel', 'Órdenes', 'Cocina', 'Productos', 'Configuraciones', 'Caja', 'Reportes',
      ])
      const groups = desktop.findAllComponents(ElSubMenu)
      expect(groups.map(group => group.findAllComponents(ElMenuItem).map(link => link.props('index')))).toEqual([
        ['/inventory', '/admin/items'],
        ['/admin/stations', '/admin/store-settings', '/admin/users', '/admin/roles'],
        ['/cash', '/cash/shifts'],
        ['/reports', '/admin/audit'],
      ])
      await router.push('/cash/12')
      await flushPromises()
      expect(groups.find(group => group.props('index') === 'register')?.classes()).toContain('is-active')
    } finally { wrapper.unmount() }
  })

  it('omite los grupos vacíos y permite navegar desde un submenú móvil', async () => {
    const { wrapper, router } = await mountMenu(['inventory:view', 'roles:manage'], 'manager')
    try {
      expect(wrapper.getComponent(ElMenu).findAllComponents(ElSubMenu).map(group => group.props('index'))).toEqual(['products'])
      await wrapper.get('button.mobile-toggle').trigger('click')
      const drawer = wrapper.getComponent(ElDrawer)
      const mobile = drawer.getComponent(ElMenu)
      await mobile.get('.el-sub-menu__title').trigger('click')
      const links = mobile.findAllComponents(ElMenuItem)
      expect(links.map(link => link.props('index'))).toEqual(['/', '/inventory'])
      await links.find(link => link.props('index') === '/inventory')!.trigger('click')
      await flushPromises()
      expect(router.currentRoute.value.path).toBe('/inventory')
      expect(drawer.props('modelValue')).toBe(false)
    } finally { wrapper.unmount() }
  })
})
