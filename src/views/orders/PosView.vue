<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { ElMessage } from 'element-plus'
import { itemPath, operations, type Balance } from '@/api/operations'
import { posApi, type OrderType, type PosLine } from '@/api/pos'
import { kitchenApi } from '@/api/kitchen'
import type { CategoryResponse, ItemResponse, OrderResponse, TableResponse } from '@/api/types'
import OperationState from '@/components/OperationState.vue'
import { useOperations, useQuery } from '@/composables/useOperations'
import { useStoreSettings } from '@/composables/useStoreSettings'
import { useKitchenUpdates } from '@/composables/useKitchenUpdates'
import { pinia } from '@/stores'
import { useAuthStore } from '@/stores/auth'

type Line = PosLine & { key: string }
type Draft = { id: string; type: OrderType; tableId?: number; waiterId?: number; customer: string; notes: string; lines: Line[] }
const props = defineProps<{ orderId?: string; seedTable?: number }>()
const auth = useAuthStore(pinia)
const { t, money, text, confirm, errorText } = useOperations()
const store = useStoreSettings()
const targetId = computed(() => props.orderId ? Number(props.orderId) : undefined)
const storageKey = computed(() => 'restaurant.pos.v1.' + auth.user?.id + (targetId.value ? '.order.' + targetId.value : ''))
const orderTypes = computed(() => store.format?.orderTypes ?? ['TABLE', 'TAKEOUT', 'DELIVERY'] as OrderType[])
const newDraft = (): Draft => ({
  id: crypto.randomUUID(), type: orderTypes.value[0] ?? 'TABLE', waiterId: auth.user?.id, customer: '', notes: '', lines: [],
})
function restore(): Draft {
  try {
    const value = JSON.parse(sessionStorage.getItem(storageKey.value) ?? 'null') as Draft | null
    if (value?.id && Array.isArray(value.lines)) return value
  } catch { /* Browser storage is optional. */ }
  return newDraft()
}
const draft = ref(restore())
if (props.seedTable && !targetId.value && orderTypes.value.includes('TABLE')) {
  draft.value.type = 'TABLE'
  draft.value.tableId = props.seedTable
}
const mobileTicket = ref(false)
const search = ref('')
const categoryId = ref<number>()
const saving = ref(false)
const failure = ref('')
const saved = ref<OrderResponse>()
const reopenReason = ref('')
const targetOrder = useQuery(() => targetId.value ? operations.order(targetId.value) : Promise.resolve(undefined))
const reopening = computed(() => targetOrder.value.value?.status === 'PAID')
const targetAllowed = computed(() => {
  if (!targetId.value) return true
  const target = targetOrder.value.value
  return !!target && (auth.can('orders:assign') || auth.user?.id === target.user?.id)
    && (target.status === 'PAID' ? auth.can('orders:reopen_paid') : target.status !== 'CANCELLED'
      && (target.status !== 'SERVED' || store.format?.allowAfterServed))
})
const expandedLines = ref(new Set<string>())
const catalog = useQuery(async () => {
  const [items, categories, waiters] = await Promise.all([
    operations.list<ItemResponse>(itemPath),
    operations.list<CategoryResponse>('/category/categories'),
    targetId.value ? Promise.resolve([]) : posApi.waiters(),
  ])
  return { items, categories, waiters }
})
const categories = computed(() => catalog.value.value?.categories ?? [])
const hasTableAccess = () => !targetId.value && (auth.can('tables:view') || auth.can('tables:manage') || auth.can('floor:view'))
const freeTables = useQuery(() => hasTableAccess() ? operations.list<TableResponse>('/table/tables', { status: 'FREE' }) : Promise.resolve([]))
const tables = computed(() => freeTables.value.value ?? [])
const unavailableTable = computed(() => draft.value.type === 'TABLE' && draft.value.tableId != null &&
  freeTables.value.value != null && !tables.value.some(table => table.id === draft.value.tableId))
