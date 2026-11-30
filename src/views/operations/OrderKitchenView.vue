<script setup lang="ts">
import { Back, Delete, EditPen, Position, Refresh, Select } from '@element-plus/icons-vue'
import { computed, watch } from 'vue'
import { kitchenApi, type Ticket } from '@/api/kitchen'
import { operations } from '@/api/operations'
import { useKitchenUpdates } from '@/composables/useKitchenUpdates'
import { useMutation, useOperations, useQuery } from '@/composables/useOperations'
import { useStoreSettings } from '@/composables/useStoreSettings'
import { useAuthStore } from '@/stores/auth'
import { pinia } from '@/stores'
import OperationState from '@/components/OperationState.vue'
import KitchenTicketCard from './KitchenTicketCard.vue'
import { useRouter } from 'vue-router'

const props = defineProps<{ id: string }>()
const router = useRouter()
const { t, locale, reason } = useOperations()
const store = useStoreSettings()
const auth = useAuthStore(pinia)
const id = computed(() => Number(props.id))
const query = useQuery(async () => {
  const [order, tickets] = await Promise.all([operations.order(id.value), kitchenApi.tickets(id.value)])
  return { order, tickets }
})
const { value, loading, error, load } = query
const order = computed(() => value.value?.order)
const rounds = computed(() => {
  const grouped = new Map<number, Ticket[]>()
  for (const ticket of value.value?.tickets ?? []) {
    if (!grouped.has(ticket.round)) grouped.set(ticket.round, [])
    grouped.get(ticket.round)!.push(ticket)
  }
  return [...grouped]
})
const { saving, failure, run } = useMutation()
const owned = computed(() => auth.can('orders:assign') || auth.user?.id === order.value?.user?.id)
const editable = computed(() => !!order.value && owned.value && auth.can('orders:edit') && auth.can('orders:update_status'))
const open = computed(() => order.value?.status !== 'PAID' && order.value?.status !== 'CANCELLED')
const canAdd = computed(() => editable.value && auth.can('items:view') && (order.value?.status === 'PAID'
  ? auth.can('orders:reopen_paid') : open.value && (order.value?.status !== 'SERVED' || store.format?.allowAfterServed)))
const canSend = computed(() => editable.value && open.value && order.value?.items?.some((item) => !item.kitchenTicketId && !item.cancellationReason))
watch([id, locale], load, { immediate: true })
useKitchenUpdates(load)
async function dispatch() { if (await run(() => kitchenApi.send(id.value))) await load() }
async function deliver(ticket: Ticket) { if (await run(() => kitchenApi.change(ticket.id, 'DELIVERED'))) await load() }
async function cancel(id: number) {
  const why = await reason(t('kitchen.cancelLine'), 255)
  if (why && await run(() => kitchenApi.cancelLine(id, why))) await load()
}
const goBack = () => {
  // Verifica si existe historial previo dentro de la app
  if (window.history.state?.back) {
    router.back()
  } else {
    // Ruta alternativa si el usuario abrió la página directo en una pestaña nueva
    router.push({ name: 'order-edit', params: { id: order.value?.id } })
  }
}
</script>

<template>
  <section class="ops-page">
    <header class="ops-toolbar pos-title">
      <h1>{{ t('kitchen.orderTickets') }} · {{ order?.orderNumber }}</h1>
      <div class="pos-toolbar-actions">
        <el-button @click="goBack" :icon="Back" round plain>{{
          t('ops.orderBack')
          }}</el-button>
        <el-button @click="load" :icon="Refresh" round plain>{{ t('ops.refresh') }}</el-button>
        <!-- <el-button v-if="open && owned && auth.can('discounts:apply')" :to="{ name: 'discounts', params: { id }, query: { from: 'waiter' } }" tag="router-link" :icon="PriceTag" round plain>{{ t('discount.title') }}</el-button> -->
        <el-button v-if="canSend" :disabled="saving" @click="dispatch" type="primary" :icon="Position" round>{{
          t('pos.send') }}</el-button>
        <el-button v-if="canAdd" :to="{ name: 'order-edit', params: { id } }" type="primary" tag="router-link"
          :icon="EditPen" round>
          {{ t(order?.status === 'PAID' ? 'kitchen.reopen' : 'kitchen.addItems') }}
        </el-button>
      </div>
    </header>
    <p v-if="order?.status">{{ t('ops.status.' + order.status) }}</p>
    <el-alert v-if="failure" :title="failure" type="error" :closable="false" show-icon />
    <OperationState :loading="loading && !value" :error="error" :empty="!rounds.length" @retry="load">
      <section v-for="[round, tickets] in rounds" :key="round" class="round">
        <h2>{{ t(round === 1 ? 'kitchen.round' : 'kitchen.additional', { n: round }) }}</h2>
        <p role="status">{{t('kitchen.roundProgress', {
          ready: tickets.filter(ticket => ['READY',
            'DELIVERED'].includes(ticket.status)).length,
          total: tickets.filter(ticket => ticket.status !== 'CANCELLED').length
        })}}</p>
        <div class="round-grid">
          <KitchenTicketCard v-for="ticket in tickets" :key="ticket.id" :ticket="ticket"
            :paper-mm="store.format?.receipt.paperMm ?? 80">
            <template #line="{ line }">
              <el-button style="margin-left: 20px;"
                v-if="open && owned && !line.cancellationReason && auth.can('orders:edit') && auth.can('kitchen:cancel_item')"
                :disabled="saving" @click="cancel(line.id)" type="danger" :icon="Delete" round plain>{{
                  t('kitchen.cancelLine') }}</el-button>
            </template>
            <el-button v-if="open && owned && ticket.status === 'READY' && auth.can('orders:serve')" :disabled="saving"
              @click="deliver(ticket)" type="primary" :icon="Select" round>{{ t('kitchen.deliver') }}</el-button>
          </KitchenTicketCard>
        </div>
      </section>
    </OperationState>
  </section>
</template>

<style scoped>
.round {
  margin: 1rem 0;
}

.round-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 17rem), 1fr));
  gap: .75rem;
  align-items: start;
}
</style>
