import { createRouter, createWebHistory } from 'vue-router'
import HomeView from '../views/HomeView.vue'
import LoginView from '@/views/LoginView.vue'
import MainLayout from '@/layouts/MainLayout.vue'
import NotFoundView from '@/views/NotFoundView.vue'
import { pinia } from '@/stores'
import { useAuthStore } from '@/stores/auth'

declare module 'vue-router' {
  interface RouteMeta {
    requiresAuth?: boolean
    permissions?: string[]
    adminOnly?: boolean
    settingsAccess?: boolean
    kitchenAccess?: boolean
    tablesAccess?: boolean
    anyPermission?: string[]
  }
}

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/login',
      name: 'login',
      component: LoginView,
      meta: { requiresAuth: false },
    },
    {
      path: '/',
      component: MainLayout,
      meta: { requiresAuth: true },
      children: [
        { path: '', name: 'home', component: HomeView },
        { path: 'dashboard', name: 'dashboard', component: () => import('@/views/orders/DashboardView.vue'), meta: { permissions: ['orders:view'] } },
        { path: 'orders', redirect: to => ({ name: 'dashboard', query: to.query, hash: to.hash }) },
        { path: 'orders/new', name: 'order-new', component: () => import('@/views/orders/PosView.vue'), props: route => ({ seedTable: Number(route.query.table) || undefined }), meta: { permissions: ['orders:create', 'orders:edit', 'items:view'] } },
        { path: 'orders/:id(\\d+)', name: 'order-edit', component: () => import('@/views/orders/PosView.vue'), props: route => ({ orderId: route.params.id }), meta: { permissions: ['orders:view', 'orders:edit'] } },
        { path: 'pos/new', redirect: to => ({ name: 'order-new', query: to.query, hash: to.hash }) },
        { path: 'pos/order/:orderId(\\d+)', redirect: to => ({ name: 'order-edit', params: { id: to.params.orderId }, query: to.query, hash: to.hash }) },
        { path: 'tables', name: 'table-plan', component: () => import('@/views/operations/TablePlanView.vue'), meta: { tablesAccess: true } },
        { path: 'cash/shifts', name: 'cash-shifts', component: () => import('@/views/operations/CashShiftView.vue'), meta: { anyPermission: ['shifts:open', 'shifts:close', 'shifts:view_all', 'cash:move'] } },
        { path: 'inventory', name: 'inventory', component: () => import('@/views/operations/InventoryView.vue'), meta: { anyPermission: ['inventory:view', 'inventory:manage'] } },
        { path: 'reports', name: 'reports', component: () => import('@/views/operations/ReportsView.vue'), meta: { anyPermission: ['reports:view', 'reports:view_own'] } },
        { path: 'order/:id(\\d+)/discounts', name: 'discounts', component: () => import('@/views/operations/DiscountView.vue'), props: true, meta: { permissions: ['discounts:apply'] } },
        { path: 'admin/audit', name: 'audit', component: () => import('@/views/admin/AuditView.vue'), meta: { permissions: ['audit:view'] } },
        { path: 'kitchen', name: 'kitchen', component: () => import('@/views/operations/KitchenBoard.vue'), meta: { kitchenAccess: true } },
        { path: 'waiter', name: 'waiter', component: () => import('@/views/operations/OrderBoard.vue'), props: { mode: 'waiter' }, meta: { permissions: ['orders:view', 'orders:serve'] } },
        { path: 'waiter/:id(\\d+)', name: 'order-tickets', component: () => import('@/views/operations/OrderKitchenView.vue'), props: true, meta: { permissions: ['orders:view', 'orders:serve'] } },
        { path: 'cash', name: 'cash', component: () => import('@/views/operations/OrderBoard.vue'), props: { mode: 'cash' }, meta: { permissions: ['orders:view', 'payments:view'] } },
        { path: 'cash/:id(\\d+)', name: 'checkout', component: () => import('@/views/operations/CheckoutView.vue'), props: true, meta: { permissions: ['orders:view', 'payments:view'] } },
        { path: 'admin/users', name: 'users', component: () => import('@/views/admin/UsersView.vue'), meta: { permissions: ['users:manage'] } },
        { path: 'admin/roles', name: 'roles', component: () => import('@/views/admin/RolesView.vue'), meta: { permissions: ['roles:manage'], adminOnly: true } },
        { path: 'admin/items', name: 'items', component: () => import('@/views/admin/ItemsView.vue'), meta: { permissions: ['items:view', 'items:manage'] } },
        { path: 'admin/stations', name: 'stations', component: () => import('@/views/admin/StationsView.vue'), meta: { permissions: ['stations:manage'] } },
        { path: 'admin/store-settings', name: 'store-settings', component: () => import('@/views/admin/StoreSettingsView.vue'), meta: { settingsAccess: true } },
        { path: 'forbidden', name: 'forbidden', component: () => import('@/views/ForbiddenView.vue') },
      ],
    },
    {
      path: '/:pathMatch(.*)*',
      name: 'not-found',
      component: NotFoundView,
      meta: { requiresAuth: false },
    },
  ],
})

router.beforeEach(async (to) => {
  const auth = useAuthStore(pinia)
  const logged = auth.checkSession() // revisa expiración en cada navegación

  if (to.meta.requiresAuth && !logged) {
    return { name: 'login', query: { redirect: to.fullPath } }
  }
  if (to.name === 'login' && logged) {
    return { name: 'home' }
  }
  if ((to.meta.permissions || to.meta.anyPermission || to.meta.settingsAccess || to.meta.kitchenAccess || to.meta.tablesAccess) && !auth.user?.role?.permissions) await auth.init()
  if (to.meta.requiresAuth && !auth.checkSession()) {
    return { name: 'login', query: { redirect: to.fullPath } }
  }
  if (to.name === 'dashboard' && auth.can('orders:prepare') && !['orders:serve', 'stations:manage',
    'payments:view', 'orders:edit', 'orders:assign'].some((permission) => auth.can(permission))) {
    return { name: 'kitchen' }
  }
  if ((to.meta.adminOnly && auth.user?.role?.name !== 'admin') ||
    (to.meta.settingsAccess && !auth.can('settings:view') && !auth.can('settings:manage')) ||
    (to.meta.kitchenAccess && !auth.can('orders:prepare') && !auth.can('stations:manage')) ||
    (to.meta.tablesAccess && !auth.can('tables:view') && !auth.can('tables:manage')) ||
    (to.meta.anyPermission && !to.meta.anyPermission.some((permission) => auth.can(permission))) ||
    to.meta.permissions?.some((permission) => !auth.can(permission))) {
    return { name: 'forbidden' }
  }
})

export default router
