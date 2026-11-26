<script lang="ts" setup>
import { computed, onMounted, ref, watch } from 'vue'
import {
  ArrowRight,
  CaretBottom,
  CaretTop,
  Food,
  Money,
  Plus,
  Service,
  Tickets,
  User,
} from '@element-plus/icons-vue'
import DataTable from '@/components/DataTable.vue'
import CreateOrderView from './CreateOrderView.vue'
import type { FilterOrderRequest, OrderResponse } from '../../api/types.ts'
import APICallsProvider from '@/common/APICallsProvider.ts'
import { useAuth } from '@/composables/useAuth.ts'
import { formatMoney, useStoreSettings } from '@/composables/useStoreSettings'
import i18n, { getLocale } from '@/locales'
import { useRouter } from 'vue-router'

const { user, can } = useAuth()
const router = useRouter()
const t = i18n.global.t
const store = useStoreSettings()
function showTotal(order: OrderResponse) {
  return formatMoney(order.total ?? 0, getLocale(), store.format?.regional, order.currency, order.decimals)
}
const canCreate = computed(() => can('orders:create') && can('orders:edit') && can('items:view'))

// Table variables
const activeOrders = ref<OrderResponse[]>([]);
const waiterOrders = ref<OrderResponse[]>([]);
const activeOrdersPage = ref(1)
const activeOrdersPageSize = ref(10)
const waiterOrdersPage = ref(1)
const waiterOrdersPageSize = ref(10)

// Order variables
const orderToModify = ref<OrderResponse>()

// Modal variables
const createOrderModal = ref(false)
const isStartingOrder = ref(false)
const ordersDialogVisible = ref(false)
const ordersView = ref<'active' | 'mine'>('active')

onMounted(() => {
  refreshTables();
})

const refreshTables = async () => {
  await Promise.all([
    fetchOrders(),
    fetchWaiterOrders()
  ])
}

const fetchOrders = async (): Promise<void> => {
  const filterOrders: FilterOrderRequest = {};
  activeOrders.value = (await APICallsProvider.getOrders(filterOrders)) ?? [];
};

const fetchWaiterOrders = async (): Promise<void> => {
  const waiterId = user.value?.id
  if (!waiterId) {
    waiterOrders.value = []
    return
  }
  const filterOrders: FilterOrderRequest = { waiterId };
  waiterOrders.value = (await APICallsProvider.getOrders(filterOrders)) ?? [];
};

function getHourFromTimestamp(date: string | undefined): string {
  if (!date) return ''
  const rowDate = new Date(date)
  return (
    rowDate.getHours().toString().padStart(2, '0') +
    ':' +
    rowDate.getMinutes().toString().padStart(2, '0')
  )
}

function openNewOrder(): void {
  if (!canCreate.value) return
  void router.push({ name: 'pos' })
}

function canEdit(order: OrderResponse): boolean {
  return can('orders:edit') && order.status !== 'PAID' && order.status !== 'CANCELLED' &&
    (can('orders:assign') || order.user?.id === user.value?.id)
}

function editOrder(order: OrderResponse): void {
  if (!canEdit(order)) return
  orderToModify.value = order
  ordersDialogVisible.value = false
  createOrderModal.value = true
}

const ordersDialogTitle = computed(() =>
  ordersView.value === 'active' ? 'Órdenes activas' : 'Mis órdenes',
)
const visibleOrders = computed(() =>
  ordersView.value === 'active' ? activeOrders.value : waiterOrders.value,
)
const ordersPage = computed({
  get: () => (ordersView.value === 'active' ? activeOrdersPage.value : waiterOrdersPage.value),
  set: (page: number) => {
    if (ordersView.value === 'active') activeOrdersPage.value = page
    else waiterOrdersPage.value = page
  },
})
const ordersPageSize = computed({
  get: () =>
    ordersView.value === 'active' ? activeOrdersPageSize.value : waiterOrdersPageSize.value,
  set: (size: number) => {
    if (ordersView.value === 'active') activeOrdersPageSize.value = size
    else waiterOrdersPageSize.value = size
  },
})

const openOrdersDialog = async (view: 'active' | 'mine'): Promise<void> => {
  if (view === 'active') {
    await fetchOrders();
  }
  else {
    await fetchWaiterOrders();
  }
  ordersView.value = view
  ordersDialogVisible.value = true
}

watch(createOrderModal, (open) => {
  if (open) return
  orderToModify.value = undefined
  void refreshTables()
})
</script>

