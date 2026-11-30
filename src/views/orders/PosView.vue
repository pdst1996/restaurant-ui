<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { itemPath, operations, type Balance } from '@/api/operations'
import { posApi, type OrderType, type PosLine } from '@/api/pos'
import { kitchenApi, type Ticket, type TicketStatus } from '@/api/kitchen'
import type { AllergyResponse, CategoryResponse, ItemResponse, OrderResponse, TableResponse } from '@/api/types'
import OperationState from '@/components/OperationState.vue'
import { useOperations, useQuery } from '@/composables/useOperations'
import { useStoreSettings } from '@/composables/useStoreSettings'
import { useKitchenUpdates } from '@/composables/useKitchenUpdates'
import { pinia } from '@/stores'
import { useAuthStore } from '@/stores/auth'
import Search from '@/components/Search.vue'
import { FALLBACK_IMG } from '@/common/Constants'
import Utils from '@/common/Utils'
import { Back, Close, CreditCard, Delete, Dish, EditPen, Minus, Plus, Position, PriceTag, Refresh, Select, Setting, ShoppingCart } from '@element-plus/icons-vue'
import SaveIcon from '~icons/material-symbols/save'

type Line = PosLine & { key: string }
type Details = { type: OrderType; tableId?: number; waiterId?: number; customer: string; notes: string; allergyIds: number[]; otherAllergies: string }
type Draft = Details & { id: string; lines: Line[] }
const props = defineProps<{ orderId?: string; seedTable?: number }>()
const auth = useAuthStore(pinia)
const { t, money, text, locale, confirm, errorText } = useOperations()
const store = useStoreSettings()
const targetId = computed(() => props.orderId ? Number(props.orderId) : undefined)
const storageKey = computed(() => 'restaurant.pos.v1.' + auth.user?.id + (targetId.value != null ? '.order.' + targetId.value : ''))
const orderTypes = computed(() => store.format?.orderTypes ?? ['TABLE', 'TAKEOUT', 'DELIVERY'] as OrderType[])
const blankDetails = (): Details => ({
  type: orderTypes.value[0] ?? 'TABLE', waiterId: auth.user?.id, customer: '', notes: '', allergyIds: [], otherAllergies: '',
})
const router = useRouter()
const newDraft = (): Draft => ({ ...blankDetails(), id: crypto.randomUUID(), lines: [], type: 'TABLE' })
function restore(): Draft {
  try {
    const value = JSON.parse(sessionStorage.getItem(storageKey.value) ?? 'null') as Draft | null
    if (value?.id && Array.isArray(value.lines)) return { ...blankDetails(), ...value }
  } catch { /* Browser storage is optional. */ }
  return newDraft()
}
const draft = ref(restore())
if (props.seedTable && !targetId.value && orderTypes.value.includes('TABLE')) {
  draft.value.type = 'TABLE'
  draft.value.tableId = props.seedTable
}
const mobileTicket = ref(false)
const ticketPanels = ref(['pending-items', 'details'])
const search = ref('')
const categoryId = ref<number>(0)
const saving = ref(false)
const failure = ref('')
const saved = ref<OrderResponse>()
const reopenReason = ref('')
const editor = useQuery(() => targetId.value != null ? posApi.editor(targetId.value) : Promise.resolve(undefined))
const targetOrder = computed(() => editor.error.value ? undefined : editor.value.value?.order)
const existingItems = computed(() => targetOrder.value?.items ?? [])
const tickets = computed(() => targetOrder.value ? editor.value.value?.tickets ?? [] : [])
const ticketById = computed(() => new Map(tickets.value.map(ticket => [ticket.id, ticket])))
const kitchenRounds = computed(() => {
  const rounds = new Map<number, Ticket[]>()
  for (const ticket of tickets.value) {
    const round = rounds.get(ticket.round)
    if (round) round.push(ticket)
    else rounds.set(ticket.round, [ticket])
  }
  return [...rounds].sort(([first], [second]) => first - second)
})
const ticketTagType = {
  PENDING: 'info', PREPARING: 'warning', READY: 'success', DELIVERED: 'success', CANCELLED: 'danger',
} as const satisfies Record<TicketStatus, string>
const savedLines = computed(() => existingItems.value.map(line => ({
  line,
  status: line.cancellationReason ? 'CANCELLED' as const : ticketById.value.get(line.kitchenTicketId ?? -1)?.status,
})))
const reopening = computed(() => targetOrder.value?.status === 'PAID')
const owned = computed(() => !!targetOrder.value && (auth.can('orders:assign') || auth.user?.id === targetOrder.value.user?.id))
const canSend = computed(() => auth.can('orders:update_status') && auth.can('orders:edit'))
const editable = computed(() => owned.value && auth.can('orders:edit') && !reopening.value && targetOrder.value?.status !== 'CANCELLED')
const targetAllowed = computed(() => {
  if (targetId.value == null) return true
  return owned.value && canSend.value && auth.can('items:view') &&
    (reopening.value ? auth.can('orders:reopen_paid') : editable.value &&
      (targetOrder.value?.status !== 'SERVED' || store.format?.allowAfterServed))
})
const editDetails = ref<Details>(blankDetails())
const originalDetails = ref('')
const detailsDirty = computed(() => !!originalDetails.value && JSON.stringify(editDetails.value) !== originalDetails.value)
const details = computed(() => targetId.value != null ? editDetails.value : draft.value)

