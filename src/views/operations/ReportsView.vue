<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { isAxiosError } from 'axios'
import { reportApi, reportKinds, type ReportKind, type ReportFilter, type ReportRow } from '@/api/reports'
import { methods } from '@/api/cash'
import { useAuth } from '@/composables/useAuth'
import { useOperations, useQuery, useMutation } from '@/composables/useOperations'
import OperationState from '@/components/OperationState.vue'

const { t, locale, money } = useOperations()
const { can, user } = useAuth()
const cacheKey = 'restaurant.report-filters.' + (user.value?.id ?? 'unknown')
const form = ref<ReportFilter>({ page: 0, size: 25, granularity: 'DAY' })
const kind = ref<ReportKind>('SALES')
const catalog = useQuery(reportApi.catalog)
const filters = ref<ReportFilter>({ ...form.value })
const result = useQuery(() => reportApi.report(kind.value, filters.value))
const { run, failure, saving } = useMutation()
const supported = computed(() => catalog.value.value?.reports ?? [])
const dates = computed(() => kind.value !== 'STOCK')
const dimensions = computed(() => !['SHIFTS', 'STOCK', 'INVENTORY'].includes(kind.value))
const hasShift = computed(() => !catalog.value.value?.ownOnly && (dimensions.value || kind.value === 'SHIFTS'))
const numeric = computed(() => new Intl.NumberFormat(locale.value, { maximumFractionDigits: 4 }))
const moneyFields = new Set(['gross', 'discounts', 'taxes', 'tips', 'net', 'average', 'sales', 'collected', 'refunded',
  'refunded_tips', 'amount', 'expected', 'counted', 'difference'])
const chartKey = computed(() => ['SALES', 'WAITERS', 'METHODS', 'PEAK'].includes(kind.value) ? 'net'
  : ['ITEMS', 'CATEGORIES', 'INVENTORY'].includes(kind.value) ? 'quantity'
  : kind.value === 'KITCHEN' ? 'tickets' : kind.value === 'TABLES' ? 'visits' : undefined)
const chart = computed(() => {
  const field = chartKey.value
  if (!field) return []
  const groups = new Map<string, ReportRow[]>()
  for (const row of result.value.value?.rows.slice(0, 12) ?? []) {
    const currency = moneyFields.has(field) ? String(row.currency ?? '') : ''
    groups.set(currency, [...(groups.get(currency) ?? []), row])
  }
  return Array.from(groups, ([currency, rows]) => ({
    currency,
    rows,
    max: Math.max(1, ...rows.map(row => Math.abs(Number(row[field] ?? 0)))),
    field,
  }))
})

