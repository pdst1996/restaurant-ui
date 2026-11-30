<script setup lang="ts">
import { computed, watch } from 'vue'
import type { OrderResponse } from '@/api/types'
import { orderPath, type OrderStatus } from '@/api/operations'
import { useOperations, usePaged } from '@/composables/useOperations'
import { useAuthStore } from '@/stores/auth'
import { pinia } from '@/stores'
import OperationState from '@/components/OperationState.vue'
import { ArrowRight, Clock, CreditCard, Delete, Dish, EditPen } from '@element-plus/icons-vue'
import IconTable from '~icons/material-symbols/table-restaurant-rounded'


const props = defineProps<{
  mode: 'kitchen' | 'waiter' | 'cash'
  status: OrderStatus
  refresh: number
  saving: boolean
}>()
defineEmits<{
  change: [order: OrderResponse, status: OrderStatus]
  cancel: [order: OrderResponse]
  history: [order: OrderResponse]
}>()
const auth = useAuthStore(pinia)
const { t, money, date, text } = useOperations()
const waiterId = computed(() => props.mode === 'waiter' ? auth.user?.id : undefined)
const { rows, page, size, total, loading, error, load } = usePaged<OrderResponse>(orderPath,
  () => ({ status: props.status, waiterId: waiterId.value, includeLegacyPending: props.status === 'OPEN' }), 8)
watch(() => props.refresh, load)
const canTransition = (permission: string) => auth.can('orders:update_status') && auth.can(permission)
const name = (names?: Record<string, string>, fallback?: string) => text(names, fallback || '—')

function next(order: OrderResponse): OrderStatus | undefined {
  if (props.mode === 'kitchen' && canTransition('orders:prepare')) {
    if (order.status === 'OPEN' || order.status === 'CONFIRMED') return 'PREPARING'
    if (order.status === 'PREPARING') return 'READY'
  }
  if (props.mode === 'waiter' && order.user?.id === auth.user?.id &&
    order.status === 'READY' && !order.items?.some((item) => item.kitchenTicketId) && canTransition('orders:serve')) return 'SERVED'
}
</script>

<template>
  <section class="board-column">
    <h2>{{ t('ops.status.' + status) }} <el-tag round effect="plain">{{ total }}</el-tag></h2>
    <OperationState :loading="loading" :error="error" :empty="!rows.length" @retry="load">
      <el-card v-for="order in rows" :key="order.id" shadow="never" class="board-card">
        <h3>{{ order.orderNumber }}</h3>
        <el-tag type="primary">
          <IconTable />&nbsp;<span>{{ order.togo ? t('ops.takeaway') : order.table?.tableName ?? t('ops.noTable') }}
          </span>
        </el-tag>
        · {{
          date(order.createdAt)
        }}

        <p v-if="order.customer">{{ order.customer }}</p>
        <p v-if="mode === 'cash'">{{ money(order.total, order.currency, order.decimals) }}</p>
        <ul v-if="mode === 'kitchen' && order.items?.length">
          <li v-for="line in order.items" :key="line.id">
            {{ line.quantity }} × {{ name(line.item?.displayName, line.item?.sku) }}
            <span v-if="line.size"> · {{ name(line.size.displayName, line.size.sizeKey) }}</span>
            <span v-for="attr in line.attributes" :key="attr.id"> · {{ name(attr.displayName, attr.attributeKey)
            }}</span>
            <span v-if="line.notes"> — {{ line.notes }}</span>
          </li>
        </ul>
        <p v-if="mode === 'kitchen' && (order.allergies?.length || order.otherAllergies)" class="allergies">
          {{ t('ops.allergies') }}:
          {{[...(order.allergies?.map(a => name(a.displayName, a.allergyKey)) ?? []),
          order.otherAllergies].filter(Boolean).join(', ')}}
        </p>
        <p v-if="order.notes">{{ order.notes }}</p>
        <div class="ops-actions">
          <el-button v-if="next(order)" type="primary" size="small" round :icon="ArrowRight" :disabled="saving"
            @click="$emit('change', order, next(order)!)">
            {{ t('ops.transition.' + next(order)) }}
          </el-button>
          <el-button v-if="mode === 'cash' && order.id" size="large"
            :to="{ name: 'checkout', params: { id: order.id } }" type="primary" tag="router-link" :icon="CreditCard"
            round>{{ t(order.status === 'PAID' ?
              'ops.receipt' :
              'ops.checkout') }}</el-button>
          <el-button v-if="mode === 'waiter' && order.id && auth.can('orders:edit')"
            :to="{ name: 'order-edit', params: { id: order.id } }" size="small" tag="router-link" :icon="EditPen" round
            plain>{{ t('ops.edit') }}</el-button>
          <el-button
            v-if="order.id && (mode === 'waiter' || (mode === 'cash' && auth.can('orders:reopen_paid') && auth.can('orders:serve')))"
            :to="{ name: 'order-tickets', params: { id: order.id } }" size="small" tag="router-link" :icon="Dish" round
            plain>{{
              t('kitchen.orderTickets') }}</el-button>
          <el-button v-if="mode === 'waiter' && auth.can('orders:cancel')" size="small" type="danger" :icon="Delete"
            round plain :disabled="saving" @click="$emit('cancel', order)">{{ t('ops.cancelOrder') }}</el-button>
          <el-button size="small" text :icon="Clock" @click="$emit('history', order)">{{ t('ops.history') }}</el-button>
        </div>
      </el-card>
    </OperationState>
    <el-pagination v-if="total > size" v-model:current-page="page" class="ops-pagination" :page-size="size"
      :total="total" layout="prev, pager, next" :pager-count="5" small />
  </section>
</template>

<style scoped>
.board-column {
  min-width: 0;
  min-height: 270px;

  --card-accent: var(--app-login-accent);
  position: relative;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  width: 100%;
  padding: 8px 20px 15px 20px;
  border: 1px solid var(--app-border);
  border-radius: 10px;
  background: var(--el-fill-color-light);
  box-shadow: 0 8px 24px rgb(84 45 29 / 5%);
}

.board-column h2 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 1rem;
  gap: .5rem;
}

.board-card {
  margin-top: .65rem;
}

.board-card h3 {
  margin: 0;
  overflow-wrap: anywhere;
}

.board-card p,
.board-card ul {
  margin: .45rem 0;
  overflow-wrap: anywhere;
}

.board-card ul {
  padding-inline-start: 1.2rem;
}

.board-card .ops-actions {
  margin: .75rem 0 0;
  gap: .35rem;
}

.allergies {
  color: var(--el-color-danger);
  font-weight: 600;
}
</style>