useKitchenUpdates(freeTables.load, () => !targetId.value && (auth.can('tables:view') || auth.can('tables:manage')), '/table-plan/events')
const waiters = computed(() => catalog.value.value?.waiters ?? [])
const itemById = computed(() => new Map(catalog.value.value?.items.map((item) => [item.id, item])))
const name = (item?: ItemResponse) => text(item?.displayName, item?.sku ?? '—')
const available = (item: ItemResponse) => Boolean(item.available && item.id && item.sizes?.some((s) => s.id))
const filtered = computed(() => {
  const query = search.value.trim().toLocaleLowerCase()
  return (catalog.value.value?.items ?? []).filter((item) =>
    (categoryId.value == null || item.categoryId === categoryId.value) &&
    (!query || [name(item), item.sku, text(item.descriptionTranslations, item.description)]
      .some((value) => value?.toLocaleLowerCase().includes(query))),
  )
})
const quantities = computed(() => {
  const byItem = new Map<number, number>()
  draft.value.lines.forEach((line) => byItem.set(line.itemId, (byItem.get(line.itemId) ?? 0) + line.quantity))
  return byItem
})
const count = computed(() => draft.value.lines.reduce((sum, line) => sum + line.quantity, 0))
const dirty = computed(() => !!(draft.value.lines.length || draft.value.customer || draft.value.notes || draft.value.tableId))
const payload = computed(() => draft.value.lines.map(({ itemId, sizeId, quantity, notes, modifiers }) =>
  ({ itemId, sizeId, quantity, notes, modifiers: modifiers.map((m) => ({ ...m })) })))
const fingerprint = computed(() => JSON.stringify(payload.value))
const quote = ref<Balance>()
const quoteFingerprint = ref('')
const quoteError = ref('')
const quoting = ref(false)
let quoteVersion = 0
let timer: number | undefined
let draftStored = true

function scheduleQuote() {
  const version = ++quoteVersion
  window.clearTimeout(timer)
  quoteError.value = ''
  if (!payload.value.length) {
    quote.value = undefined
    quoteFingerprint.value = ''
    quoting.value = false
    return
  }
  quoting.value = true
  const data = payload.value
  const identity = fingerprint.value
  timer = window.setTimeout(async () => {
    try {
      const value = targetId.value ? await kitchenApi.quote(targetId.value, data) : await posApi.quote(data)
      if (version === quoteVersion) {
        quote.value = value
        quoteFingerprint.value = identity
      }
    } catch (error) {
      if (version === quoteVersion) {
        quoteFingerprint.value = ''
        quoteError.value = errorText(error)
      }
    } finally {
      if (version === quoteVersion) quoting.value = false
    }
  }, 180)
}
watch(fingerprint, scheduleQuote, { immediate: true })
watch(draft, (value) => {
  try {
    if (dirty.value) sessionStorage.setItem(storageKey.value, JSON.stringify(value))
    else sessionStorage.removeItem(storageKey.value)
    draftStored = true
  } catch { draftStored = false }
}, { deep: true })
watch(orderTypes, (types) => {
  if (!types.includes(draft.value.type) && types[0]) draft.value.type = types[0]
})
const valid = computed(() => !saving.value && !quoting.value && count.value > 0 && quoteFingerprint.value === fingerprint.value &&
  (targetId.value ? targetAllowed.value && (!reopening.value || !!reopenReason.value.trim()) :
    (!store.format?.requireCustomer || !!draft.value.customer.trim()) &&
    !unavailableTable.value && (draft.value.type !== 'TABLE' || !store.format?.requireTable || !!draft.value.tableId)))
const canSend = computed(() => auth.can('orders:update_status') && auth.can('orders:edit'))
const quoteMoney = (amount?: number) => amount == null ? '—' : money(amount, quote.value?.currency, quote.value?.decimals)