onMounted(async () => {
  await catalog.load()
  if (catalog.error.value) return
  setup()
})
watch(locale, async () => {
  if (!supported.value.length) return
  await catalog.load()
  await result.load()
})
function setup() {
  try {
    const saved = JSON.parse(localStorage.getItem(cacheKey) || '{}')
    if (reportKinds.includes(saved.kind) && supported.value.includes(saved.kind)) kind.value = saved.kind
    if (saved.filters && typeof saved.filters === 'object') form.value = { ...form.value, ...saved.filters, page: 0, size: 25 }
  } catch { /* Browser storage is optional. */ }
  if (!form.value.to) form.value.to = ymd(new Date(), catalog.value.value?.timeZone)
  if (!form.value.from) {
    const first = new Date(form.value.to + 'T12:00:00Z')
    first.setUTCDate(first.getUTCDate() - 29)
    form.value.from = ymd(first, 'UTC')
  }
  apply()
}
async function retryCatalog() {
  await catalog.load()
  if (catalog.value.value) setup()
}
function ymd(date: Date, timeZone?: string) {
  if (!Number.isFinite(date.valueOf())) return ''
  const fields = new Intl.DateTimeFormat('en', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone })
    .formatToParts(date)
  return ['year', 'month', 'day'].map(key => fields.find(p => p.type === key)?.value).join('-')
}
function apply(keepPage = false) {
  const f = form.value
  filters.value = {
    page: keepPage ? filters.value.page : 0, size: 25,
    from: dates.value ? f.from || undefined : undefined, to: dates.value ? f.to || undefined : undefined,
    waiter: dimensions.value && !catalog.value.value?.ownOnly ? f.waiter : undefined,
    station: dimensions.value ? f.station : undefined, shift: hasShift.value ? f.shift : undefined,
    method: dimensions.value ? f.method : undefined, type: dimensions.value ? f.type : undefined,
    granularity: kind.value === 'SALES' ? f.granularity : undefined,
    sort: f.sort, direction: f.direction,
  }
  try { localStorage.setItem(cacheKey, JSON.stringify({ kind: kind.value, filters: { ...f, sort: undefined, direction: undefined } })) }
  catch { /* Browser storage is optional. */ }
  void result.load()
}
function changeKind() {
  form.value.sort = undefined
  form.value.direction = undefined
  result.value.value = undefined
  apply()
}
function sort(field: string) {
  form.value.direction = filters.value.sort === field && filters.value.direction === 'ASC' ? 'DESC' : 'ASC'
  form.value.sort = field
  filters.value = { ...filters.value, sort: field, direction: form.value.direction, page: 0 }
  void result.load()
}
function page(value: number) {
  filters.value = { ...filters.value, page: value - 1 }
  void result.load()
}
function cell(row: ReportRow, key: string) {
  const value = row[key]
  if (value == null || value === '') return '—'
  if (key === 'event') return t('reports.event.' + value)
  if (key === 'method') return t('ops.method.' + value)
  if (key === 'weekday') return new Intl.DateTimeFormat(locale.value, { weekday: 'short', timeZone: 'UTC' })
    .format(new Date(Date.UTC(2024, 0, Number(value)))) // 2024-01-01 was a Monday.
  if (key === 'hour') return String(value).padStart(2, '0') + ':00'
  if (key === 'at') return new Intl.DateTimeFormat(locale.value, { dateStyle: 'short', timeStyle: 'short',
    timeZone: result.value.value?.timeZone }).format(new Date(String(value)))
  if (key === 'bucket') return new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeZone: 'UTC' })
    .format(new Date(String(value) + 'T12:00:00Z'))
  if (typeof value !== 'number') return value
  if (moneyFields.has(key)) return money(value, String(row.currency), Number(row.decimals ?? 2))
  if (key === 'occupancy') return numeric.value.format(value) + '%'
  return numeric.value.format(value)
}
function barLabel(row: ReportRow) {
  if (kind.value === 'PEAK') return cell(row, 'weekday') + ' ' + cell(row, 'hour')
  const key = kind.value === 'SALES' ? 'bucket' : kind.value === 'METHODS' ? 'method' : 'name'
  return cell(row, key)
}
async function download() {
  await run(async () => {
    let blob: Blob
    try { blob = await reportApi.csv(kind.value, filters.value) }
    catch (error) {
      if (isAxiosError(error) && error.response?.data instanceof Blob) {
        try { error.response.data = JSON.parse(await error.response.data.text()) } catch { /* Keep generic error. */ }
      }
      throw error
    }
    const href = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = href
    link.download = 'report-' + kind.value + '.csv'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(href), 1000)
  }, false)
}
</script>

