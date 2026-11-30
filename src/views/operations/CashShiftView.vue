<script setup lang="ts">
import { Back, Clock, Close, Filter, Lock, Plus, Printer, Refresh, Select, Switch, Unlock } from '@element-plus/icons-vue'
import { computed, onMounted, ref, watch } from 'vue'
import { cashApi, methods, movementTypes, type HistoryFilters, type MovementType, type Register } from '@/api/cash'
import type { PaymentMethod } from '@/api/storeSettings'
import { useOperations, useQuery, useMutation } from '@/composables/useOperations'
import { formatDate, useStoreSettings } from '@/composables/useStoreSettings'
import { useAuth } from '@/composables/useAuth'
import OperationState from '@/components/OperationState.vue'

const { t, locale, money, confirm } = useOperations()
const store = useStoreSettings()
const { can } = useAuth()
const panel = useQuery(cashApi.panel)
const registers = useQuery(cashApi.registers)
const { saving, failure, run } = useMutation()
const drawer = ref<number>()
const initial = ref<number>()
const selected = ref<number>()
const detail = useQuery(() => cashApi.get(selected.value!))
const shift = computed(() => selected.value ? detail.value.value : panel.value.value?.current)
const report = computed(() => shift.value?.totals)
const closing = ref(false)
const counted = ref<Partial<Record<PaymentMethod, number>>>({})
const note = ref('')
const acknowledge = ref(false)
const moving = ref(false)
const moveType = ref<MovementType>('IN')
const moveAmount = ref<number>()
const moveReason = ref('')
const proof = ref('')
const registerForm = ref<{ id?: number; name: string; active: boolean }>()
const filters = ref<HistoryFilters>({ page: 0 })
const history = useQuery(() => cashApi.history({ ...filters.value, userId: filters.value.userId || undefined,
  fromDay: filters.value.fromDay || undefined, toDay: filters.value.toDay || undefined }))
const zones = computed(() => registers.value.value ?? panel.value.value?.registers ?? [])
const unit = computed(() => Math.pow(10, -(shift.value?.decimals ?? store.format?.regional.decimals ?? 2)))
const m = (value?: number) => value == null ? '—' : money(value, shift.value?.currency, shift.value?.decimals)
const d = (value: string, timeZone: string) => formatDate(value, locale.value, store.format ? { ...store.format, timeZone } : undefined)
const methodName = (method: PaymentMethod) => t('ops.method.' + method)

onMounted(refresh)
watch(() => panel.value.value, (value) => {
  if (drawer.value == null) drawer.value = value?.registers[0]?.id
  if (initial.value == null) initial.value = value?.suggestedFloat
})
async function refresh() {
  await Promise.all([panel.load(), selected.value ? detail.load() : undefined,
    can('shifts:view_all') ? history.load() : undefined, can('settings:manage') ? registers.load() : undefined])
}
async function select(id?: number) {
  failure.value = ''
  closing.value = false
  moving.value = false
  selected.value = id
  detail.value.value = undefined
  if (id) await detail.load()
}
async function open() {
  if (drawer.value == null || typeof initial.value !== 'number') return
  if (await run(() => cashApi.open(drawer.value!, initial.value!))) { await select(); await refresh() }
}
function prepClose() {
  failure.value = ''; note.value = ''; counted.value = {}; acknowledge.value = false; closing.value = true
}
async function close() {
  const current = shift.value
  if (!current || typeof counted.value.CASH !== 'number' || (current.pendingOrders.length && !acknowledge.value) ||
    !await confirm(t('shift.confirmClose'))) return
  const values = Object.fromEntries(methods.filter(m => typeof counted.value[m] === 'number').map(m => [m, counted.value[m]]))
  const result = await run(() => cashApi.close(current.id, values, note.value, acknowledge.value))
  if (result) { closing.value = false; await select(result.id); await refresh() }
  else if (selected.value) await detail.load()
  else await panel.load()
}
async function move() {
  const current = shift.value
  if (!current || typeof moveAmount.value !== 'number') return
  const result = await run(() => cashApi.move(current.id, { type: moveType.value, amount: moveAmount.value!, reason: moveReason.value, proof: proof.value }))
  if (result) { moving.value = false; moveReason.value = ''; moveAmount.value = undefined; proof.value = ''; await refresh() }
}
function editRegister(row?: Register) {
  failure.value = ''
  registerForm.value = row ? { ...row } : { name: '', active: true }
}
async function saveRegister() {
  if (!registerForm.value) return
  const { id, name, active } = registerForm.value
  if (await run(() => cashApi.saveRegister({ name, active }, id))) { registerForm.value = undefined; await refresh() }
}
function print() { window.print() }
function filter() { filters.value.page = 0; void history.load() }
function historyPage(page: number) { filters.value.page = page; void history.load() }
</script>