const detailTypes = computed(() => targetOrder.value?.type && !orderTypes.value.includes(targetOrder.value.type)
  ? [targetOrder.value.type, ...orderTypes.value] : orderTypes.value)
function readDetails(order: OrderResponse) {
  editDetails.value = {
    type: order.type ?? (order.togo ? 'TAKEOUT' : 'TABLE'), waiterId: order.user?.id, tableId: order.table?.id,
    customer: order.customer ?? '', notes: order.notes ?? '', otherAllergies: order.otherAllergies ?? '',
    allergyIds: (order.allergies ?? []).flatMap(allergy => allergy.id == null ? [] : [allergy.id]),
  }
  originalDetails.value = JSON.stringify(editDetails.value)
}
watch(targetOrder, order => { if (order && !detailsDirty.value) readDetails(order) })
const expandedLines = ref(new Set<string>())
const catalog = useQuery(async () => {
  if (!auth.can('items:view')) return { items: [], categories: [] }
  const [items, categories, waiters] = await Promise.all([
    operations.list<ItemResponse>(itemPath),
    operations.list<CategoryResponse>('/category/categories'),
    targetId.value == null ? posApi.waiters() : Promise.resolve([]),
  ])
  return { items, categories, waiters }
})
const categories = computed(() => catalog.value.value?.categories ?? [])
const hasTableAccess = () => auth.can('tables:view') || auth.can('tables:manage') || auth.can('floor:view')
const freeTables = useQuery(() => hasTableAccess() ? operations.list<TableResponse>('/table/tables', { status: 'FREE' }) : Promise.resolve([]))
const tables = computed(() => {
  const free = freeTables.value.value ?? []
  const assigned = targetOrder.value?.table
  return assigned?.id != null && !free.some(table => table.id === assigned.id) ? [assigned, ...free] : free
})
const unavailableTable = computed(() => details.value.type === 'TABLE' && details.value.tableId != null &&
  freeTables.value.value != null && !tables.value.some(table => table.id === details.value.tableId))
useKitchenUpdates(freeTables.load, () => auth.can('tables:view') || auth.can('tables:manage'), '/table-plan/events')
useKitchenUpdates(() => { if (!saving.value) void editor.load() },
  () => targetId.value != null && (auth.can('orders:serve') || auth.can('orders:prepare') || auth.can('stations:manage')))
watch(locale, () => { if (targetId.value != null) void editor.load() })
const editorWaiters = useQuery(() => posApi.waiters())
const waiters = computed(() => {
  if (targetId.value == null) return catalog.value.value?.waiters ?? []
  const entries = editorWaiters.value.value ?? []
  const waiter = targetOrder.value?.user
  return waiter?.id != null && !entries.some(option => option.id === waiter.id)
    ? [{ id: waiter.id, name: waiter.fullName ?? waiter.user }, ...entries] : entries
})
const allergyOptions = useQuery(() => operations.list<AllergyResponse>('/allergy/allergies'))
const allergies = computed(() => {
  const options = allergyOptions.value.value ?? []
  return [...options, ...(targetOrder.value?.allergies ?? []).filter(entry => !options.some(option => option.id === entry.id))]
    .filter(allergy => allergy.id != null)
})
const itemById = computed(() => new Map(catalog.value.value?.items.map((item) => [item.id, item])))
const name = (item?: ItemResponse) => text(item?.displayName, item?.name ?? item?.sku ?? '—')
const available = (item: ItemResponse) => Boolean(item.available && item.id && item.sizes?.some((s) => s.id))
const filtered = computed(() => {
  const query = search.value.trim().toLocaleLowerCase()
  return (catalog.value.value?.items ?? []).filter((item) =>
    (categoryId.value === 0 || item.categoryId === categoryId.value) &&
    (!query || [name(item), item.sku, text(item.descriptionTranslations, item.description)]
      .some((value) => value?.toLocaleLowerCase().includes(query))),
  )
})
const quantities = computed(() => {
  const byItem = new Map<number, number>()
  draft.value.lines.forEach((line) => byItem.set(line.itemId, (byItem.get(line.itemId) ?? 0) + line.quantity))
  return byItem
})
const itemQuantity = (itemId?: number) => itemId == null ? 0 : quantities.value.get(itemId) ?? 0
const count = computed(() => draft.value.lines.reduce((sum, line) => sum + line.quantity, 0))
const ticketCount = computed(() => count.value + existingItems.value.reduce((sum, line) =>
  sum + (line.cancellationReason ? 0 : line.quantity ?? 0), 0))