function add(item: ItemResponse) {
  if (saving.value || !available(item)) return
  const sizeId = item.sizes?.find((size) => size.id)?.id
  const itemId = item.id
  if (!sizeId || !itemId) return
  const existing = draft.value.lines.find((line) => line.itemId === itemId && line.sizeId === sizeId && !line.notes && !line.modifiers.length)
  if (existing && existing.quantity < 999) existing.quantity++
  else if (draft.value.lines.length < 100) {
    draft.value.lines.push({ key: crypto.randomUUID(), itemId, sizeId, quantity: 1, modifiers: [] })
  }
}
function remove(line: Line) {
  draft.value.lines = draft.value.lines.filter((entry) => entry.key !== line.key)
  expandedLines.value.delete(line.key)
}
function choose(line: Line, group: string, option: string, multiple: boolean) {
  const selected = line.modifiers.some((choice) => choice.group === group && choice.option === option)
  line.modifiers = line.modifiers.filter((choice) => choice.group !== group || (multiple && choice.option !== option))
  if (!selected) line.modifiers.push({ group, option })
}
function reset() {
  draft.value = newDraft()
  expandedLines.value.clear()
  failure.value = ''
}
async function discard() {
  if (!dirty.value || await confirm(t('pos.discardPrompt'))) reset()
}
async function save(send: boolean) {
  if (!valid.value) return
  saving.value = true
  failure.value = ''
  try {
    const result = targetId.value ? await kitchenApi.add(targetId.value, payload.value, quote.value?.total, reopenReason.value.trim())
      : await posApi.save({
      draftId: draft.value.id, type: draft.value.type, waiterId: draft.value.waiterId,
      tableId: draft.value.type === 'TABLE' ? draft.value.tableId : undefined,
      customer: draft.value.customer.trim(), notes: draft.value.notes.trim(), send,
      expectedTotal: quote.value?.total, lines: payload.value,
    })
    reset()
    saved.value = result
    if (targetId.value) await targetOrder.load()
    ElMessage.success(t('ops.saved'))
  } catch (error) {
    failure.value = errorText(error)
    scheduleQuote()
  } finally {
    saving.value = false
  }
}
onBeforeRouteLeave(async () => !auth.isAuthenticated || !dirty.value || draftStored || await confirm(t('pos.discardPrompt')))
onMounted(() => { void catalog.load(); void store.load(); if (targetId.value) void targetOrder.load(); else void freeTables.load() })
onBeforeUnmount(() => { quoteVersion++; window.clearTimeout(timer) })
</script>

