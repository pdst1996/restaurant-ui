<script lang="ts" setup>
import { computed, ref, type Component } from 'vue'
import {
  DataAnalysis,
  Dish,
  Goods,
  HomeFilled,
  Menu as MenuIcon,
  MoonNight,
  Setting,
  Sunny,
  SwitchButton,
  Tickets,
  Wallet,
} from '@element-plus/icons-vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { useAuth } from '@/composables/useAuth'
import { Icon } from '@iconify/vue'
import LocaleSelector from './LocaleSelector.vue'
import Loader from './Loader.vue'
import NavigationMenu, { type MenuEntry, type MenuGroup, type MenuLink } from './NavigationMenu.vue'
import { isDarkTheme, setThemeMode } from '@/common/theme'

defineOptions({ name: 'RestaurantMenu' })

const { logout, can, user } = useAuth()
const router = useRouter()
const route = useRoute()
const { t } = useI18n()

const canOpenOrders = computed(() => can('orders:view') && can('orders:serve'))
const activeIndex = computed(() => {
  switch (route.name) {
    case 'order-new':
    case 'order-edit':
    case 'order-tickets':
      return canOpenOrders.value ? '/waiter' : '/'
    case 'checkout':
      return '/cash'
    case 'discounts':
      return route.query.from === 'cash' ? '/cash' : route.query.from === 'waiter' ? '/waiter' : '/'
    case 'table-plan':
      return '/'
    default:
      return route.path.replace(/\/$/, '') || '/'
  }
})

function group(index: string, label: string, icon: Component, children: (MenuLink & { show: boolean })[]): MenuGroup {
  return { index, label, icon, children: children.filter(child => child.show) }
}

const entries = computed(() => {
  const result: MenuEntry[] = [{ path: '/', label: 'menu.dashboard', icon: HomeFilled }]
  if (canOpenOrders.value) result.push({ path: '/waiter', label: 'menu.orders', icon: Tickets })
  if (can('orders:prepare') || can('stations:manage')) {
    result.push({ path: '/kitchen', label: 'ops.kitchen', icon: Dish })
  }
  result.push(
    group('products', 'menu.products', Goods, [
      { path: '/inventory', label: 'inventory.title', show: can('inventory:view') || can('inventory:manage') },
      { path: '/admin/items', label: 'ops.items', show: can('items:view') && can('items:manage') },
    ]),
    group('settings', 'menu.settings', Setting, [
      { path: '/admin/stations', label: 'kitchen.stations', show: can('stations:manage') },
      { path: '/admin/store-settings', label: 'settings.title', show: can('settings:view') || can('settings:manage') },
      { path: '/admin/users', label: 'ops.users', show: can('users:manage') },
      { path: '/admin/roles', label: 'ops.roles', show: can('roles:manage') && user.value?.role?.name === 'admin' },
    ]),
    group('register', 'ops.cash', Wallet, [
      { path: '/cash', label: 'ops.cash', show: can('orders:view') && can('payments:view') },
      { path: '/cash/shifts', label: 'shift.title', show: ['shifts:open', 'shifts:close', 'shifts:view_all', 'cash:move'].some(can) },
    ]),
    group('reporting', 'reports.title', DataAnalysis, [
      { path: '/reports', label: 'reports.title', show: can('reports:view') || can('reports:view_own') },
      { path: '/admin/audit', label: 'audit.title', show: can('audit:view') },
    ]),
  )
  return result.filter(entry => !('children' in entry) || entry.children.length > 0)
})
const mobileMenuOpen = ref(false)
const isDark = computed({
  get: () => isDarkTheme.value,
  set: (value: boolean) => {
    setThemeMode(value ? 'dark' : 'light')
  },
})

function handleSelect(index: string) {
  if (index.startsWith('/')) {
    router.push(index)
    mobileMenuOpen.value = false
  }
}

function handleLogout() {
  mobileMenuOpen.value = false
  logout()
  router.push({ name: 'login' })
}

</script>