const dirty = computed(() => !!(draft.value.lines.length || (targetId.value == null && (
  draft.value.customer || draft.value.notes || draft.value.tableId || draft.value.allergyIds.length || draft.value.otherAllergies))))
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
  if (!payload.value.length || !targetAllowed.value) {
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
      const value = targetId.value != null ? await kitchenApi.quote(targetId.value, data) : await posApi.quote(data)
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
watch([fingerprint, targetAllowed, () => editor.value.value?.totals.total], scheduleQuote, { immediate: true })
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
const validDetails = computed(() => details.value.waiterId != null &&
  (!store.format?.requireCustomer || !!details.value.customer.trim()) &&
  !unavailableTable.value && (details.value.type !== 'TABLE' || !store.format?.requireTable || !!details.value.tableId))
const valid = computed(() => !saving.value && !quoting.value && count.value > 0 && quoteFingerprint.value === fingerprint.value &&
  (targetId.value != null ? targetAllowed.value && !detailsDirty.value && (!reopening.value || !!reopenReason.value.trim()) : validDetails.value))
const canDispatch = computed(() => editable.value && canSend.value && existingItems.value.some(
  line => line.kitchenTicketId == null && !line.cancellationReason))
const totals = computed(() => quoteFingerprint.value === fingerprint.value && quote.value ? quote.value :
  targetOrder.value ? editor.value.value?.totals : undefined)
const quoteMoney = (amount?: number) => amount == null ? '—' : money(amount, totals.value?.currency, totals.value?.decimals)

function add(item: ItemResponse) {
  if (saving.value || !targetAllowed.value || !available(item)) return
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
  reopenReason.value = ''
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
    const result = targetId.value != null ? await kitchenApi.add(targetId.value, payload.value, quote.value?.total, reopenReason.value.trim())
      : await posApi.save({
        draftId: draft.value.id, type: draft.value.type, waiterId: draft.value.waiterId,
        tableId: draft.value.type === 'TABLE' ? draft.value.tableId : undefined,
        customer: draft.value.customer.trim(), notes: draft.value.notes.trim(), send,
        allergyIds: draft.value.allergyIds.length ? draft.value.allergyIds : undefined,
        otherAllergies: draft.value.otherAllergies.trim() || undefined,
        expectedTotal: quote.value?.total, lines: payload.value,
      })
    reset()
    saved.value = result
    if (targetId.value != null) await editor.load()
    ElMessage.success(t('ops.saved'))
  } catch (error) {
    failure.value = errorText(error)
    scheduleQuote()
  } finally {
    saving.value = false
  }
}

async function updateDetails() {
  const id = targetId.value
  const value = editDetails.value
  if (id == null || value.waiterId == null || saving.value || !editable.value || !detailsDirty.value || !validDetails.value) return
  saving.value = true
  failure.value = ''
  try {
    const result = await operations.updateOrder(id, {
      ...value, waiterId: value.waiterId, tableId: value.type === 'TABLE' ? value.tableId : undefined,
    })
    readDetails(result)
    await editor.load()
    ElMessage.success(t('ops.saved'))
  } catch (error) { failure.value = errorText(error) }
  finally { saving.value = false }
}
async function dispatch() {
  if (targetId.value == null || saving.value || !canDispatch.value || detailsDirty.value) return
  saving.value = true
  failure.value = ''
  try {
    await kitchenApi.send(targetId.value)
    await editor.load()
  } catch (error) { failure.value = errorText(error) }
  finally { saving.value = false }
}
function isButtonBack(): boolean {
  return auth.can('orders:view') && window.history.state?.back;
}
onBeforeRouteLeave(async () => !auth.isAuthenticated ||
  ((!detailsDirty.value || await confirm(t('pos.discardDetails'))) &&
    (!dirty.value || draftStored || await confirm(t('pos.discardPrompt')))))
onMounted(() => {
  void catalog.load()
  void store.load()
  void freeTables.load()
  if (auth.can('items:view')) void allergyOptions.load()
  if (targetId.value != null) {
    void editor.load()
    if (auth.can('orders:assign')) void editorWaiters.load()
  }
})
onBeforeUnmount(() => { quoteVersion++; window.clearTimeout(timer) })
</script>