<template>
  <section class="ops-page report">
    <h1>{{ t('reports.title') }}</h1>
    <OperationState :loading="catalog.loading.value" :error="catalog.error.value" @retry="retryCatalog">
      <template v-if="catalog.value.value">
        <p v-if="catalog.value.value.ownOnly">{{ t('reports.own') }}</p>
        <form class="report-filters" @submit.prevent="apply()">
          <label>{{ t('reports.kind') }}
            <select v-model="kind" @change="changeKind"><option v-for="option in supported" :key="option" :value="option">{{ t('reports.kindName.' + option) }}</option></select>
          </label>
          <label v-if="dates">{{ t('shift.from') }}<input v-model="form.from" type="date" required /></label>
          <label v-if="dates">{{ t('shift.to') }}<input v-model="form.to" type="date" required /></label>
          <label v-if="kind === 'SALES'">{{ t('reports.granularity') }}
            <select v-model="form.granularity"><option v-for="g in ['DAY', 'WEEK', 'MONTH']" :key="g" :value="g">{{ t('reports.period.' + g) }}</option></select>
          </label>
          <label v-if="dimensions && !catalog.value.value.ownOnly">{{ t('pos.waiter') }}
            <select v-model="form.waiter"><option :value="undefined">{{ t('pos.all') }}</option>
              <option v-for="row in catalog.value.value.waiters" :key="row.id" :value="row.id">{{ row.name }}</option></select>
          </label>
          <label v-if="dimensions">{{ t('reports.station') }}
            <select v-model="form.station"><option :value="undefined">{{ t('pos.all') }}</option>
              <option v-for="row in catalog.value.value.stations" :key="row.id" :value="row.id">{{ row.name }}</option></select>
          </label>
          <label v-if="hasShift">{{ t('reports.shift') }}
            <select v-model="form.shift"><option :value="undefined">{{ t('pos.all') }}</option>
              <option v-for="row in catalog.value.value.shifts" :key="row.id" :value="row.id">#{{ row.id }} · {{ row.name }}</option></select>
          </label>
          <label v-if="dimensions">{{ t('shift.method') }}
            <select v-model="form.method"><option :value="undefined">{{ t('pos.all') }}</option>
              <option v-for="m in methods" :key="m" :value="m">{{ t('ops.method.' + m) }}</option></select>
          </label>
          <label v-if="dimensions">{{ t('reports.orderType') }}
            <select v-model="form.type"><option :value="undefined">{{ t('pos.all') }}</option>
              <option v-for="option in ['TABLE', 'TAKEOUT', 'DELIVERY']" :key="option" :value="option">{{ t('reports.type.' + option) }}</option></select>
          </label>
          <button class="el-button el-button--primary" type="submit">{{ t('shift.filter') }}</button>
        </form>
        <p v-if="failure" role="alert">{{ failure }}</p>
        <OperationState :loading="result.loading.value" :error="result.error.value" :empty="!result.value.value?.total" @retry="result.load">
          <template v-if="result.value.value">
            <div v-for="row in result.value.value.kpis" :key="String(row.currency) + row.decimals" class="cards">
              <div v-for="key in ['net','orders','average','discounts','tips','taxes']" :key="key" class="metric">
                <span>{{ t('reports.column.' + key) }}<template v-if="key !== 'orders'"> · {{ row.currency }}</template></span>
                <strong>{{ cell(row, key) }}</strong>
              </div>
            </div>
            <figure v-for="group in chart" :key="group.currency" class="chart">
              <figcaption>{{ t('reports.chart', { metric: t('reports.column.' + group.field) }) }} {{ group.currency }}</figcaption>
              <div v-for="(row, i) in group.rows" :key="i" class="bars">
                <span>{{ barLabel(row) }}</span>
                <span class="track" aria-hidden="true">
                  <span class="bar" :class="{ negative: Number(row[group.field]) < 0 }"
                    :style="{ width: 100 * Math.abs(Number(row[group.field] || 0)) / group.max + '%' }" />
                </span>
                <strong>{{ cell(row, group.field) }}</strong>
              </div>
            </figure>
            <div class="ops-toolbar">
              <small>{{ result.value.value.timeZone }} · {{ t('reports.rows', { n: result.value.value.total }) }}</small>
              <button v-if="can('reports:export')" class="el-button" type="button" :disabled="saving" @click="download">{{ t('reports.csv') }}</button>
            </div>
            <div class="results" tabindex="0" :aria-label="t('reports.kindName.' + kind)">
              <table>
                <thead><tr><th v-for="key in result.value.value.columns" :key="key" scope="col"
                  :aria-sort="key === filters.sort ? filters.direction === 'ASC' ? 'ascending' : 'descending' : undefined">
                  <button type="button" @click="sort(key)">{{ t('reports.column.' + key) }}
                    <span v-if="key === filters.sort" aria-hidden="true">{{ filters.direction === 'ASC' ? '↑' : '↓' }}</span>
                  </button>
                </th></tr></thead>
                <tbody><tr v-for="(row, i) in result.value.value.rows" :key="i">
                  <td v-for="key in result.value.value.columns" :key="key">{{ cell(row, key) }}</td>
                </tr></tbody>
              </table>
            </div>
            <el-pagination :current-page="filters.page + 1" :page-size="filters.size" :total="result.value.value.total" layout="prev, pager, next" @current-change="page" />
          </template>
        </OperationState>
      </template>
    </OperationState>
  </section>
</template>

<style scoped>
.report-filters { display: flex; flex-wrap: wrap; align-items: end; gap: .75rem; margin-bottom: 1rem; }
.report-filters label { display: grid; gap: .25rem; max-width: 100%; }
.report-filters button, input, select, th button { min-height: 2.75rem; padding-inline: .5rem; }
.cards { display: grid; gap: .5rem; grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr)); margin-block: .75rem; }
.metric, .chart { border: 1px solid var(--el-border-color); border-radius: .5rem; padding: .75rem; }
.metric { display: grid; gap: .25rem; }
.metric strong { font-size: 1.15rem; }
.chart { margin: 1rem 0; }
figcaption { font-weight: 600; padding-bottom: .5rem; }
.bars { display: grid; grid-template-columns: minmax(5rem, 1fr) minmax(3rem, 3fr) minmax(3rem, 1fr); gap: .5rem; align-items: center; padding-block: .25rem; }
.bars strong { text-align: end; }
.track { border-radius: .25rem; background: var(--el-fill-color); }
.bar { display: block; border-radius: .25rem; min-height: .9rem; background: var(--el-color-primary); }
.bar.negative { background: var(--el-color-danger); }
.results { overflow: auto; }
table { width: 100%; }
th, td { text-align: start; padding: .45rem; border-bottom: 1px solid var(--el-border-color); }
th button { border: 0; background: transparent; color: inherit; cursor: pointer; font-weight: 600; text-align: start; }
</style>
