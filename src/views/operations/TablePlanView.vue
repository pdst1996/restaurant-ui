<script setup lang="ts">
import { computed, onMounted, onScopeDispose, ref, watch } from 'vue'
import { tablePlanApi, tableStatuses, type Seat, type TableStatus } from '@/api/tablePlan'
import type { FloorRequest, FloorResponse, TableRequest } from '@/api/types'
import { useKitchenUpdates } from '@/composables/useKitchenUpdates'
import { useMutation, useOperations, useQuery } from '@/composables/useOperations'
import { useAuthStore } from '@/stores/auth'
import { pinia } from '@/stores'
import OperationState from '@/components/OperationState.vue'

const auth = useAuthStore(pinia)
const { t, money, confirm } = useOperations()
const { value: plan, loading, error, load } = useQuery(tablePlanApi.get)
const { failure, saving, run } = useMutation()
const zoneId = ref<number>()
const view = ref(window.matchMedia('(max-width: 600px)').matches ? 'list' : 'map')
const editingPositions = ref(false)
const selectedId = ref<number>()
const clock = ref(Date.now())
let timer: number | undefined
const zones = computed(() => plan.value?.zones ?? [])
const zone = computed(() => zones.value.find(z => z.id === zoneId.value))
const seats = computed(() => plan.value?.seats.filter(s => zoneId.value == null || s.table.floor?.id === zoneId.value) ?? [])
const selected = computed(() => plan.value?.seats.find(s => s.table.id === selectedId.value))
const free = computed(() => plan.value?.seats.filter(s => s.table.active !== false && s.table.status === 'FREE') ?? [])
const map = ref<HTMLElement>()
const drag = ref<{ id: number; startX: number; startY: number; baseX: number; baseY: number; x: number; y: number; moved: boolean }>()
const showTable = ref(false)
const showZone = ref(false)
const editId = ref<number>()
const editZoneId = ref<number>()
const form = ref<TableRequest>({ tableName: '', floorId: 0 })
const zoneForm = ref<FloorRequest>({ name: '' })
const target = ref<number>()
const statusOptions = tableStatuses.filter(status => status !== 'OCCUPIED')
const elapsed = (seat: Seat) => seat.occupiedSince ? Math.max(0, Math.floor((clock.value - Date.parse(seat.occupiedSince)) / 60_000)) : 0
const overdue = (seat: Seat) => !!seat.occupiedSince && elapsed(seat) >= (plan.value?.alertMinutes ?? Infinity)
const canManage = computed(() => auth.can('tables:manage'))
const canOperate = computed(() => plan.value?.enabled && auth.can('tables:change_status'))
const w = computed(() => zone.value?.width ?? 1200)
const h = computed(() => zone.value?.height ?? 800)
const position = (seat: Seat, index: number) => ({
  x: seat.table.x ?? Math.round(w.value * (.04 + .22 * (index % 4))),
  y: seat.table.y ?? Math.round(h.value * (.05 + .15 * Math.floor(index / 4))),
})
function point(seat: Seat, index: number) {
  return drag.value && drag.value.id === seat.table.id ? drag.value : position(seat, index)
}
function style(seat: Seat, index: number) {
  const p = point(seat, index)
  return { left: (p.x / w.value * 100) + '%', top: (p.y / h.value * 100) + '%' }
}
function dragStart(event: PointerEvent, seat: Seat, index: number) {
  if (!canManage.value || !editingPositions.value || seat.table.id == null || event.button !== 0) return
  const start = position(seat, index)
  drag.value = { id: seat.table.id, startX: event.clientX, startY: event.clientY,
    baseX: start.x, baseY: start.y, x: start.x, y: start.y, moved: false }
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}
function dragMove(event: PointerEvent) {
  if (!drag.value || !map.value) return
  const state = drag.value
  const rect = map.value.getBoundingClientRect()
  const dx = event.clientX - state.startX
  const dy = event.clientY - state.startY
  if (!state.moved && Math.abs(dx) + Math.abs(dy) < 5) return
  state.moved = true
  state.x = Math.round(Math.max(0, Math.min(w.value * .92, state.baseX + dx / rect.width * w.value)))
  state.y = Math.round(Math.max(0, Math.min(h.value * .90, state.baseY + dy / rect.height * h.value)))
}
async function dragEnd() {
  const state = drag.value
  drag.value = undefined
  if (state?.moved && await run(() => tablePlanApi.position(state.id, state.x, state.y))) await load()
}
function editTable(seat?: Seat) {
  const table = seat?.table
  editId.value = table?.id
  form.value = { tableName: table?.tableName ?? '', floorId: table?.floor?.id ?? zoneId.value ?? zones.value[0]?.id ?? 0,
    capacity: table?.capacity, x: table?.x, y: table?.y, width: table?.width, height: table?.height, shape: table?.shape }
  failure.value = ''
  showTable.value = true
}
function editZone(zone?: FloorResponse) {
  editZoneId.value = zone?.id
  zoneForm.value = { name: zone?.name ?? '', width: zone?.width, height: zone?.height, sort_order: zone?.sort_order }
  failure.value = ''
  showZone.value = true
}
async function saveTable() {
  const { capacity, x, y } = form.value
  const payload = { ...form.value, capacity: optionalNumber(capacity), x: optionalNumber(x), y: optionalNumber(y) }
  if (await run(() => tablePlanApi.save(payload, editId.value))) { showTable.value = false; await load() }
}
async function saveZone() {
  const payload = { ...zoneForm.value, width: optionalNumber(zoneForm.value.width), height: optionalNumber(zoneForm.value.height) }
  const result = await run(() => tablePlanApi.zone(payload, editZoneId.value))
  if (result) { zoneId.value = result.id; showZone.value = false; await load() }
}
function optionalNumber(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}
async function removeZone() {
  const id = editZoneId.value
  if (id != null && await confirm(t('tables.confirmZoneDelete')) && await run(() => tablePlanApi.removeZone(id))) {
    showZone.value = false
    zoneId.value = undefined
    await load()
  }
}
async function change(seat: Seat, event: Event) {
  const select = event.target as HTMLSelectElement
  const choice = select.value as TableStatus
  if (seat.table.id != null && await run(() => tablePlanApi.status(seat.table.id!, choice))) await load()
  else select.value = seat.table.status
}
async function toggle(seat: Seat) {
  if (seat.table.id != null && await confirm(t('tables.confirmAvailability'))
      && await run(() => tablePlanApi.active(seat.table.id!, seat.table.active === false))) await load()
}
async function transfer(action: 'join' | 'move') {
  if (!selected.value?.account || !target.value) return
  const { id } = selected.value.account
  const destination = target.value
  if (await confirm(t('tables.confirm.' + action)) && await run(() => tablePlanApi.transfer(id, destination, action))) {
    if (action === 'move') selectedId.value = destination
    target.value = undefined
    await load()
  }
}
watch([zones, view], () => {
  if (view.value === 'map' && !zone.value) zoneId.value = zones.value[0]?.id
})
watch(selectedId, () => { target.value = undefined })
useKitchenUpdates(load, () => true, '/table-plan/events')
onMounted(() => { void load(); timer = window.setInterval(() => { clock.value = Date.now() }, 15_000) })
onScopeDispose(() => window.clearInterval(timer))
</script>

