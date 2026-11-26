<script setup lang="ts">
import { computed, ref } from 'vue'
import type { OrderResponse } from '@/api/types'
import { operations, type OrderStatus } from '@/api/operations'
import { useMutation, useOperations, useQuery } from '@/composables/useOperations'
import { useAuthStore } from '@/stores/auth'
import { pinia } from '@/stores'
import OperationState from '@/components/OperationState.vue'
import CreateOrderView from '@/views/orders/CreateOrderView.vue'
import OrderColumn from './OrderColumn.vue'
import { useKitchenUpdates } from '@/composables/useKitchenUpdates'

const props = defineProps<{ mode: 'kitchen' | 'waiter' | 'cash' }>()
const auth = useAuthStore(pinia)
const { t, date, reason } = useOperations()
const refresh = ref(0)
const columns = computed<OrderStatus[]>(() => ({
  kitchen: ['OPEN', 'PREPARING', 'READY'],
  waiter: ['DRAFT', 'OPEN', 'PREPARING', 'READY', 'SERVED'],
  cash: ['SERVED', 'PAID'],
}[props.mode]) as OrderStatus[])
const { saving, failure, run } = useMutation()
const editor = ref(false)
const selected = ref<OrderResponse>()
const historyOpen = ref(false)
const historyOrder = ref<OrderResponse>()
const { value: history, loading, error, load } = useQuery(() =>
  historyOrder.value?.id ? operations.history(historyOrder.value.id) : Promise.resolve([]))
const reload = () => { refresh.value++ }
useKitchenUpdates(reload, () => auth.can('orders:serve') || auth.can('orders:prepare') || auth.can('stations:manage'))

function edit(order?: OrderResponse) {
  selected.value = order
  editor.value = true
}
function showHistory(order: OrderResponse) {
  historyOrder.value = order
  historyOpen.value = true
  void load()
}
async function change(order: OrderResponse, next: OrderStatus) {
  if (order.id && await run(() => operations.change(order.id!, next))) reload()
}
async function cancel(order: OrderResponse) {
  if (!order.id) return
  const value = await reason(t('ops.cancelOrder'))
  if (value && await run(() => operations.cancel(order.id!, value))) reload()
}
</script>

<template>
  <section class="ops-page">
    <h1>{{ t('ops.' + mode) }}</h1>
    <div class="ops-toolbar">
      <el-button @click="reload">{{ t('ops.refresh') }}</el-button>
      <el-button v-if="mode === 'waiter' && auth.can('orders:create') && auth.can('orders:edit') && auth.can('items:view')" type="primary"
        @click="$router.push({ name: 'pos' })">{{ t('ops.newOrder') }}</el-button>
    </div>
    <el-alert v-if="failure" class="ops-error" :title="failure" type="error" :closable="false" show-icon />
    <div class="board">
      <OrderColumn v-for="status in columns" :key="mode + status" :mode="mode" :status="status"
        :refresh="refresh" :saving="saving" @change="change" @edit="edit" @cancel="cancel" @history="showHistory" />
    </div>
    <CreateOrderView v-if="mode === 'waiter' && auth.can('orders:edit')" v-model="editor" :order-to-modify="selected"
      @created="reload" @submitted="reload" />
    <el-dialog v-model="historyOpen" :title="t('ops.history') + ' · ' + (historyOrder?.orderNumber ?? '')" width="min(95vw, 36rem)">
      <OperationState :loading="loading" :error="error" :empty="!history?.length" @retry="load">
        <el-timeline>
          <el-timeline-item v-for="entry in history" :key="entry.id" :timestamp="date(entry.createdAt)">
            {{ entry.fromStatus ? t('ops.status.' + entry.fromStatus) + ' → ' : '' }}{{ t('ops.status.' + entry.toStatus) }}
            <p v-if="entry.actorId">{{ t('ops.actorId', { id: entry.actorId }) }}</p>
            <p v-if="entry.reason">{{ entry.reason }}</p>
          </el-timeline-item>
        </el-timeline>
      </OperationState>
    </el-dialog>
  </section>
</template>

<style scoped>
.board { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr)); gap: 1rem; align-items: start; }
</style>