<template>
  <section class="ops-page pos">
    <header class="ops-toolbar pos-title">
      <h1>{{ targetOrder?.orderNumber ?? t(targetId != null ? 'pos.details' : 'pos.title') }}</h1>
      <div class="pos-toolbar-actions">
        <el-button v-if="isButtonBack()" @click="router.back()" :icon="Back" round plain>
          {{ t('ops.orderBack') }}
        </el-button>
        <el-button v-if="targetId != null" type="primary" :icon="Refresh" round plain :disabled="saving"
          :loading="editor.loading.value" @click="editor.load()">
          {{ t('ops.refresh') }}
        </el-button>
      </div>
    </header>
    <p v-if="editor.error.value" role="alert">{{ errorText(editor.error.value) }}</p>
    <p v-else-if="editor.loading.value && !targetOrder" role="status">{{ t('pos.loadingOrder') }}</p>
    <div v-if="saved" class="saved" role="status">
      <span>{{ t('pos.savedOrder', { folio: saved.orderNumber }) }}</span>
      <el-button v-if="targetId == null && saved.id && auth.can('orders:view') && auth.can('orders:edit')"
        tag="router-link" :to="{ name: 'order-edit', params: { id: saved.id } }" :icon="EditPen" round plain>
        {{ t('ops.edit') }}
      </el-button>
      <el-button v-if="saved.id && auth.can('discounts:apply')" tag="router-link"
        :to="{ name: 'discounts', params: { id: saved.id } }" :icon="PriceTag" round plain>
        {{ t('discount.title') }}
      </el-button>
      <el-button v-if="saved.id && auth.can('payments:view')" tag="router-link"
        :to="{ name: 'checkout', params: { id: saved.id } }" :icon="CreditCard" type="primary" round>
        {{ t(saved.status === 'SERVED' ? 'ops.checkout' : 'pos.viewCheckout') }}
      </el-button>
      <el-button circle :icon="Close" :aria-label="t('pos.dismiss')" @click="saved = undefined" />
    </div>
    <div class="pos-grid" :aria-busy="saving">
      <article class="catalog">
        <div class="catalog-controls">
          <Search v-model="search" :placeholder="t('pos.search')" />
          <div class="category-list">
            <el-radio-group v-model="categoryId" :aria-label="t('pos.catalog')">
              <el-radio-button :label="t('pos.all')" :value="0" />
              <el-radio-button v-for="category in categories" :key="category.id" :label="text(category.displayName,
                category.categoryKey)" :value="category.id" />
            </el-radio-group>
          </div>
        </div>
        <div class="catalog-scroll" data-testid="catalog-scroll">
          <OperationState :loading="catalog.loading.value" :error="catalog.error.value" :empty="!filtered.length"
            @retry="catalog.load">
            <div class="products">
              <el-card v-for="item in filtered" :key="item.id ?? item.sku" class="item-card" shadow="hover">
                <div class="item-image-container">
                  <el-image :src="Utils.getItemImage(item)" fit="cover" class="item-image" alt="">
                    <template #error>
                      <img :src="FALLBACK_IMG" alt="" class="fallback-image" />
                    </template>
                  </el-image>

                  <Transition name="badge-pop">
                    <div v-if="itemQuantity(item.id)" class="item-counter">
                      {{ itemQuantity(item.id) }}
                    </div>
                  </Transition>
                </div>

                <div class="item-information">
                  <div class="item-title" :title="name(item)">
                    {{ name(item) }}
                  </div>
                  <div class="item-description">
                    {{ text(item.descriptionTranslations, item.description) }}
                  </div>
                </div>

                <div class="item-footer">
                  <div class="item-price">
                    <span class="currency-symbol">$</span>
                    {{ Utils.getItemPrice(item) }}
                  </div>

                  <el-button circle type="primary" :icon="Plus" class="add-item-button"
                    :aria-label="`${t('orders.create.addProduct')}: ${name(item)}`"
                    :disabled="saving || !available(item) || !targetAllowed" @click="add(item)" />
                </div>
              </el-card>

            </div>
          </OperationState>
        </div>
      </article>

      <article id="pos-ticket" class="ticket" :class="{ 'mobile-open': mobileTicket }">
        <div class="ticket-header">
          <h2>{{ t('pos.ticket') }}</h2>
          <div class="ticket-header-actions">
            <el-tag v-if="targetOrder?.status" type="info" round>{{ t('ops.status.' + targetOrder.status) }}</el-tag>
            <el-badge :value="ticketCount" :hidden="!ticketCount" class="cart-badge">
              <el-icon :size="24">
                <ShoppingCart />
              </el-icon>
            </el-badge>
            <el-button class="mobile-close" circle :icon="Close" :aria-label="t('pos.closeTicket')"
              @click="mobileTicket = false" />
          </div>
        </div>
        <div class="ticket-scroll">
          <el-collapse v-model="ticketPanels" class="ticket-panels" expand-icon-position="left">
            <el-collapse-item v-if="targetId == null || targetOrder" :title="t('pos.details')" name="details"
              data-testid="order-details">
              <el-form class="details" :disabled="saving || (targetId != null && !editable)" label-position="top"
                @submit.prevent>
                <div class="details-grid">
                  <el-form-item :label="t('pos.type')" class="order-type-field">
                    <el-radio-group v-model="details.type" class="type-radio-group">
                      <el-radio-button v-for="type in detailTypes" :key="type" :value="type">
                        {{ t('settings.options.' + type) }}
                      </el-radio-button>
                    </el-radio-group>
                  </el-form-item>
                  <el-form-item :label="t('pos.waiter')">
                    <el-select v-model="details.waiterId"
                      :disabled="!auth.can('orders:assign') || saving || (targetId != null && !editable)">
                      <el-option v-for="waiter in waiters" :key="waiter.id" :value="waiter.id" :label="waiter.name" />
                    </el-select>
                  </el-form-item>
                  <el-form-item v-if="details.type === 'TABLE' && store.format?.tablesEnabled !== false"
                    :label="t('pos.table')" :required="store.format?.requireTable" class="table-field"
                    :error="unavailableTable ? t('errorCodes.TABLE_UNAVAILABLE') : undefined">
                    <el-select v-model="details.tableId" :placeholder="t('tables.freeTables')"
                      :clearable="!store.format?.requireTable">
                      <el-option v-for="seat in tables" :key="seat.id" :value="seat.id" :label="seat.tableName">
                        <div class="table-option">
                          <span>{{ seat.tableName }}</span>
                          <small v-if="seat.floor?.name">{{ seat.floor.name }}</small>
                        </div>
                      </el-option>
                    </el-select>
                  </el-form-item>
                  <el-form-item :label="t('pos.customer')" :required="store.format?.requireCustomer"
                    class="customer-field">
                    <el-input v-model="details.customer" :required="store.format?.requireCustomer" maxlength="255" />
                  </el-form-item>
                </div>
                <el-collapse expand-icon-position="left">
                  <el-collapse-item :title="t('ops.allergies')" name="allergies">
                    <el-alert v-if="allergyOptions.error.value" :title="errorText(allergyOptions.error.value)"
                      type="error" :closable="false" show-icon />
                    <el-checkbox-group v-if="allergies.length" v-model="details.allergyIds" class="allergy-choices"
                      :aria-label="t('ops.allergies')">
                      <el-checkbox v-for="allergy in allergies" :key="allergy.id" :value="allergy.id">
                        {{ text(allergy.displayName, allergy.name ?? allergy.allergyKey) }}
                      </el-checkbox>
                    </el-checkbox-group>
                    <el-form-item :label="t('orders.create.fields.otherAllergies')">
                      <el-input v-model="details.otherAllergies" maxlength="255" />
                    </el-form-item>
                  </el-collapse-item>
                  <el-collapse-item :title="t('pos.orderNotes')" name="notes">
                    <el-input v-model="details.notes" type="textarea" :rows="4" maxlength="255"
                      :aria-label="t('pos.orderNotes')" />
                  </el-collapse-item>
                </el-collapse>
                <div class="details-save">
                  <el-button style="margin-top: 5px;" v-if="editable" type="primary" round
                    :disabled="!validDetails || !detailsDirty" @click="updateDetails">
                    <el-icon><Select /></el-icon>&nbsp;
                    {{
                      t('pos.saveDetails') }}</el-button>
                </div>

              </el-form>
            </el-collapse-item>
            <el-collapse-item v-if="targetOrder && savedLines.length" :title="t('pos.savedItems')" name="saved-items"
              data-testid="saved-items">
              <ul class="saved-lines">
                <li v-for="{ line, status } in savedLines" :key="line.id" class="saved-line">
                  <div class="saved-line-main">
                    <strong class="saved-line-name">{{ line.quantity }} × {{ name(line.item) }}</strong>
                    <span v-if="line.unitPrice != null" class="saved-line-price">
                      {{ money(line.unitPrice, targetOrder.currency ?? totals?.currency, targetOrder.decimals ??
                        totals?.decimals) }}
                      <small>{{ t('pos.perUnit') }}</small>
                    </span>
                    <el-tag size="small" round :type="status ? ticketTagType[status] : 'info'">
                      {{ status ? t('kitchen.status.' + status) : t(line.kitchenTicketId == null ? 'pos.notDispatched' :
                        'pos.dispatched') }}
                    </el-tag>
                  </div>
                  <div v-if="line.size || line.attributes?.length || line.modifiers?.length || line.notes"
                    class="saved-line-details">
                    <span v-if="line.size">{{ text(line.size.displayName, line.size.sizeKey) }}</span>
                    <span v-for="attribute in line.attributes" :key="attribute.id">
                      {{ text(attribute.displayName, attribute.attributeKey) }}
                    </span>
                    <span v-for="modifier in line.modifiers" :key="modifier.group + ':' + modifier.option">
                      {{ text(modifier.name, modifier.option) }}
                    </span>
                    <span v-if="line.notes">{{ line.notes }}</span>
                  </div>
                  <p v-if="line.cancellationReason" class="saved-line-cancellation">
                    {{ t('kitchen.cancelledLine', { reason: line.cancellationReason }) }}
                  </p>
                </li>
              </ul>
            </el-collapse-item>
            <el-collapse-item v-if="kitchenRounds.length" :title="t('kitchen.orderTickets')" name="kitchen-rounds"
              data-testid="kitchen-rounds">
              <div class="kitchen-rounds">
                <section v-for="[round, entries] in kitchenRounds" :key="round" class="kitchen-round">
                  <h3>{{ t(round === 1 ? 'kitchen.round' : 'kitchen.additional', { n: round }) }}</h3>
                  <ul>
                    <li v-for="ticket in entries" :key="ticket.id">
                      <span>
                        <strong v-if="ticket.station">{{ text(ticket.station.name, ticket.station.label) }}</strong>
                        <span>{{ ticket.folio }}</span>
                      </span>
                      <el-tag :type="ticketTagType[ticket.status]" size="small" round>
                        {{ t('kitchen.status.' + ticket.status) }}
                      </el-tag>
                    </li>
                  </ul>
                </section>
                <el-button v-if="auth.can('orders:serve')" tag="router-link"
                  :to="{ name: 'order-tickets', params: { id: targetId } }" :icon="Dish" type="primary" round plain>
                  {{ t('pos.viewKitchenRounds') }}
                </el-button>
              </div>
            </el-collapse-item>
            <el-collapse-item v-if="targetId == null || draft.lines.length" :title="t('pos.pendingItems')"
              name="pending-items" data-testid="pending-items">
              <el-form label-position="top" :disabled="saving" @submit.prevent>
                <el-form-item v-if="reopening && targetAllowed" :label="t('pos.reopenReason')" required>
                  <el-input v-model="reopenReason" data-testid="reopen-reason" maxlength="255" required />
                </el-form-item>
                <p v-if="targetOrder && !targetAllowed" role="status">{{ t('kitchen.addUnavailable') }}</p>
                <p v-else-if="!draft.lines.length">{{ t('pos.empty') }}</p>
                <article v-for="line in draft.lines" :key="line.key" class="line">
                  <div class="line-top">
                    <strong>{{ name(itemById.get(line.itemId)) }}</strong>
                    <el-button circle plain type="danger" :icon="Delete" size="small"
                      :aria-label="t('pos.removeItem', { item: name(itemById.get(line.itemId)) })"
                      @click="remove(line)" />
                  </div>
                  <div class="line-buttons">
                    <el-button circle :icon="Minus" size="small" :aria-label="t('pos.less')"
                      :disabled="saving || line.quantity <= 1" @click="line.quantity--" />
                    <output :aria-label="t('pos.quantity')">{{ line.quantity }}</output>
                    <el-button circle :icon="Plus" size="small" :aria-label="t('pos.more')"
                      :disabled="saving || line.quantity >= 999" @click="line.quantity++" />
                    <el-button round plain :icon="Setting" size="small" :aria-expanded="expandedLines.has(line.key)"
                      @click="expandedLines.has(line.key) ? expandedLines.delete(line.key) : expandedLines.add(line.key)">
                      {{ t('pos.options') }}
                    </el-button>
                  </div>
                  <div v-if="expandedLines.has(line.key)" class="line-options">
                    <el-form-item :label="t('pos.size')">
                      <el-select v-model="line.sizeId">
                        <el-option v-for="size in itemById.get(line.itemId)?.sizes" :key="size.id" :value="size.id"
                          :label="text(size.displayName, size.sizeKey)" />
                      </el-select>
                    </el-form-item>
                    <el-form-item :label="t('pos.lineNotes')">
                      <el-input v-model="line.notes" maxlength="255" />
                    </el-form-item>
                    <fieldset v-for="group in itemById.get(line.itemId)?.modifierGroups" :key="group.code"
                      class="modifier-group">
                      <legend>{{ text(group.name, group.code) }}</legend>
                      <el-checkbox v-for="option in group.options" :key="option.code"
                        :model-value="line.modifiers.some((m) => m.group === group.code && m.option === option.code)"
                        @change="choose(line, group.code, option.code, group.multiple === true)">
                        {{ text(option.name, option.code) }} <span v-if="option.extra">+{{ money(option.extra) }}</span>
                      </el-checkbox>
                    </fieldset>
                  </div>
                </article>
              </el-form>
            </el-collapse-item>
          </el-collapse>
        </div>
        <footer class="ticket-total">
          <dl>
            <dt>{{ t('ops.subtotal') }}</dt>
            <dd>{{ quoteMoney(totals?.subtotal) }}</dd>
            <template v-if="totals?.discount">
              <dt>{{ t('pos.discount') }}</dt>
              <dd>{{ quoteMoney(totals.discount) }}</dd>
            </template>
            <dt>{{ t('ops.tax') }}</dt>
            <dd>{{ quoteMoney(totals?.tax) }}</dd>
            <dt>{{ t('settings.serviceCharge') }}</dt>
            <dd>{{ quoteMoney(totals?.serviceCharge) }}</dd>
            <dt style="font-size: 20px;"><strong>{{ t('ops.total') }}</strong></dt>
            <dd style="font-size: 20px;"><strong>{{ quoteMoney(totals?.total) }}</strong></dd>
          </dl>
          <div class="feedback" aria-live="polite">
            <!-- <span v-if="quoting">{{ t('pos.quoting') }}</span> -->
            <span v-if="failure || quoteError" role="alert">{{ failure || quoteError }}</span>
            <span v-else-if="detailsDirty && count">{{ t('pos.saveDetailsFirst') }}</span>
          </div>
          <div class="actions">
            <el-button v-if="quoteError" round plain :icon="Refresh" :disabled="saving" @click="scheduleQuote">
              {{ t('pos.requote') }}
            </el-button>
            <el-button v-if="targetId == null" type="button" :disabled="!valid" @click="save(false)" round plain
              :icon="SaveIcon">{{
                t(store.format?.autoKitchen ? 'pos.saveAndSend' : 'ops.save') }}</el-button>
            <el-button v-else-if="targetAllowed" type="primary" round :icon="reopening ? Position : Position"
              :disabled="!valid" @click="save(false)">
              {{ t(reopening ? 'kitchen.confirmReopen' : 'kitchen.addItems') }}
            </el-button>
            <el-button v-if="targetId == null && canSend && !store.format?.autoKitchen" type="primary" round
              :icon="Position" :disabled="!valid" @click="save(true)">{{ t('pos.send') }}</el-button>
            <el-button v-if="canDispatch" type="primary" round :icon="Position" :disabled="saving || detailsDirty"
              @click="dispatch">{{ t('pos.send') }}</el-button>
            <el-button v-if="targetId == null || dirty" type="danger" round plain :icon="Delete"
              :disabled="saving || !dirty" @click="discard">{{ t('pos.discard') }}</el-button>
          </div>
        </footer>
      </article>
    </div>
    <el-button class="mobile-summary" type="primary" round :icon="ShoppingCart" aria-controls="pos-ticket"
      :aria-expanded="mobileTicket" @click="mobileTicket = !mobileTicket">
      {{ t('pos.ticket') }} · {{ ticketCount }} · {{ quoteMoney(totals?.total) }}
    </el-button>
  </section>