<template>
  <section class="ops-page tables-page">
    <h1>{{ t('tables.title') }}</h1>
    <div class="ops-toolbar seats-actions">
      <label>{{ t('tables.zone') }}
        <select v-model="zoneId">
          <option v-if="view === 'list'" :value="undefined">{{ t('pos.all') }}</option>
          <option v-for="entry in zones" :key="entry.id" :value="entry.id">{{ entry.name }}</option>
        </select>
      </label>
      <button class="el-button" type="button" @click="view = view === 'map' ? 'list' : 'map'">{{ t(view === 'map' ? 'tables.list' : 'tables.map') }}</button>
      <button class="el-button" type="button" @click="load">{{ t('ops.refresh') }}</button>
      <template v-if="canManage">
        <button class="el-button" type="button" @click="editZone()">{{ t('tables.newZone') }}</button>
        <button v-if="zone" class="el-button" type="button" @click="editZone(zone)">{{ t('tables.editZone') }}</button>
        <button v-if="zones.length" class="el-button el-button--primary" type="button" @click="editTable()">{{ t('tables.newTable') }}</button>
        <button v-if="view === 'map'" class="el-button" type="button" :aria-pressed="editingPositions" @click="editingPositions = !editingPositions">{{ t('tables.drag') }}</button>
      </template>
    </div>
    <p v-if="plan && !plan.enabled" role="status">{{ t('tables.disabled') }}</p>
    <el-alert v-if="failure && !showTable && !showZone" type="error" :title="failure" :closable="false" />
    <OperationState :loading="loading && !plan" :error="error" :empty="!seats.length" @retry="load">
      <div v-if="view === 'map' && zone" ref="map" class="table-map" :class="{ dragging: editingPositions }"
        :style="{ aspectRatio: w + ' / ' + h }">
        <button v-for="(seat, index) in seats" :key="seat.table.id" type="button" class="map-table"
          :class="[seat.table.status, { overdue: overdue(seat), round: seat.table.shape === 'CIRCULAR' }]"
          :style="style(seat, index)" :aria-pressed="selectedId === seat.table.id"
          :aria-label="seat.table.tableName + ' · ' + t('tables.status.' + seat.table.status)"
          @click="selectedId = seat.table.id" @pointerdown="dragStart($event, seat, index)"
          @pointermove="dragMove" @pointerup="dragEnd" @pointercancel="drag = undefined">
          {{ seat.table.tableName }}
        </button>
      </div>
      <div v-else class="table-list">
        <button v-for="seat in seats" :key="seat.table.id" type="button" class="table-card"
          :class="[seat.table.status, { overdue: overdue(seat) }]" :aria-pressed="selectedId === seat.table.id"
          @click="selectedId = seat.table.id">
          <strong>{{ seat.table.tableName }}</strong>
          <span>{{ seat.table.floor?.name }} · {{ t('tables.status.' + seat.table.status) }}</span>
          <span v-if="seat.account">{{ seat.account.waiter }} · {{ t('kitchen.elapsed', { n: elapsed(seat) }) }} ·
            {{ money(seat.account.total, seat.account.currency, seat.account.decimals) }}</span>
        </button>
      </div>
    </OperationState>
    <section v-if="selected" class="seat-detail" :key="selected.table.id">
      <h2>{{ selected.table.tableName }} · {{ t('tables.status.' + selected.table.status) }}</h2>
      <p v-if="selected.table.capacity">{{ t('tables.capacityValue', { n: selected.table.capacity }) }}</p>
      <p v-if="selected.account">{{ selected.account.number }} · {{ selected.account.waiter }} ·
        {{ money(selected.account.total, selected.account.currency, selected.account.decimals) }} ·
        {{ t('kitchen.elapsed', { n: elapsed(selected) }) }} <strong v-if="overdue(selected)">· {{ t('tables.overdue') }}</strong>
        <span v-if="!selected.primary"> · {{ t('tables.joined') }}</span>
      </p>
      <div class="ops-actions seats-actions">
        <RouterLink v-if="selected.table.status === 'FREE' && selected.table.active !== false && plan?.enabled
          && auth.can('orders:create') && auth.can('orders:edit') && auth.can('items:view')" class="el-button el-button--primary"
          :to="{ name: 'order-new', query: { table: selected.table.id } }">{{ t('ops.newOrder') }}</RouterLink>
        <RouterLink v-if="selected.account?.own && auth.can('orders:serve')" class="el-button"
          :to="{ name: 'order-tickets', params: { id: selected.account.id } }">{{ t('kitchen.orderTickets') }}</RouterLink>
        <RouterLink v-if="selected.account?.status === 'SERVED' && auth.can('payments:view') && auth.can('orders:view')" class="el-button"
          :to="{ name: 'checkout', params: { id: selected.account.id } }">{{ t('ops.checkout') }}</RouterLink>
        <label v-if="canOperate && !selected.account && selected.table.active !== false">{{ t('tables.setStatus') }}
          <select :value="selected.table.status" :disabled="saving" @change="change(selected, $event)">
            <option v-for="entry in statusOptions" :key="entry" :value="entry">{{ t('tables.status.' + entry) }}</option>
          </select>
        </label>
        <button v-if="canManage" type="button" class="el-button" @click="editTable(selected)">{{ t('ops.edit') }}</button>
        <button v-if="canManage && !selected.account" type="button" class="el-button" :disabled="saving" @click="toggle(selected)">
          {{ t(selected.table.active === false ? 'tables.activate' : 'kitchen.deactivate') }}
        </button>
      </div>
      <div v-if="canOperate && selected.account?.own && auth.can('orders:edit') && free.length" class="ops-actions seats-actions">
        <label>{{ t('tables.destination') }}
          <select v-model="target">
            <option :value="undefined">{{ t('pos.noTable') }}</option>
            <option v-for="entry in free" :key="entry.table.id" :value="entry.table.id">{{ entry.table.floor?.name }} · {{ entry.table.tableName }}</option>
          </select>
        </label>
        <button class="el-button" type="button" :disabled="saving || !target" @click="transfer('move')">{{ t('tables.move') }}</button>
        <button class="el-button" type="button" :disabled="saving || !target" @click="transfer('join')">{{ t('tables.join') }}</button>
      </div>
    </section>
    <el-dialog v-model="showTable" :title="t(editId ? 'ops.edit' : 'tables.newTable')" width="min(94vw, 34rem)">
      <form class="edit-form" @submit.prevent="saveTable">
        <label>{{ t('tables.name') }}<input v-model.trim="form.tableName" maxlength="255" required /></label>
        <label>{{ t('tables.capacity') }}<input v-model.number="form.capacity" type="number" min="1" /></label>
        <label>{{ t('tables.zone') }}<select v-model="form.floorId" required>
          <option disabled :value="0">{{ t('tables.zone') }}</option>
          <option v-for="entry in zones" :key="entry.id" :value="entry.id">{{ entry.name }}</option>
        </select></label>
        <label>{{ t('tables.shape') }}<select v-model="form.shape">
          <option value="RECTANGULAR">{{ t('tables.rectangle') }}</option><option value="CIRCULAR">{{ t('tables.circle') }}</option>
        </select></label>
        <label>{{ t('tables.x') }}<input v-model.number="form.x" type="number" min="0" /></label>
        <label>{{ t('tables.y') }}<input v-model.number="form.y" type="number" min="0" /></label>
        <p v-if="failure" role="alert">{{ failure }}</p>
        <button type="submit" class="el-button el-button--primary" :disabled="saving">{{ t('ops.save') }}</button>
      </form>
    </el-dialog>
    <el-dialog v-model="showZone" :title="t(editZoneId ? 'tables.editZone' : 'tables.newZone')" width="min(94vw, 34rem)">
      <form class="edit-form" @submit.prevent="saveZone">
        <label>{{ t('tables.name') }}<input v-model.trim="zoneForm.name" maxlength="255" required /></label>
        <label>{{ t('tables.width') }}<input v-model.number="zoneForm.width" type="number" min="1" /></label>
        <label>{{ t('tables.height') }}<input v-model.number="zoneForm.height" type="number" min="1" /></label>
        <label>{{ t('kitchen.displayOrder') }}<input v-model.number="zoneForm.sort_order" type="number" min="0" /></label>
        <p v-if="failure" role="alert">{{ failure }}</p>
        <button type="submit" class="el-button el-button--primary" :disabled="saving">{{ t('ops.save') }}</button>
        <button v-if="editZoneId" type="button" class="el-button el-button--danger" :disabled="saving" @click="removeZone">{{ t('tables.deleteZone') }}</button>
      </form>
    </el-dialog>
  </section>
