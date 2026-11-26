<script setup lang="ts">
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

const props = defineProps<{ id: string }>()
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
</script>

<template>
  <section class="ops-page">
    <div class="ops-toolbar">
      <h1>{{ t('kitchen.orderTickets') }} · {{ order?.orderNumber }}</h1>
      <RouterLink :to="{ name: 'waiter' }" class="el-button">{{ t('ops.waiter') }}</RouterLink>
      <button type="button" class="el-button" @click="load">{{ t('ops.refresh') }}</button>
      <RouterLink v-if="open && owned && auth.can('discounts:apply')" :to="{ name: 'discounts', params: { id }, query: { from: 'waiter' } }" class="el-button">{{ t('discount.title') }}</RouterLink>
      <button v-if="canSend" type="button" class="el-button el-button--primary" :disabled="saving" @click="dispatch">{{ t('pos.send') }}</button>
      <RouterLink v-if="canAdd" :to="{ name: 'pos-add', params: { orderId: id } }" class="el-button el-button--primary">
        {{ t(order?.status === 'PAID' ? 'kitchen.reopen' : 'kitchen.addItems') }}
      </RouterLink>
    </div>
    <p v-if="order?.status">{{ t('ops.status.' + order.status) }}</p>
    <el-alert v-if="failure" :title="failure" type="error" :closable="false" show-icon />
    <OperationState :loading="loading && !value" :error="error" :empty="!rounds.length" @retry="load">
      <section v-for="[round, tickets] in rounds" :key="round" class="round">
        <h2>{{ t(round === 1 ? 'kitchen.round' : 'kitchen.additional', { n: round }) }}</h2>
        <p role="status">{{ t('kitchen.roundProgress', { ready: tickets.filter(ticket => ['READY', 'DELIVERED'].includes(ticket.status)).length,
          total: tickets.filter(ticket => ticket.status !== 'CANCELLED').length }) }}</p>
        <div class="round-grid">
          <KitchenTicketCard v-for="ticket in tickets" :key="ticket.id" :ticket="ticket" :paper-mm="store.format?.receipt.paperMm ?? 80">
            <template #line="{ line }">
              <button v-if="open && owned && !line.cancellationReason && auth.can('orders:edit') && auth.can('kitchen:cancel_item')"
                class="el-button el-button--danger is-plain" type="button" :disabled="saving" @click="cancel(line.id)">{{ t('kitchen.cancelLine') }}</button>
            </template>
            <button v-if="open && owned && ticket.status === 'READY' && auth.can('orders:serve')"
              class="el-button el-button--primary" type="button" :disabled="saving" @click="deliver(ticket)">{{ t('kitchen.deliver') }}</button>
          </KitchenTicketCard>
        </div>
      </section>
    </OperationState>
  </section>
</template>

<style scoped>
.ops-toolbar .el-button { min-height: 44px; }
.round { margin: 1rem 0; }
.round-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 17rem), 1fr)); gap: .75rem; align-items: start; }
</style>