</template>

<style scoped>
/* ==============================
   PRODUCT CARD
================================ */

.item-card {
  width: 100%;
  min-width: 0;
  border-radius: 14px;
  border: 1px solid var(--el-border-color-light);
  background: var(--el-bg-color);
  overflow: hidden;
  transition:
    transform 0.25s ease,
    box-shadow 0.25s ease;
}

.item-card:hover {
  transform: translateY(-4px);
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.09);
}

.item-card :deep(.el-card__body) {
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

/* ==============================
   PRODUCT IMAGE
================================ */

.item-image-container {
  position: relative;
  width: 100%;
  height: 112px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--el-fill-color-light);
  border-radius: 14px;
  overflow: hidden;
}

.item-image {
  width: 100%;
  height: 100%;
  display: block;
  border-radius: inherit;
  overflow: hidden;
}

.item-image :deep(.el-image__inner) {
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: inherit;
}

.fallback-image {
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: inherit;
}

/* ==============================
   QUANTITY BADGE
================================ */

.item-counter {
  position: absolute;
  top: 6px;
  right: 6px;
  z-index: 5;
  min-width: 27px;
  height: 27px;
  padding: 0 5px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--el-color-primary);
  color: var(--el-color-white);
  border: 2px solid var(--el-bg-color);
  border-radius: var(--el-border-radius-round);
  font-size: 13px;
  font-weight: 900;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.2);
}

