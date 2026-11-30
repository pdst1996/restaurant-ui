<script setup lang="ts">
import { Connection, CreditCard, Delete, Dish, EditPen, Grid, Plus, Rank, Refresh, Select, Switch } from '@element-plus/icons-vue'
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
  if (!form.value.floorId) return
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
async function change(seat: Seat, choice: TableStatus) {
  if (seat.table.id != null && await run(() => tablePlanApi.status(seat.table.id!, choice))) await load()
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
        <el-select v-model="zoneId" :clearable="view === 'list'" :placeholder="t('pos.all')" :value-on-clear="() => undefined">
          <el-option v-for="entry in zones" :key="entry.id" :value="entry.id" :label="entry.name" />
        </el-select>
      </label>
      <el-button @click="view = view === 'map' ? 'list' : 'map'" :icon="Grid" round plain>{{ t(view === 'map' ? 'tables.list' : 'tables.map') }}</el-button>
      <el-button @click="load" :icon="Refresh" round plain>{{ t('ops.refresh') }}</el-button>
      <template v-if="canManage">
        <el-button @click="editZone()" :icon="Plus" round plain>{{ t('tables.newZone') }}</el-button>
        <el-button v-if="zone" @click="editZone(zone)" :icon="EditPen" round plain>{{ t('tables.editZone') }}</el-button>
        <el-button v-if="zones.length" @click="editTable()" type="primary" :icon="Plus" round>{{ t('tables.newTable') }}</el-button>
        <el-button v-if="view === 'map'" :aria-pressed="editingPositions" @click="editingPositions = !editingPositions" :icon="Rank" round plain>{{ t('tables.drag') }}</el-button>
      </template>
    </div>
    <p v-if="plan && !plan.enabled" role="status">{{ t('tables.disabled') }}</p>
    <el-alert v-if="failure && !showTable && !showZone" type="error" :title="failure" :closable="false" />
    <OperationState :loading="loading && !plan" :error="error" :empty="!seats.length" @retry="load">
      <div v-if="view === 'map' && zone" ref="map" class="table-map" :class="{ dragging: editingPositions }"
        :style="{ aspectRatio: w + ' / ' + h }">
        <el-button v-for="(seat, index) in seats" :key="seat.table.id" class="map-table"
          :class="[seat.table.status, { overdue: overdue(seat), round: seat.table.shape === 'CIRCULAR' }]"
          :style="style(seat, index)" :aria-pressed="selectedId === seat.table.id"
          :aria-label="seat.table.tableName + ' · ' + t('tables.status.' + seat.table.status)"
          @click="selectedId = seat.table.id" @pointerdown="dragStart($event, seat, index)"
          @pointermove="dragMove" @pointerup="dragEnd" @pointercancel="drag = undefined">
          {{ seat.table.tableName }}
        </el-button>
      </div>
      <div v-else class="table-list">
        <el-button v-for="seat in seats" :key="seat.table.id" class="table-card"
          :class="[seat.table.status, { overdue: overdue(seat) }]" :aria-pressed="selectedId === seat.table.id"
          @click="selectedId = seat.table.id">
          <strong>{{ seat.table.tableName }}</strong>
          <span>{{ seat.table.floor?.name }} · {{ t('tables.status.' + seat.table.status) }}</span>
          <span v-if="seat.account">{{ seat.account.waiter }} · {{ t('kitchen.elapsed', { n: elapsed(seat) }) }} ·
            {{ money(seat.account.total, seat.account.currency, seat.account.decimals) }}</span>
        </el-button>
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
        <el-button v-if="selected.table.status === 'FREE' && selected.table.active !== false && plan?.enabled
          && auth.can('orders:create') && auth.can('orders:edit') && auth.can('items:view')"
          :to="{ name: 'order-new', query: { table: selected.table.id } }" type="primary" tag="router-link" :icon="Plus" round>{{ t('ops.newOrder') }}</el-button>
        <el-button v-if="selected.account?.own && auth.can('orders:serve')"
          :to="{ name: 'order-tickets', params: { id: selected.account.id } }" tag="router-link" :icon="Dish" round plain>{{ t('kitchen.orderTickets') }}</el-button>
        <el-button v-if="selected.account?.status === 'SERVED' && auth.can('payments:view') && auth.can('orders:view')"
          :to="{ name: 'checkout', params: { id: selected.account.id } }" tag="router-link" :icon="CreditCard" round plain>{{ t('ops.checkout') }}</el-button>
        <label v-if="canOperate && !selected.account && selected.table.active !== false">{{ t('tables.setStatus') }}
          <el-select :model-value="selected.table.status" :disabled="saving" @change="change(selected, $event)">
            <el-option v-for="entry in statusOptions" :key="entry" :value="entry" :label="t('tables.status.' + entry)" />
          </el-select>
        </label>
        <el-button v-if="canManage" @click="editTable(selected)" :icon="EditPen" round plain>{{ t('ops.edit') }}</el-button>
        <el-button v-if="canManage && !selected.account" :disabled="saving" @click="toggle(selected)" round plain>
          {{ t(selected.table.active === false ? 'tables.activate' : 'kitchen.deactivate') }}
        </el-button>
      </div>
      <div v-if="canOperate && selected.account?.own && auth.can('orders:edit') && free.length" class="ops-actions seats-actions">
        <label>{{ t('tables.destination') }}
          <el-select v-model="target" clearable :placeholder="t('pos.noTable')" :value-on-clear="() => undefined">
            <el-option v-for="entry in free" :key="entry.table.id" :value="entry.table.id"
              :label="[entry.table.floor?.name, entry.table.tableName].filter(Boolean).join(' · ')" />
          </el-select>
        </label>
        <el-button :disabled="saving || !target" @click="transfer('move')" :icon="Switch" round plain>{{ t('tables.move') }}</el-button>
        <el-button :disabled="saving || !target" @click="transfer('join')" :icon="Connection" round plain>{{ t('tables.join') }}</el-button>
      </div>
    </section>
    <el-dialog v-model="showTable" :title="t(editId ? 'ops.edit' : 'tables.newTable')" width="min(94vw, 34rem)">
      <form class="edit-form" @submit.prevent="saveTable">
        <label>{{ t('tables.name') }}<el-input v-model.trim="form.tableName" maxlength="255" required /></label>
        <label>{{ t('tables.capacity') }}<el-input v-model.number="form.capacity" type="number" min="1" /></label>
        <label>{{ t('tables.zone') }}<el-select v-model="form.floorId">
          <el-option disabled :value="0" :label="t('tables.zone')" />
          <el-option v-for="entry in zones" :key="entry.id" :value="entry.id" :label="entry.name" />
        </el-select></label>
        <label>{{ t('tables.shape') }}<el-select v-model="form.shape">
          <el-option value="RECTANGULAR" :label="t('tables.rectangle')" /><el-option value="CIRCULAR" :label="t('tables.circle')" />
        </el-select></label>
        <label>{{ t('tables.x') }}<el-input v-model.number="form.x" type="number" min="0" /></label>
        <label>{{ t('tables.y') }}<el-input v-model.number="form.y" type="number" min="0" /></label>
        <p v-if="failure" role="alert">{{ failure }}</p>
        <el-button native-type="submit" :disabled="saving || !form.floorId" type="primary" :icon="Select" round>{{ t('ops.save') }}</el-button>
      </form>
    </el-dialog>
    <el-dialog v-model="showZone" :title="t(editZoneId ? 'tables.editZone' : 'tables.newZone')" width="min(94vw, 34rem)">
      <form class="edit-form" @submit.prevent="saveZone">
        <label>{{ t('tables.name') }}<el-input v-model.trim="zoneForm.name" maxlength="255" required /></label>
        <label>{{ t('tables.width') }}<el-input v-model.number="zoneForm.width" type="number" min="1" /></label>
        <label>{{ t('tables.height') }}<el-input v-model.number="zoneForm.height" type="number" min="1" /></label>
        <label>{{ t('kitchen.displayOrder') }}<el-input v-model.number="zoneForm.sort_order" type="number" min="0" /></label>
        <p v-if="failure" role="alert">{{ failure }}</p>
        <el-button native-type="submit" :disabled="saving" type="primary" :icon="Select" round>{{ t('ops.save') }}</el-button>
        <el-button v-if="editZoneId" :disabled="saving" @click="removeZone" type="danger" :icon="Delete" round>{{ t('tables.deleteZone') }}</el-button>
      </form>
    </el-dialog>
  </section>
</template>

<style scoped>
.seats-actions label, .edit-form label { display: grid; gap: .25rem; }
.seats-actions label { align-self: end; }
.seats-actions .el-select { min-width: min(100%, 11rem); }
.table-card, .map-table {
  min-height: 44px;
  height: auto;
  margin: 0;
  color: var(--el-text-color-primary);
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color);
  border-radius: .55rem;
  padding: .55rem;
  white-space: normal;
  line-height: 1.4;
}
.table-map { border: 1px solid var(--el-border-color); border-radius: .65rem; position: relative; min-height: 20rem; overflow: auto; margin-bottom: 1rem; background: var(--el-fill-color-light); }
.table-map.dragging .map-table { touch-action: none; cursor: grab; }
.map-table { position: absolute; min-width: 44px; overflow-wrap: anywhere; max-width: 8rem; }
.map-table.round { border-radius: 50%; }
.table-list { display: grid; gap: .6rem; grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr)); }
.table-card { justify-content: start; text-align: start; }
.table-card :deep(> span) { display: grid; gap: .12rem; }
:is(.map-table,.table-card).FREE { background: var(--el-color-success-light-9); border-color: var(--el-color-success); }
:is(.map-table,.table-card).OCCUPIED { background: var(--el-color-danger-light-9); border-color: var(--el-color-danger); }
:is(.map-table,.table-card).RESERVED { background: var(--el-color-warning-light-9); border-color: var(--el-color-warning); }
:is(.map-table,.table-card).CLEANING { background: var(--el-color-primary-light-9); border-color: var(--el-color-primary); }
.overdue, [aria-pressed='true'] { outline: 2px solid var(--el-text-color-primary); outline-offset: 2px; }
.seat-detail { margin-top: 1rem; border: 1px solid var(--el-border-color); border-radius: .65rem; padding: .8rem; }
.seats-actions .el-button, .edit-form .el-button { margin-left: 0; }
.edit-form { display: grid; gap: .7rem; }
</style>