<template>
  <section class="ops-page pos">
    <header class="ops-toolbar pos-title">
      <h1>{{ t(targetId ? (reopening ? 'kitchen.reopen' : 'kitchen.addItems') : 'pos.title') }}</h1>
      <RouterLink v-if="targetId" class="el-button" :to="{ name: 'order-tickets', params: { id: targetId } }">{{ t('kitchen.orderTickets') }}</RouterLink>
      <RouterLink v-else class="el-button" :to="{ name: 'orders' }">{{ t('menu.orders') }}</RouterLink>
    </header>
    <p v-if="targetOrder.error.value" role="alert">{{ errorText(targetOrder.error.value) }}</p>
    <p v-else-if="targetOrder.value.value && !targetAllowed && !saved" role="status">{{ t('kitchen.addUnavailable') }}</p>
    <div v-if="saved" class="saved" role="status">
      <span>{{ t('pos.savedOrder', { folio: saved.orderNumber }) }}</span>
      <RouterLink v-if="saved.id && auth.can('discounts:apply')" class="el-button"
        :to="{ name: 'discounts', params: { id: saved.id } }">{{ t('discount.title') }}</RouterLink>
      <RouterLink v-if="saved.id && auth.can('payments:view')" class="el-button"
        :to="{ name: 'checkout', params: { id: saved.id } }">{{ t(saved.status === 'SERVED' ? 'ops.checkout' : 'pos.viewCheckout') }}</RouterLink>
      <button type="button" @click="saved = undefined">{{ t('pos.dismiss') }}</button>
    </div>
    <div class="pos-grid" :aria-busy="saving">
      <article class="catalog">
        <div class="catalog-controls">
          <label :for="'pos-search'">{{ t('pos.search') }}</label>
          <input id="pos-search" v-model="search" type="search" :placeholder="t('pos.search')" />
          <div class="category-list" :aria-label="t('pos.catalog')">
            <button type="button" :aria-pressed="categoryId == null" @click="categoryId = undefined">{{ t('pos.all') }}</button>
            <button v-for="category in categories" :key="category.id" type="button" :aria-pressed="categoryId === category.id"
              @click="categoryId = category.id">{{ text(category.displayName, category.categoryKey) }}</button>
          </div>
        </div>
        <div class="catalog-scroll" data-testid="catalog-scroll">
          <OperationState :loading="catalog.loading.value" :error="catalog.error.value" :empty="!filtered.length" @retry="catalog.load">
            <div class="products">
              <button v-for="item in filtered" :key="item.id" type="button" class="product"
                :disabled="saving || !available(item) || !targetAllowed" @click="add(item)">
                <strong>{{ name(item) }}</strong>
                <span>{{ money(item.price) }}</span>
                <span class="count">{{ !available(item) ? t('pos.soldOut') : quantities.get(item.id ?? 0) || '' }}</span>
              </button>
            </div>
          </OperationState>
        </div>
      </article>

      <article id="pos-ticket" class="ticket" :class="{ 'mobile-open': mobileTicket }">
        <div class="ticket-header">
          <h2>{{ t('pos.ticket') }} · {{ count }}</h2>
          <button class="mobile-close" type="button" @click="mobileTicket = false">{{ t('pos.closeTicket') }}</button>
        </div>
        <div class="ticket-scroll">
          <fieldset v-if="!targetId" class="details" :disabled="saving">
            <legend>{{ t('pos.details') }}</legend>
            <label>{{ t('pos.type') }}<select v-model="draft.type">
              <option v-for="type in orderTypes" :key="type" :value="type">{{ t('settings.options.' + type) }}</option>
            </select></label>
            <label>{{ t('pos.waiter') }}<select v-model="draft.waiterId" :disabled="!auth.can('orders:assign')">
              <option v-for="waiter in waiters" :key="waiter.id" :value="waiter.id">{{ waiter.name }}</option>
            </select></label>
            <div v-if="draft.type === 'TABLE' && store.format?.tablesEnabled !== false">
              <p>{{ t('tables.freeTables') }}</p>
              <p v-if="unavailableTable" role="alert">{{ t('errorCodes.TABLE_UNAVAILABLE') }}</p>
              <p v-if="freeTables.error.value" role="alert">{{ errorText(freeTables.error.value) }}</p>
              <div class="table-picks" :aria-label="t('pos.table')">
                <button v-if="!store.format?.requireTable" type="button" :aria-pressed="draft.tableId == null"
                  @click="draft.tableId = undefined">{{ t('pos.noTable') }}</button>
                <button v-for="seat in tables" :key="seat.id" type="button" :aria-pressed="draft.tableId === seat.id"
                  @click="draft.tableId = seat.id">{{ seat.floor?.name }} · {{ seat.tableName }}</button>
              </div>
            </div>
            <label>{{ t('pos.customer') }}<input v-model="draft.customer" :required="store.format?.requireCustomer" maxlength="255" /></label>
            <label>{{ t('pos.orderNotes') }}<input v-model="draft.notes" maxlength="255" /></label>
          </fieldset>
          <fieldset v-else-if="targetOrder.value.value" class="details" :disabled="saving">
            <legend>{{ targetOrder.value.value.orderNumber }}</legend>
            <p>{{ t('kitchen.addHint') }}</p>
            <label v-if="reopening">{{ t('ops.reason') }}<input v-model="reopenReason" maxlength="255" required /></label>
          </fieldset>
          <p v-if="!draft.lines.length">{{ t('pos.empty') }}</p>
          <article v-for="line in draft.lines" :key="line.key" class="line">
            <div class="line-top">
              <strong>{{ name(itemById.get(line.itemId)) }}</strong>
              <button type="button" :aria-label="t('pos.removeItem', { item: name(itemById.get(line.itemId)) })"
                :disabled="saving" @click="remove(line)">×</button>
            </div>
            <div class="line-buttons">
              <button type="button" :aria-label="t('pos.less')" :disabled="saving || line.quantity <= 1" @click="line.quantity--">−</button>
              <output :aria-label="t('pos.quantity')">{{ line.quantity }}</output>
              <button type="button" :aria-label="t('pos.more')" :disabled="saving || line.quantity >= 999" @click="line.quantity++">+</button>
              <button type="button" :aria-expanded="expandedLines.has(line.key)" @click="expandedLines.has(line.key)
                ? expandedLines.delete(line.key) : expandedLines.add(line.key)">{{ t('pos.options') }}</button>
            </div>
            <fieldset v-if="expandedLines.has(line.key)" class="options" :disabled="saving">
              <legend>{{ t('pos.options') }}</legend>
              <label>{{ t('pos.size') }}
                <select v-model="line.sizeId">
                  <option v-for="size in itemById.get(line.itemId)?.sizes" :key="size.id" :value="size.id">{{ text(size.displayName, size.sizeKey) }}</option>
                </select>
              </label>
              <label>{{ t('pos.lineNotes') }}<input v-model="line.notes" maxlength="255" /></label>
              <fieldset v-for="group in itemById.get(line.itemId)?.modifierGroups" :key="group.code">
                <legend>{{ text(group.name, group.code) }}</legend>
                <label v-for="option in group.options" :key="option.code" class="choice">
                  <input type="checkbox" :checked="line.modifiers.some((m) => m.group === group.code && m.option === option.code)"
                    @change="choose(line, group.code, option.code, group.multiple === true)" />
                  {{ text(option.name, option.code) }} <span v-if="option.extra">+{{ money(option.extra) }}</span>
                </label>
              </fieldset>
            </fieldset>
          </article>
        </div>
        <footer class="ticket-total">
          <dl>
            <dt>{{ t('ops.subtotal') }}</dt><dd>{{ quoteMoney(quote?.subtotal) }}</dd>
            <dt>{{ t('ops.tax') }}</dt><dd>{{ quoteMoney(quote?.tax) }}</dd>
            <dt>{{ t('settings.serviceCharge') }}</dt><dd>{{ quoteMoney(quote?.serviceCharge) }}</dd>
            <dt><strong>{{ t('ops.total') }}</strong></dt><dd><strong>{{ quoteMoney(quote?.total) }}</strong></dd>
          </dl>
          <div class="feedback" aria-live="polite">
            <span v-if="quoting">{{ t('pos.quoting') }}</span>
            <span v-else-if="failure || quoteError" role="alert">{{ failure || quoteError }}</span>
          </div>
          <div class="actions">
            <button v-if="quoteError" type="button" :disabled="saving" @click="scheduleQuote">{{ t('pos.requote') }}</button>
            <button type="button" :disabled="!valid" @click="save(false)">{{ t(targetId ? (reopening ? 'kitchen.confirmReopen' : 'kitchen.addItems') : store.format?.autoKitchen ? 'pos.saveAndSend' : 'ops.save') }}</button>
            <button v-if="!targetId && canSend && !store.format?.autoKitchen" class="primary" type="button" :disabled="!valid" @click="save(true)">{{ t('pos.send') }}</button>
            <button type="button" :disabled="saving || !dirty" @click="discard">{{ t('pos.discard') }}</button>
          </div>
        </footer>
      </article>
    </div>
    <button class="mobile-summary primary" type="button" aria-controls="pos-ticket" :aria-expanded="mobileTicket"
      @click="mobileTicket = !mobileTicket">{{ t('pos.ticket') }} · {{ count }} · {{ quoteMoney(quote?.total) }}</button>
  </section>