.badge-pop-enter-active,
.badge-pop-leave-active {
  transition: all 0.2s ease;
}

.badge-pop-enter-from,
.badge-pop-leave-to {
  opacity: 0;
  transform: scale(0.4);
}

/* ==============================
   PRODUCT INFORMATION
================================ */

.item-information {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  padding: 0 3px;
}

.item-title {
  color: var(--el-text-color-primary);
  font-size: 13px;
  font-weight: 700;
  line-height: 1.3;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.item-description {
  color: var(--el-text-color-secondary);
  font-size: 10px;
  font-weight: 400;
  line-height: 1.3;
  min-height: 13px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

/* ==============================
   PRODUCT FOOTER
================================ */

.item-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 1px 2px 2px;
}

.item-price {
  color: var(--el-text-color-primary);
  font-size: 14px;
  font-weight: 600;
}

.currency-symbol {
  color: var(--el-color-primary);
  font-weight: 700;
}

.add-item-button {
  flex: none;
}

.type-radio-group {
  display: flex;
  width: 100%;
}

.type-radio-group .el-radio-button {
  flex: 1;
}

.type-radio-group .el-radio-button :deep(.el-radio-button__inner) {
  width: 100%;
  padding-inline: .6rem;
}

.pos {
  --control-bg: var(--el-bg-color);
  --control-border: var(--el-border-color);
  margin: auto;
}

.pos h1,
.pos h2 {
  margin: 0;
}

.pos-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(20rem, 36%);
  gap: 1rem;
  height: max(29rem, calc(100dvh - 10rem));
}