<template>
  <section class="ops-page shifts">
    <div class="ops-toolbar no-print">
      <h1>{{ t('shift.title') }}</h1>
      <el-button v-if="selected" @click="select()" :icon="Clock" round plain>{{ t('shift.current') }}</el-button>
      <el-button @click="refresh" :icon="Refresh" round plain>{{ t('ops.refresh') }}</el-button>
      <el-button v-if="can('orders:view') && can('payments:view')" :to="{ name: 'cash' }" tag="router-link" :icon="Back" round plain>{{ t('ops.backToCash') }}</el-button>
    </div>
    <p v-if="failure" class="no-print" role="alert">{{ failure }}</p>
    <OperationState :loading="selected ? detail.loading.value : panel.loading.value"
      :error="selected ? detail.error.value : panel.error.value" @retry="refresh">
      <form v-if="!shift && can('shifts:open')" class="shift-form no-print" @submit.prevent="open">
        <h2>{{ t('shift.open') }}</h2>
        <p v-if="panel.value.value?.required">{{ t('errorCodes.CASH_SHIFT_REQUIRED') }}</p>
        <label>{{ t('shift.register') }}<el-select v-model="drawer">
          <el-option v-for="row in panel.value.value?.registers" :key="row.id" :value="row.id" :label="row.name" />
        </el-select></label>
        <label>{{ t('shift.float') }}<el-input v-model.number="initial" type="number" :step="unit" min="0" required /></label>
        <el-button :disabled="saving || !drawer" native-type="submit" type="primary" :icon="Unlock" round>{{ t('shift.open') }}</el-button>
      </form>
      <article v-if="shift" class="cut">
        <h2>{{ t(shift.closing ? 'shift.z' : 'shift.x') }} · {{ shift.register.name }} · #{{ shift.id }}</h2>
        <p>{{ d(shift.openedAt, shift.timeZone) }} <template v-if="shift.closedAt">– {{ d(shift.closedAt, shift.timeZone) }}</template> · {{ shift.currency }}</p>
        <p>{{ t('shift.user') }} #{{ shift.openedBy }}<template v-if="shift.closedBy"> · {{ t('shift.closedBy') }} #{{ shift.closedBy }}</template></p>
        <p>{{ t('shift.float') }}: {{ m(shift.initialFloat) }}</p>
        <p v-if="!report" role="status">{{ t('shift.blind') }}</p>
        <div v-if="report" class="scroll">
          <table class="ops-table">
            <thead><tr>
              <th scope="col">{{ t('shift.method') }}</th><th scope="col">{{ t('shift.collected') }}</th>
              <th scope="col">{{ t('shift.tip') }}</th><th scope="col">{{ t('shift.refunds') }}</th>
              <th scope="col">{{ t('shift.expected') }}</th>
              <th v-if="shift.closing" scope="col">{{ t('shift.counted') }}</th><th v-if="shift.closing" scope="col">{{ t('shift.difference') }}</th>
            </tr></thead>
            <tbody><tr v-for="method in methods" :key="method">
              <th scope="row">{{ methodName(method) }}</th><td>{{ m(report.methods[method].collected) }}</td><td>{{ m(report.methods[method].tips) }}</td>
              <td>{{ m(report.methods[method].refunded + report.methods[method].refundedTips) }}</td><td>{{ m(report.methods[method].expected) }}</td>
              <td v-if="shift.closing">{{ m(shift.closing.counted[method]) }}</td><td v-if="shift.closing">{{ m(shift.closing.differences[method]) }}</td>
            </tr></tbody>
          </table>
          <p>{{ t('shift.netMoves') }}: {{ m(report.cashMovements) }} · {{ t('shift.cancelled') }}: {{ report.cancelledOrders }} · {{ t('shift.discounts') }}: {{ m(report.discounts) }}</p>
        </div>
        <p v-if="shift.closing?.note">{{ t('shift.note') }}: {{ shift.closing.note }}</p>
        <p v-if="shift.pendingOrders.length" role="status">{{ t('shift.pending', { orders: shift.pendingOrders.map(id => '#' + id).join(', ') }) }}</p>
        <h3>{{ t('shift.movements') }}</h3>
        <ul><li v-for="entry in shift.movements" :key="entry.id">
          {{ d(entry.at, shift.timeZone) }} · {{ t('shift.movement.' + entry.type) }} · {{ m(entry.amount) }} · {{ entry.reason }}
          <template v-if="entry.proof"> · {{ entry.proof }}</template>
        </li></ul>
        <div class="ops-toolbar no-print">
          <el-button v-if="report" @click="print" :icon="Printer" round plain>{{ t('shift.print') }}</el-button>
          <el-button v-if="!shift.closedAt && can('cash:move') && shift.own" @click="moving = true" :icon="Switch" round plain>{{ t('shift.move') }}</el-button>
          <el-button v-if="!shift.closedAt && can('shifts:close')" @click="prepClose" type="primary" :icon="Lock" round>{{ t('shift.close') }}</el-button>
        </div>
      </article>
    </OperationState>
    <form v-if="closing" class="shift-form no-print" @submit.prevent="close">
      <h2>{{ t('shift.close') }}</h2>
      <label v-for="method in methods" :key="method">{{ t('shift.counted') }} · {{ methodName(method) }}
        <el-input v-model.number="counted[method]" :required="method === 'CASH'" type="number" min="0" :step="unit" />
      </label>
      <label>{{ t('shift.note') }}<el-input v-model.trim="note" maxlength="500" type="textarea" /></label>
      <el-checkbox v-if="shift?.pendingOrders.length" v-model="acknowledge">{{ t('shift.acknowledge') }}</el-checkbox>
      <div class="ops-toolbar">
        <el-button native-type="submit" :disabled="saving || Boolean(shift?.pendingOrders.length && !acknowledge)"
          type="danger" :icon="Lock" round>{{ t('shift.close') }}</el-button>
        <el-button @click="closing = false" :icon="Close" round plain>{{ t('common.cancel') }}</el-button>
      </div>
    </form>
    <form v-if="moving" class="shift-form no-print" @submit.prevent="move">
      <h2>{{ t('shift.move') }}</h2>
      <label>{{ t('shift.movements') }}<el-select v-model="moveType">
        <el-option v-for="type in movementTypes" :key="type" :value="type" :label="t('shift.movement.' + type)" />
      </el-select></label>
      <label>{{ t('ops.amount') }}<el-input v-model.number="moveAmount" type="number" required :min="unit" :step="unit" /></label>
      <label>{{ t('ops.reason') }}<el-input v-model.trim="moveReason" required maxlength="500" /></label>
      <label>{{ t('shift.proof') }}<el-input v-model.trim="proof" maxlength="255" /></label>
      <div class="ops-toolbar">
        <el-button native-type="submit" :disabled="saving" type="primary" :icon="Select" round>{{ t('ops.confirm') }}</el-button>
        <el-button @click="moving = false" :icon="Close" round plain>{{ t('common.cancel') }}</el-button>
      </div>
    </form>
    <details v-if="can('shifts:view_all')" class="ops-disclosure no-print">
      <summary>{{ t('shift.history') }}</summary>
      <form class="filter ops-filter-grid" @submit.prevent="filter">
        <label>{{ t('shift.register') }}<el-select v-model="filters.registerId" clearable :placeholder="t('pos.all')" :value-on-clear="() => undefined">
          <el-option v-for="row in zones" :key="row.id" :value="row.id" :label="row.name" />
        </el-select></label>
        <label>{{ t('shift.user') }}<el-input v-model.number="filters.userId" type="number" min="1" /></label>
        <label>{{ t('shift.from') }}<el-input v-model="filters.fromDay" type="date" /></label>
        <label>{{ t('shift.to') }}<el-input v-model="filters.toDay" type="date" /></label>
        <label>{{ t('shift.state') }}<el-select v-model="filters.closed" clearable :placeholder="t('pos.all')" :value-on-clear="() => undefined">
          <el-option :value="false" :label="t('shift.opened')" /><el-option :value="true" :label="t('shift.closed')" /></el-select></label>
        <el-button native-type="submit" :icon="Filter" round plain>{{ t('shift.filter') }}</el-button>
      </form>
      <OperationState :loading="history.loading.value" :error="history.error.value" :empty="!history.value.value?.shifts.length" @retry="history.load">
        <ul><li v-for="row in history.value.value?.shifts" :key="row.id">
          <el-button @click="select(row.id)" round plain>#{{ row.id }} · {{ row.register.name }} · {{ d(row.openedAt, row.timeZone) }}</el-button>
          <span> {{ t(row.closedAt ? 'shift.closed' : 'shift.opened') }}<template v-if="row.cashDifference != null"> · {{ money(row.cashDifference, row.currency, row.decimals) }}</template></span>
        </li></ul>
        <el-pagination :current-page="filters.page + 1" :page-size="25" :total="history.value.value?.total ?? 0" layout="prev, pager, next"
          @current-change="historyPage($event - 1)" />
      </OperationState>
    </details>
    <details v-if="can('settings:manage')" class="ops-disclosure no-print">
      <summary>{{ t('shift.registers') }}</summary>
      <OperationState :loading="registers.loading.value" :error="registers.error.value" @retry="registers.load">
        <el-button @click="editRegister()" :icon="Plus" round plain>{{ t('shift.newRegister') }}</el-button>
        <el-button v-for="row in zones" :key="row.id" @click="editRegister(row)" round plain>{{ row.name }}</el-button>
        <form v-if="registerForm" class="shift-form" @submit.prevent="saveRegister">
          <label>{{ t('ops.name') }}<el-input v-model.trim="registerForm.name" required maxlength="100" /></label>
          <el-checkbox v-model="registerForm.active">{{ t('ops.active') }}</el-checkbox>
          <el-button native-type="submit" :disabled="saving" type="primary" :icon="Select" round>{{ t('ops.confirm') }}</el-button>
        </form>
      </OperationState>
    </details>
  </section>
</template>

<style scoped>
.shifts details, .cut, .shift-form { margin-block: 1rem; padding: 1rem; border: 1px solid var(--el-border-color); border-radius: .6rem; }
.shift-form { display: grid; gap: .75rem; max-width: 34rem; }
label:not(.el-checkbox) { display: grid; gap: .25rem; }
.filter { margin-top: .75rem; }
.scroll { overflow-x: auto; }
summary, .shifts button { min-height: 2.75rem; }
.shifts li { margin-block: .35rem; }
@media print {
  .no-print { display: none !important; }
  .cut { border: 0; color: black; }
  :global(.el-header), :global(.el-footer) { display: none !important; }
}
</style>