<template>
  <div class="orders-page">
    <header class="page-heading">
      <span class="eyebrow">TODO LISTO PARA EL SERVICIO</span>
      <h1>Órdenes</h1>
    </header>

    <section aria-label="Acciones de órdenes">
      <el-row :gutter="20" class="action-cards">
        <el-col v-if="canCreate" :xs="24" :md="8">
          <article class="action-card action-card--create">
            <div class="action-card__top">
              <el-icon class="action-card__icon" :size="28">
                <Plus />
              </el-icon>
            </div>
            <h2>{{ t('pos.title') }}</h2>
            <p>{{ t('pos.intro') }}</p>
            <el-button class="action-card__button" :loading="isStartingOrder" :disabled="isStartingOrder"
              @click="openNewOrder">
              {{ t('pos.title') }}
              <el-icon>
                <ArrowRight />
              </el-icon>
            </el-button>
          </article>
        </el-col>
        <el-col :xs="24" :md="8">
          <article class="action-card action-card--active">
            <div class="action-card__top">
              <el-icon class="action-card__icon" :size="28">
                <Service />
              </el-icon>
              <span class="action-card__badge">{{ activeOrders.length }} en curso</span>
            </div>
            <h2>Órdenes activas</h2>
            <p>Todas las ordenes que estan siendo atendidas en este momento.</p>
            <el-button class="action-card__button" @click="openOrdersDialog('active')">
              Ver órdenes activas
              <el-icon>
                <ArrowRight />
              </el-icon>
            </el-button>
          </article>
        </el-col>
        <el-col :xs="24" :md="8">
          <article class="action-card action-card--mine">
            <div class="action-card__top">
              <el-icon class="action-card__icon" :size="28">
                <User />
              </el-icon>
              <span class="action-card__badge">{{ waiterOrders.length }} órdenes</span>
            </div>
            <h2>Mis órdenes</h2>
            <p>Solo las órdenes que tu has creado.</p>
            <el-button class="action-card__button" @click="openOrdersDialog('mine')">
              Ver mis órdenes
              <el-icon>
                <ArrowRight />
              </el-icon>
            </el-button>
          </article>
        </el-col>
      </el-row>
    </section>

    <footer class="statistics-section" aria-labelledby="statistics-title">
      <div class="statistics-heading">
        <el-icon :size="18">
          <Tickets />
        </el-icon>
        <h2 id="statistics-title">Resumen del día</h2>
      </div>
      <el-row :gutter="16" class="statistics-row">
        <el-col :xs="24" :sm="8">
          <div class="statistic-card">
            <el-statistic :value="98500">
              <template #title>
                <div class="statistic-title">
                  Órdenes del día
                  <el-tooltip effect="dark" content="Total de órdenes registradas hoy" placement="top">
                    <el-icon style="margin-left: 4px" :size="12">
                      <Service />
                    </el-icon>
                  </el-tooltip>
                </div>
              </template>
            </el-statistic>
            <div class="statistic-footer">
              <div class="footer-item">
                <span>vs. ayer</span>
                <span class="green">
                  24%
                  <el-icon>
                    <CaretTop />
                  </el-icon>
                </span>
              </div>
            </div>
          </div>
        </el-col>
        <el-col :xs="24" :sm="8">
          <div class="statistic-card">
            <el-statistic :value="693700" :precision="2" prefix="$">
              <template #title>
                <div class="statistic-title">
                  Ventas del día
                  <el-tooltip effect="dark" content="Importe de las ventas registradas hoy" placement="top">
                    <el-icon style="margin-left: 4px" :size="12">
                      <Food />
                    </el-icon>
                  </el-tooltip>
                </div>
              </template>
            </el-statistic>
            <div class="statistic-footer">
              <div class="footer-item">
                <span>vs. mes anterior</span>
                <span class="red">
                  12%
                  <el-icon>
                    <CaretBottom />
                  </el-icon>
                </span>
              </div>
            </div>
          </div>
        </el-col>
        <el-col :xs="24" :sm="8">
          <div class="statistic-card">
            <el-statistic :value="72000" :precision="2" prefix="$">
              <template #title>
                <div class="statistic-title">
                  Propinas del día
                  <el-tooltip effect="dark" content="Total de propinas registradas hoy" placement="top">
                    <el-icon style="margin-left: 4px" :size="12">
                      <Money />
                    </el-icon>
                  </el-tooltip>
                </div>
              </template>
            </el-statistic>
            <div class="statistic-footer">
              <div class="footer-item">
                <span>vs. ayer</span>
                <span class="green">
                  16%
                  <el-icon>
                    <CaretTop />
                  </el-icon>
                </span>
              </div>
            </div>
          </div>
        </el-col>
      </el-row>
    </footer>
  </div>

  <CreateOrderView v-if="can('orders:edit')" v-model="createOrderModal" @loading="isStartingOrder = $event" @created="refreshTables"
    :order-to-modify="orderToModify" />

  <el-dialog v-model="ordersDialogVisible" :title="ordersDialogTitle" width="min(1100px, 94vw)" top="6vh"
    class="orders-dialog" destroy-on-close>
    <p class="dialog-description">
      {{
        ordersView === 'active'
          ? 'Consulta los pedidos en curso de todas las mesas.'
          : 'Consulta tus pedidos del día.'
      }}
      <span>{{ visibleOrders.length }} órdenes</span>
    </p>
    <DataTable :key="ordersView" v-model:current-page="ordersPage" v-model:page-size="ordersPageSize"
      :data="visibleOrders" show-pagination stripe max-height="55vh">
      <el-table-column prop="table" label="Mesa" min-width="75">
        <template #default="scope">
          <span class="table-number-column">{{ (scope.row.table?.tableNumber !== undefined ? scope.row.table.tableNumber
            : '')
            }}</span>
        </template>
      </el-table-column>
      <el-table-column prop="user" label="Cliente" min-width="75">
        <template #default="scope">
          <span class="table-number-column">{{ (scope.row.customer !== undefined ? scope.row.customer : '')
            }}</span>
        </template>
      </el-table-column>
      <el-table-column label="Hora" min-width="85">
        <template #default="scope">{{ getHourFromTimestamp(scope.row.createdAt) }}</template>
      </el-table-column>
      <el-table-column prop="itemsQty" label="Artículos" min-width="90" />
      <el-table-column prop="total" label="Total" min-width="120">
        <template #default="scope">
          {{ showTotal(scope.row) }}
        </template>
      </el-table-column>
      <el-table-column v-if="ordersView === 'active'" prop="user" label="Mesero/a" min-width="75">
        <template #default="scope">
          <span class="table-number-column">{{ (scope.row.user?.fullName !== undefined ? scope.row.user.fullName : '')
            }}</span>
        </template>
      </el-table-column>
      <el-table-column v-if="ordersView === 'active'" prop="server" label="Mesero/a" min-width="110" />
      <el-table-column fixed="right" label="Acciones" min-width="120">
        <template #default="scope">
          <el-button v-if="canEdit(scope.row)" type="primary" round size="small" @click="editOrder(scope.row)">
            Modificar
          </el-button>
          <el-button v-if="can('discounts:apply') && scope.row.id && (canEdit(scope.row) || (scope.row.status === 'SERVED' && can('payments:create')))"
            round size="small" @click="router.push({ name: 'discounts', params: { id: scope.row.id } })">
            {{ t('discount.title') }}
          </el-button>
          <el-button v-if="can('orders:serve') && scope.row.id && (can('orders:assign') || scope.row.user?.id === user?.id)"
            round size="small" @click="router.push({ name: 'order-tickets', params: { id: scope.row.id } })">
            {{ t('kitchen.orderTickets') }}
          </el-button>
        </template>
      </el-table-column>
      <template #empty>No hay órdenes para mostrar.</template>
    </DataTable>
    <template #footer>
      <el-button @click="ordersDialogVisible = false">Cerrar</el-button>
    </template>
  </el-dialog>