</template>

<style scoped>
.seats-actions label, .edit-form label { display: grid; gap: .25rem; }
.seats-actions label { align-self: end; }
button, select, input, .el-button { min-height: 44px; }
select, input, .table-card, .map-table { color: var(--el-text-color-primary); background: var(--el-bg-color); border: 1px solid var(--el-border-color); border-radius: .55rem; padding: .45rem; }
.table-map { border: 1px solid var(--el-border-color); border-radius: .65rem; position: relative; min-height: 20rem; overflow: auto; margin-bottom: 1rem; background: var(--el-fill-color-light); }
.table-map.dragging .map-table { touch-action: none; cursor: grab; }
.map-table { position: absolute; min-width: 44px; overflow-wrap: anywhere; max-width: 8rem; }
.map-table.round { border-radius: 50%; }
.table-list { display: grid; gap: .6rem; grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr)); }
.table-card { display: grid; text-align: start; }
:is(.map-table,.table-card).FREE { background: var(--el-color-success-light-9); border-color: var(--el-color-success); }
:is(.map-table,.table-card).OCCUPIED { background: var(--el-color-danger-light-9); border-color: var(--el-color-danger); }
:is(.map-table,.table-card).RESERVED { background: var(--el-color-warning-light-9); border-color: var(--el-color-warning); }
:is(.map-table,.table-card).CLEANING { background: var(--el-color-primary-light-9); border-color: var(--el-color-primary); }
.overdue, [aria-pressed='true'] { outline: 2px solid var(--el-text-color-primary); outline-offset: 2px; }
.seat-detail { margin-top: 1rem; border: 1px solid var(--el-border-color); border-radius: .65rem; padding: .8rem; }
.seats-actions .el-button, .edit-form .el-button { margin-left: 0; }
.edit-form { display: grid; gap: .7rem; }
</style>