.catalog,
.ticket {
  display: grid;
  min-height: 0;
  min-width: 0;
  border: 1px solid var(--control-border);
  border-radius: .85rem;
  overflow: hidden;
  background: var(--control-bg);
}

.catalog {
  grid-template-rows: auto minmax(0, 1fr);
}

.catalog-controls,
.ticket-header {
  padding: .5rem 1rem;
  background: var(--el-color-primary-light-9);
}

.ticket-total {
  padding: .5rem 1rem;
  border-top: 0.1rem solid var(--control-border);
  box-shadow: 0 8px 70px rgba(0, 0, 0, 0.09);
  background: var(--el-color-primary-light-9);
}


.ticket-total dl {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: .1rem .4rem;
  margin: 0;
}

.ticket-total dd {
  margin: 0;
  text-align: end;
}

.catalog-controls {
  display: grid;
  gap: .4rem;
}

.category-list {
  margin-block-start: .35rem;
  padding-block-end: .15rem;
  overflow-x: auto;
}

.category-list .el-radio-group {
  width: max-content;
  flex-wrap: nowrap;
}

.catalog-scroll,
.ticket-scroll {
  overflow: auto;
  min-height: 0;
  padding: .1rem .1rem 1rem 0.5rem;
  scrollbar-gutter: stable;
  overscroll-behavior: contain;
}

.products {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 9rem), 1fr));
  gap: .6rem;
}

.ticket {
  grid-template-rows: auto minmax(0, 1fr) auto;
}

.pos-toolbar-actions,
.ticket-header,
.ticket-header-actions,
.line-top,
.line-buttons,
.actions,
.saved {
  display: flex;
  align-items: center;
  gap: .4rem;
  flex-wrap: wrap;
}