</template>

<style scoped>
.orders-page {
  display: flex;
  flex-direction: column;
  gap: 32px;
  min-height: calc(100dvh - 102px);
  padding-top: 24px;
}

.eyebrow {
  color: var(--app-login-accent);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.14em;
}

.page-heading h1 {
  margin: 4px 0;
  color: var(--app-heading);
  font-size: clamp(28px, 4vw, 36px);
  font-weight: 750;
  letter-spacing: -0.04em;
}

.page-heading p {
  color: var(--app-text-muted);
}

.statistics-section {
  margin-top: auto;
  padding-top: 24px;
  border-top: 1px solid var(--app-border);
}

.statistics-heading {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 16px;
  color: var(--app-text-muted);
}

.statistics-heading h2 {
  font-size: 14px;
  font-weight: 600;
}

.statistic-card {
  height: 100%;
  padding: 18px 22px;
  border: 1px solid var(--app-border);
  border-radius: 16px;
  background: var(--app-surface-strong);
}

.el-statistic {
  --el-statistic-content-font-size: clamp(22px, 2.3vw, 28px);
}

.statistic-title {
  display: inline-flex;
  align-items: center;
  color: var(--app-text-muted);
}

.statistic-footer {
  margin-top: 8px;
  color: var(--app-text-muted);
  font-size: 12px;
}

.statistic-footer .footer-item {
  display: flex;
  align-items: center;
  gap: 6px;
}

.statistic-footer .footer-item span:last-child {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.green {
  padding: 0;
  color: var(--el-color-success);
}

.red {
  color: var(--el-color-danger);
}

.dialog-description {
  display: flex;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 20px;
  color: var(--app-text-muted);
}

.dialog-description span {
  font-weight: 600;
}

.table-number-column {
  font-weight: 700;
}

@media (hover: hover) and (prefers-reduced-motion: no-preference) {
  .action-card:hover {
    transform: translateY(-4px);
    box-shadow: var(--app-shadow);
  }
}

@media (max-width: 1100px) {
  .action-card {
    padding: 22px;
  }
}

@media (max-width: 768px) {
  .orders-page {
    min-height: calc(100dvh - 96px);
    gap: 24px;
    padding-top: 12px;
  }

  .action-card {
    min-height: 260px;
  }

  .action-card__top {
    margin-bottom: 18px;
  }
}
</style>
