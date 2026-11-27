<script setup lang="ts">
import { computed, onMounted, onScopeDispose, ref, watch } from 'vue'
import { kitchenApi, ticketStatuses, type Ticket, type TicketStatus } from '@/api/kitchen'
import { useMutation, useOperations, useQuery } from '@/composables/useOperations'
import { useKitchenUpdates } from '@/composables/useKitchenUpdates'
import { useAuthStore } from '@/stores/auth'
import { pinia } from '@/stores'
import OperationState from '@/components/OperationState.vue'
import KitchenTicketCard from './KitchenTicketCard.vue'

const { t, locale } = useOperations()
const auth = useAuthStore(pinia)
const station = ref<number>()
const statuses = ref<TicketStatus[]>([])
const page = ref(0)
const clock = ref(Date.now())
const soundOn = ref(false)
let audio: AudioContext | undefined
let timer: number | undefined
const seen = new Map<number, string>()
let baseline = false
const stations = useQuery(kitchenApi.myStations)
const board = useQuery(() => kitchenApi.board({ stationId: station.value, statuses: statuses.value, page: page.value }))
const data = board.value
const tickets = computed(() => data.value?.tickets ?? [])
const { saving, failure, run } = useMutation()
const elapsed = (ticket: Ticket) => Math.max(0, Math.floor(((ticket.readyAt || ticket.deliveredAt || ticket.cancelledAt)
  ? Date.parse(ticket.readyAt ?? ticket.deliveredAt ?? ticket.cancelledAt!) - Date.parse(ticket.createdAt)
  : clock.value - Date.parse(ticket.createdAt)) / 60_000))
const delayed = (ticket: Ticket) => ['PENDING', 'PREPARING'].includes(ticket.status) && elapsed(ticket) >= (data.value?.lateMinutes ?? 20)

async function toggleSound() {
  if (soundOn.value) { soundOn.value = false; return }
  if (typeof AudioContext === 'undefined') return
  try {
    audio ??= new AudioContext()
    await audio.resume()
    soundOn.value = true
  } catch { soundOn.value = false }
}
function beep() {
  if (!audio || audio.state !== 'running') return
  const tone = audio.createOscillator()
  const volume = audio.createGain()
  tone.frequency.value = 660
  volume.gain.value = 0.07
  tone.connect(volume).connect(audio.destination)
  tone.start()
  tone.stop(audio.currentTime + 0.18)
}
watch(data, (result) => {
  if (!result) return
  let notify = false
  for (const ticket of result.tickets) {
    const stamp = ticket.items.map((line) => line.cancellationReason ?? '').join('|') + ':' + (ticket.status === 'CANCELLED')
    const previous = seen.get(ticket.id)
    if (baseline && ((previous == null && ticket.status === 'PENDING')
      || (previous != null && previous !== stamp))) notify = true
    seen.set(ticket.id, stamp)
  }
  baseline = true
  if (seen.size > 2000) { seen.clear(); baseline = false }
  if (notify && result.sound && soundOn.value) beep()
})
function refresh() {
  void stations.load()
  void board.load()
}
watch([station, statuses], () => { baseline = false; page.value = 0 })
watch([station, statuses, page], () => { void board.load() })
function toggleStatus(status: TicketStatus) {
  statuses.value = statuses.value.includes(status) ? statuses.value.filter((entry) => entry !== status) : [...statuses.value, status]
}
watch(locale, refresh)
async function move(ticket: Ticket, next: TicketStatus) {
  if (await run(() => kitchenApi.change(ticket.id, next))) refresh()
}
useKitchenUpdates(refresh)
onMounted(() => { refresh(); timer = window.setInterval(() => { clock.value = Date.now() }, 15_000) })
onScopeDispose(() => {
  window.clearInterval(timer)
  if (audio) void audio.close()
})
</script>

<template>
  <section class="ops-page kitchen-board">
    <h1>{{ t('ops.kitchen') }}</h1>
    <div class="filters">
      <label>{{ t('kitchen.station') }}
        <select v-model="station">
          <option :value="undefined">{{ t('kitchen.all') }}</option>
          <option v-for="entry in stations.value.value" :key="entry.id" :value="entry.id">{{ entry.label }}</option>
        </select>
      </label>
      <button type="button" class="el-button" @click="refresh">{{ t('ops.refresh') }}</button>
      <button v-if="data?.sound" type="button" class="el-button" :aria-pressed="soundOn" @click="toggleSound">{{ t('kitchen.sound') }}</button>
    </div>
    <fieldset class="status-filters">
      <legend>{{ t('kitchen.state') }}</legend>
      <button type="button" class="el-button" :class="{ 'el-button--primary': !statuses.length }"
        :aria-pressed="!statuses.length" @click="statuses = []">{{ t('kitchen.all') }}</button>
      <button v-for="entry in ticketStatuses" :key="entry" type="button" class="el-button"
        :class="{ 'el-button--primary': statuses.includes(entry) }" :aria-pressed="statuses.includes(entry)"
        @click="toggleStatus(entry)">{{ t('kitchen.status.' + entry) }}</button>
    </fieldset>
    <p v-if="data">{{ t('kitchen.timing', { target: data.preparationMinutes, late: data.lateMinutes }) }}</p>
    <p v-if="stations.value.value?.length === 0">{{ t('kitchen.noAssignment') }}</p>
    <el-alert v-if="failure" :title="failure" type="error" :closable="false" show-icon />
    <OperationState :loading="board.loading.value && !data" :error="board.error.value || stations.error.value" :empty="!tickets.length" @retry="refresh">
      <div class="tickets" :aria-busy="board.loading.value">
        <KitchenTicketCard v-for="ticket in tickets" :key="ticket.id" :ticket="ticket" :paper-mm="data?.paperMm ?? 80"
          :elapsed="elapsed(ticket)" :late="delayed(ticket)">
          <button v-if="auth.can('orders:prepare') && ticket.status === 'PENDING'" type="button" class="el-button el-button--primary"
            :disabled="saving" @click="move(ticket, 'PREPARING')">{{ t('kitchen.start') }}</button>
          <button v-if="auth.can('orders:prepare') && ticket.status === 'PREPARING'" type="button" class="el-button el-button--primary"
            :disabled="saving" @click="move(ticket, 'READY')">{{ t('kitchen.ready') }}</button>
        </KitchenTicketCard>
      </div>
    </OperationState>
    <nav v-if="page || tickets.length === 50" class="filters" :aria-label="t('kitchen.pages')">
      <button type="button" class="el-button" :disabled="page === 0" @click="page--">{{ t('kitchen.previous') }}</button>
      <span>{{ page + 1 }}</span>
      <button type="button" class="el-button" :disabled="tickets.length < 50" @click="page++">{{ t('kitchen.next') }}</button>
    </nav>
  </section>
</template>

<style scoped>
.filters { display: flex; flex-wrap: wrap; align-items: end; gap: .65rem; margin: .75rem 0; }
.filters label { display: grid; gap: .25rem; }
.filters button, .filters select { min-height: 44px; margin: 0; }
.status-filters { display: flex; flex-wrap: wrap; gap: .4rem; padding: 0; margin: .75rem 0; border: 0; }
.status-filters legend { margin-bottom: .25rem; }
.status-filters button { min-height: 44px; margin: 0; }
.filters select { padding: .4rem; color: var(--el-text-color-primary); background: var(--el-bg-color); border: 1px solid var(--el-border-color); border-radius: .35rem; }
.tickets { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 19rem), 1fr)); gap: .75rem; align-items: start; }
</style>