<template>
  <el-header class="navbar">
    <el-row class="navbar-content">
      <el-space class="brand" :size="10">
        <el-avatar class="brand-mark" :size="38">PS</el-avatar>
        <el-text class="brand-name" size="large">{{ t('app.name') }}</el-text>
      </el-space>

      <NavigationMenu :entries="entries" :active-index="activeIndex" class="desktop-menu"
        mode="horizontal" @select="handleSelect" />

      <el-space class="desktop-actions" :size="12">

        <el-switch v-model="isDark" class="theme-switch" inline-prompt :active-icon="MoonNight" :inactive-icon="Sunny"
          :aria-label="t('theme.switchLabel')" :title="isDark ? t('theme.dark') : t('theme.light')" />
        <locale-selector />
        <el-button type="primary" round plain @click="handleLogout">
          <template #icon>
            <Icon icon="mdi:logout" width="1em" />
          </template>
          {{ t('menu.logout') }}
        </el-button>
        <loader />
      </el-space>

      <el-button class="mobile-toggle" circle :aria-label="t('nls.openMenu')" @click="mobileMenuOpen = true">
        <el-icon size="20">
          <MenuIcon />
        </el-icon>
      </el-button>
    </el-row>
  </el-header>

  <el-drawer v-model="mobileMenuOpen" :title="t('app.name')" direction="rtl" size="min(280px, 100%)" destroy-on-close>
    <NavigationMenu :entries="entries" :active-index="activeIndex" class="mobile-menu"
      mode="vertical" @select="handleSelect" />

    <el-space direction="vertical" fill class="mobile-actions">
      <locale-selector />
      <el-switch v-model="isDark" class="theme-switch theme-switch--mobile" inline-prompt :active-icon="MoonNight"
        :inactive-icon="Sunny" :aria-label="t('theme.switchLabel')"
        :title="isDark ? t('theme.dark') : t('theme.light')" />
      <el-button type="danger" round plain @click="handleLogout">
        <el-icon>
          <SwitchButton />
        </el-icon>
        {{ t('menu.logout') }}
      </el-button>
    </el-space>
  </el-drawer>
</template>

<style scoped>
.navbar {
  padding: 0 0px;
  border-bottom: 1px solid var(--app-border);
  background: var(--app-surface);
  box-shadow: var(--app-nav-shadow);
  backdrop-filter: blur(14px);
}

.navbar-content {
  flex-wrap: nowrap;
  align-items: center;
  gap: 16px;
  width: 100%;
  height: 100%;
  margin: 0 auto;
  padding: 0 1em 0 1em;
}

.brand {
  flex-shrink: 0;
}

.brand-mark {
  color: #fff;
  font-weight: 700;
  background: linear-gradient(135deg, var(--el-color-primary), var(--el-color-primary-dark-2));
  box-shadow: 0 6px 14px rgb(84 45 29 / 25%);
}

.brand-name {
  color: var(--app-text);
  font-weight: 700;
  letter-spacing: -0.02em;
}

.desktop-menu {
  --el-menu-base-level-padding: 10px;
  --el-menu-icon-width: 18px;
  flex: 1;
  min-width: 0;
  height: 100%;
  border-bottom: 0;
  background: transparent;
}

.desktop-actions {
  flex-shrink: 0;
}

.locale-select {
  width: 120px;
}

.mobile-toggle {
  display: none;
  margin-left: auto;
}

.mobile-menu {
  border-right: 0;
}

.mobile-actions {
  width: 100%;
  margin-top: 24px;
}

.theme-switch {
  --el-switch-on-color: var(--el-color-primary);
  --el-switch-off-color: var(--app-border);
}

.theme-switch--mobile {
  align-self: flex-start;
}

@media (max-width: 1279px) {
  .navbar {
    height: 64px;
    padding-inline: 16px;
  }

  .desktop-menu,
  .desktop-actions {
    display: none;
  }

  .mobile-toggle {
    display: inline-flex;
  }
}
</style>