</template>

<style scoped>
.pos { --control-bg: var(--el-bg-color); --control-border: var(--el-border-color); margin: auto; }
.pos h1, .pos h2 { margin: 0; }
.pos-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(20rem, 36%); gap: 1rem; height: max(29rem, calc(100dvh - 10rem)); }
.catalog, .ticket { display: grid; min-height: 0; min-width: 0; border: 1px solid var(--control-border); border-radius: .85rem; overflow: hidden; background: var(--control-bg); }
.catalog { grid-template-rows: auto minmax(0, 1fr); }
.catalog-controls, .ticket-header, .ticket-total { padding: .7rem; background: var(--control-bg); }
.catalog-controls { display: grid; gap: .4rem; }
.category-list { display: flex; gap: .35rem; overflow: auto; min-width: 0; }
.category-list button { white-space: nowrap; }
.catalog-scroll, .ticket-scroll { overflow: auto; min-height: 0; padding: .65rem; scrollbar-gutter: stable; overscroll-behavior: contain; }
.products { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 9rem), 1fr)); gap: .6rem; }
.product { min-height: 7.3rem; height: 100%; text-align: start; display: grid; gap: .25rem; align-content: space-between; overflow-wrap: anywhere; }
.product strong { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.count { min-height: 1.25em; color: var(--el-text-color-secondary); }
.ticket { grid-template-rows: auto minmax(0, 1fr) auto; }
.ticket-header, .line-top, .line-buttons, .actions, .saved { display: flex; align-items: center; gap: .4rem; flex-wrap: wrap; }
.ticket-header, .line-top { justify-content: space-between; }
.line { border-block-start: 1px solid var(--control-border); padding-block: .65rem; }
.line-buttons output { min-width: 2rem; text-align: center; }
.details, .options { min-width: 0; border: 0; padding: 0; margin-block: .4rem; }
.table-picks { display: flex; flex-wrap: wrap; gap: .4rem; }
.details label, .options label { display: flex; flex-direction: column; gap: .2rem; margin-block: .3rem; }
.options .choice { flex-direction: row; align-items: center; min-height: 44px; }
.ticket-total dl { display: grid; grid-template-columns: 1fr auto; gap: .1rem .4rem; margin: 0; }
.ticket-total dd { margin: 0; text-align: end; }
.feedback { min-height: 1.35em; color: var(--el-text-color-secondary); margin-block: .2rem; }
.feedback [role="alert"] { color: var(--el-color-danger); }
.pos :is(button, select, input:not([type="checkbox"])) {
  min-height: 44px; min-width: 44px; border: 1px solid var(--control-border); border-radius: 6px;
  color: var(--el-text-color-primary); font: inherit; padding: .3rem .6rem; background: var(--control-bg);
}
.pos button:disabled { opacity: .65; cursor: not-allowed; }
.pos button:is(.primary, [aria-pressed="true"]) { color: var(--el-color-white); background: var(--el-color-primary-dark-2); }
.mobile-summary, .mobile-close { display: none; }
.saved { padding: .4rem; }
@media (max-width: 760px) {
  .pos { padding-bottom: 4rem; }
  .pos-grid { grid-template-columns: minmax(0, 1fr); height: max(23rem, calc(100dvh - 15rem)); }
  .ticket { display: none; }
  .ticket.mobile-open { display: grid; position: fixed; z-index: 1050; inset: auto 0 0; height: min(75dvh, 40rem); }
  .mobile-summary { display: block; position: fixed; z-index: 1040; inset: auto .75rem .75rem; }
  .mobile-close { display: inline-block; }
}
</style>