.ticket-header,
.line-top {
  justify-content: space-between;
}

.pos-toolbar-actions>.el-button,
.ticket-header-actions>.el-button,
.line-buttons>.el-button,
.actions>.el-button,
.saved>.el-button {
  margin-inline-start: 0;
}

.ticket-header-actions {
  gap: .75rem;
}

.cart-badge {
  display: flex;
}

.ticket-panels {
  border-block: 0;
  margin-top: 1px;
}

.ticket-panels :deep(.el-collapse-item__header) {
  margin-top: 5px;
  min-height: 44px;
  padding: 0 10px;
  font-size: 15px;
  font-weight: 750;
  color: var(--el-text-color-primary);
  background: var(--el-color-primary-light-9);
  border-top-right-radius: 8px;
  border-top-left-radius: 8px;
  line-height: 1.3;
}

.ticket-panels :deep(.el-collapse-item__header.is-active) {
  color: var(--el-color-primary-dark-2);
}

.ticket-panels :deep(.el-collapse-item__arrow) {
  font-size: 16px;
  font-weight: 800;
  color: var(--el-color-primary);
}

.ticket-panels :deep(.el-collapse-item__wrap) {
  border-bottom: 0;
}

.ticket-panels :deep(.el-collapse-item__content) {
  padding: 8px 10px 12px;
  font-size: 13px;
  font-weight: 400;
  color: var(--el-text-color-primary);
  background: var(--el-color-primary-light-9);
  border-bottom-right-radius: 8px;
  border-bottom-left-radius: 8px;
}


.line {
  border-block-start: 1px solid var(--control-border);
  padding-block: .65rem;
}

.line-buttons output {
  min-width: 1.5rem;
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.details-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;

  &:has(> :nth-child(3)) {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .el-form-item {
    min-width: 0;
    margin-bottom: 0;
  }

  .el-select,
  .el-input {
    width: 100%;
  }
}

.order-type-field {
  grid-column: 1 / -1;
}

.table-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
}

.table-option small {
  color: var(--el-text-color-secondary);
}

.details-save {
  display: flex;
  justify-content: center;
}

.details-save:not(:empty),
.line-options {
  margin-top: .65rem;
}

.allergy-choices,
.modifier-group {
  display: flex;
  flex-wrap: wrap;
  column-gap: .75rem;
}

.allergy-choices>.el-checkbox,
.modifier-group>.el-checkbox {
  margin: 0;
}

.modifier-group {
  min-width: 0;
  border: 0;
  padding: 0;
}

.saved-lines,
.kitchen-round ul {
  display: grid;
  gap: .35rem;
  list-style: none;
  padding: 0;
  margin: 0;
}

.saved-line {
  display: grid;
  gap: .15rem;
  padding: .3rem .65rem;
  border: 1px solid var(--el-border-color-light);
  border-radius: 1rem;
  background: var(--el-fill-color-lighter);
  line-height: 1.3;
  overflow-wrap: anywhere;
}

.saved-line-main,
.saved-line-details {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: .2rem .45rem;
}

.saved-line-name {
  flex: 1 1 7rem;
  min-width: 0;
  color: var(--el-text-color-primary);
  font-weight: 600;
}

.saved-line-price {
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.saved-line-price small,
.saved-line-details,
.kitchen-round li>span:first-child>span {
  color: var(--el-text-color-secondary);
}

.saved-line-details,
.saved-line-cancellation {
  font-size: var(--el-font-size-extra-small);
}

.saved-line-details span+span::before {
  content: '·';
  margin-inline-end: .25rem;
}

.saved-line-cancellation {
  color: var(--el-color-danger);
}

.kitchen-rounds {
  display: grid;
  justify-items: start;
  gap: .7rem;
}

.kitchen-round {
  width: 100%;
  min-width: 0;
  padding: .45rem .65rem;
  border: 1px solid var(--el-border-color-light);
  border-radius: var(--el-border-radius-base);
}

.kitchen-round h3 {
  font-size: var(--el-font-size-base);
  font-weight: 600;
  margin-block-end: .25rem;
}

.kitchen-round li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: .45rem;
}

.kitchen-round li>span:first-child {
  display: grid;
  min-width: 0;
  overflow-wrap: anywhere;
  line-height: 1.3;
}


.feedback {
  min-height: 1.35em;
  color: var(--el-text-color-secondary);
  margin-block: .2rem;
}

.feedback [role="alert"] {
  color: var(--el-color-danger);
}


.mobile-summary,
.mobile-close {
  display: none;
}

.saved {
  padding: .4rem;
}

@media (max-width: 760px) {
  .pos {
    padding-bottom: 4rem;
  }

  .pos-grid {
    grid-template-columns: minmax(0, 1fr);
    height: max(23rem, calc(100dvh - 15rem));
  }

  .ticket {
    display: none;
  }

  .ticket.mobile-open {
    display: grid;
    position: fixed;
    z-index: 1050;
    inset: auto 0 0;
    height: min(75dvh, 40rem);
  }

  .mobile-summary {
    display: inline-flex;
    position: fixed;
    z-index: 1040;
    inset: auto .75rem .75rem;
  }

  .mobile-close {
    display: inline-flex;
  }
}
</style>
