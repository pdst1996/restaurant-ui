<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { ElMessage } from 'element-plus'
import { itemPath, operations, type Balance } from '@/api/operations'
import { posApi, type OrderType, type PosLine } from '@/api/pos'
import { kitchenApi } from '@/api/kitchen'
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
import { Select, ShoppingCart } from '@element-plus/icons-vue'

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
const newDraft = (): Draft => ({ ...blankDetails(), id: crypto.randomUUID(), lines: [] })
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
const search = ref('')
const categoryId = ref<number>(0)
const saving = ref(false)
const failure = ref('')
const saved = ref<OrderResponse>()
const reopenReason = ref('')
const editor = useQuery(() => targetId.value != null ? posApi.editor(targetId.value) : Promise.resolve(undefined))
const targetOrder = computed(() => editor.error.value ? undefined : editor.value.value?.order)
const existingItems = computed(() => targetOrder.value?.items ?? [])
const tickets = computed(() => editor.value.value?.tickets ?? [])
const ticketById = computed(() => new Map(tickets.value.map(ticket => [ticket.id, ticket])))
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
})
const itemById = computed(() => new Map(catalog.value.value?.items.map((item) => [item.id, item])))
const name = (item?: ItemResponse) => text(item?.displayName, item?.sku ?? '—')
const available = (item: ItemResponse) => Boolean(item.available && item.id && item.sizes?.some((s) => s.id))
const filtered = computed(() => {
  const query = search.value.trim().toLocaleLowerCase()
  return (catalog.value.value?.items ?? []).filter((item) =>
    (categoryId.value == 0 || item.categoryId === categoryId.value) &&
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

function getItemQuantityInOrder(itemId: number): string | number {
  return quantities.value.get(itemId ?? 0) || '';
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
      <RouterLink v-if="targetOrder && auth.can('orders:serve')" class="el-button"
        :to="{ name: 'order-tickets', params: { id: targetId } }">{{ t('kitchen.orderTickets') }}</RouterLink>
      <button v-if="targetId != null" type="button" :disabled="saving || editor.loading.value" @click="editor.load()">{{
        t('ops.refresh') }}</button>
    </header>
    <p v-if="editor.error.value" role="alert">{{ errorText(editor.error.value) }}</p>
    <p v-else-if="editor.loading.value && !targetOrder" role="status">{{ t('pos.loadingOrder') }}</p>
    <div v-if="saved" class="saved" role="status">
      <span>{{ t('pos.savedOrder', { folio: saved.orderNumber }) }}</span>
      <RouterLink v-if="targetId == null && saved.id && auth.can('orders:view') && auth.can('orders:edit')"
        class="el-button" :to="{ name: 'order-edit', params: { id: saved.id } }">{{ t('ops.edit') }}</RouterLink>
      <RouterLink v-if="saved.id && auth.can('discounts:apply')" class="el-button"
        :to="{ name: 'discounts', params: { id: saved.id } }">{{ t('discount.title') }}</RouterLink>
      <RouterLink v-if="saved.id && auth.can('payments:view')" class="el-button"
        :to="{ name: 'checkout', params: { id: saved.id } }">{{ t(saved.status === 'SERVED' ? 'ops.checkout' :
          'pos.viewCheckout') }}</RouterLink>
      <button type="button" @click="saved = undefined">{{ t('pos.dismiss') }}</button>
    </div>
    <div class="pos-grid" :aria-busy="saving">
      <article class="catalog">
        <div class="catalog-controls">
          <Search v-model="search" id="item-search" />
          <div class="category-list" :aria-label="t('pos.catalog')">
            <el-radio-group v-model="categoryId" size="large" fill="#409eff">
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
              <el-card v-for="item in filtered" :key="item.id" class="item-card"
                :disabled="saving || !available(item) || !targetAllowed" shadow="hover">
                <div class="item-image-container">
                  <el-image :src="Utils.getItemImage(item)" fit="cover" class="item-image">
                    <template #error>
                      <img :src="FALLBACK_IMG" :alt="Utils.getNlsMessageString(item.displayName, '')"
                        class="fallback-image" />
                    </template>
                  </el-image>

                  <Transition name="badge-pop">
                    <div v-if="getItemQuantityInOrder(item.id) > 0" class="item-counter">
                      {{ getItemQuantityInOrder(item.id) }}
                    </div>
                  </Transition>
                </div>

                <div class="item-information">
                  <div class="item-title" :title="Utils.getNlsMessageString(item.displayName, '')">
                    {{ Utils.getNlsMessageString(item.displayName, '') }}
                  </div>
                  <div class="item-description">
                    {{ item.description || ' ' }}
                  </div>
                </div>

                <div class="item-footer">
                  <div class="item-price">
                    <span class="currency-symbol">$</span>
                    {{ Utils.getItemPrice(item) }}
                  </div>

                  <!-- <el-button v-if="item.id !== undefined" circle class="remove-item-button"
                    :aria-label="t('orders.create.removeProduct')" :disabled="false" @click.stop="">
                    <span class="minus-icon">-</span>
                  </el-button> -->

                  <el-button circle class="add-item-button" :aria-label="t('orders.create.addProduct')"
                    :disabled="false" @click.stop="add(item)">
                    <span class="plus-icon">+</span>
                  </el-button>
                </div>
              </el-card>

            </div>
          </OperationState>
        </div>
      </article>

      <article id="pos-ticket" class="ticket" :class="{ 'mobile-open': mobileTicket }">
        <div class="ticket-header">
          <h2>{{ t('pos.ticket') }}</h2>
          <el-tag type="success">
            <p v-if="targetOrder?.status">{{ t('ops.status.' + targetOrder.status) }}</p>
          </el-tag>
          <el-badge :value="ticketCount" class="item" style="margin-top: 10px">
            <el-icon style="font-size: 2em">
              <ShoppingCart />
            </el-icon>
          </el-badge>
          <button class="mobile-close" type="button" @click="mobileTicket = false">{{ t('pos.closeTicket') }}</button>
        </div>
        <div class="ticket-scroll">
          <el-collapse style="width: 100%;" expand-icon-position="left" :v-model="'1'">
            <el-collapse-item title="Detalles de la orden" name="1" collapsed="true">
              <el-form v-if="targetId == null || targetOrder" class="details"
                :disabled="saving || (targetId != null && !editable)" label-position="left" label-width="auto">

                <el-row>
                  <el-col :span="13">
                    <label class="field-label">
                      {{ t('pos.type') }}
                    </label>
                    <el-radio-group v-model="details.type" class="type-radio-group">
                      <el-radio-button v-for="type in detailTypes" :key="type" :value="type" border>
                        {{ t('settings.options.' + type) }}
                      </el-radio-button>
                    </el-radio-group>
                  </el-col>
                  <el-col :span="1"></el-col>
                  <el-col :span="10">
                    <label class="field-label">
                      {{ t('pos.waiter') }}
                    </label>
                    <el-select v-model="details.waiterId" :disabled="!auth.can('orders:assign')" style="width: 100%">
                      <el-option v-for="waiter in waiters" :key="waiter.id" :value="waiter.id" :label="waiter.name" />
                    </el-select>
                  </el-col>
                </el-row>
                <el-row style="margin-top: 10px;">
                  <el-col :span="10" v-if="details.type === 'TABLE' && store.format?.tablesEnabled !== false">
                    <label class="field-label">
                      {{ t('pos.table') }}
                    </label>
                    <p v-if="unavailableTable" role="alert">{{ t('errorCodes.TABLE_UNAVAILABLE') }}</p>
                    <el-select v-model="details.tableId" style="width: 100%" :placeholder="t('tables.freeTables')">
                      <el-option v-for="seat in tables" :key="seat.id" :value="seat.id" :label="seat.tableName">
                        <span style="float: left">{{ seat.tableName }}</span>
                        <span style="
                              float: right;
                              color: var(--el-text-color-secondary);
                              font-size: 13px;
                            ">
                          {{ seat.floor?.name }}
                        </span></el-option>
                      <template #append>
                        <el-button type="primary">Primary</el-button>
                      </template>
                    </el-select>
                  </el-col>
                  <el-col :span="1"></el-col>
                  <el-col :span="13">
                    <label class="field-label">
                      {{ t('pos.customer') }}
                    </label>
                    <el-input v-model="details.customer" :required="store.format?.requireCustomer" maxlength="255" />
                  </el-col>
                </el-row>
                <el-row style="margin-top: 10px;">
                  <el-collapse style="width: 100%;" expand-icon-position="left">
                    <el-collapse-item :title="t('ops.allergies')" name="1">
                      <summary>{{ t('ops.allergies') }}</summary>
                      <p v-if="allergyOptions.error.value" role="alert">{{ errorText(allergyOptions.error.value) }}</p>
                      <label v-for="allergy in allergies" :key="allergy.id" class="allergy-choice">
                        <input v-model="details.allergyIds" type="checkbox" :value="allergy.id" />
                        {{ text(allergy.displayName, allergy.name ?? allergy.allergyKey) }}
                      </label>
                      <label>{{ t('orders.create.fields.otherAllergies') }}<input v-model="details.otherAllergies"
                          maxlength="255" /></label>
                    </el-collapse-item>
                    <el-collapse-item :title="t('pos.orderNotes')" name="2">
                      <el-input type="textarea" rows="4" v-model="details.notes" maxlength="255" />
                    </el-collapse-item>
                  </el-collapse>
                </el-row>

                <el-row style="margin-top: 10px;">
                  <el-col :span="24" style="display: flex; justify-content: center;">
                    <el-button style="margin-top: 5px;" v-if="editable" type="primary" round
                      :disabled="!validDetails || !detailsDirty" @click="updateDetails">
                      <el-icon><Select /></el-icon>&nbsp;
                      {{
                        t('pos.saveDetails') }}</el-button>
                  </el-col>
                </el-row>

              </el-form>
            </el-collapse-item>
          </el-collapse>
          <el-collapse style="width: 100%;" expand-icon-position="left" :v-model="'1'">
            <el-collapse-item :title="t('pos.savedItems')" name="1" collapsed="true">
              <section v-if="targetOrder" class="existing-ticket">

                <article v-for="line in existingItems" :key="line.id" class="line saved-line">
                  <div class="line-top">
                    <strong>{{ line.quantity }} × {{ name(line.item) }}</strong>
                    <span>{{ money(line.unitPrice, targetOrder.currency, targetOrder.decimals) }} {{ t('pos.perUnit')
                      }}</span>
                  </div>
                  <p v-if="line.size">{{ text(line.size.displayName, line.size.sizeKey) }}</p>
                  <p v-for="attribute in line.attributes" :key="attribute.id">{{ text(attribute.displayName,
                    attribute.attributeKey) }}</p>
                  <p v-for="modifier in line.modifiers" :key="modifier.group + ':' + modifier.option">{{
                    text(modifier.name,
                      modifier.option) }}</p>
                  <p v-if="line.notes">{{ line.notes }}</p>
                  <p v-if="line.cancellationReason">{{ t('kitchen.cancelledLine', { reason: line.cancellationReason })
                    }}
                  </p>
                  <p v-else-if="line.kitchenTicketId != null && ticketById.get(line.kitchenTicketId)">
                    {{ t('kitchen.status.' + ticketById.get(line.kitchenTicketId)?.status) }}
                  </p>
                  <p v-else>{{ t('pos.notDispatched') }}</p>
                </article>
                <h3 v-if="tickets.length">{{ t('kitchen.orderTickets') }}</h3>
                <ul v-if="tickets.length">
                  <li v-for="ticket in tickets" :key="ticket.id">{{ ticket.folio }} · {{ t('kitchen.status.' +
                    ticket.status) }}</li>
                </ul>
              </section>
            </el-collapse-item>
          </el-collapse>
          <el-collapse style="width: 100%;" expand-icon-position="left" :v-model="'1'"
            v-if="targetId != null && draft.lines.length">
            <el-collapse-item :title="t('pos.pendingItems')" name="1" collapsed="true">
              <fieldset v-if="reopening && targetAllowed" class="details" :disabled="saving">
                <legend>{{ t('kitchen.reopen') }}</legend>
                <label>{{ t('ops.reason') }}<input v-model="reopenReason" maxlength="255" required /></label>
              </fieldset>
              <p v-if="targetOrder && !targetAllowed" role="status">{{ t('kitchen.addUnavailable') }}</p>
              <p v-else-if="!draft.lines.length && (targetId == null || targetOrder)">{{ t('pos.empty') }}</p>
              <article v-for="line in draft.lines" :key="line.key" class="">
                <div class="line-top">
                  <strong>{{ name(itemById.get(line.itemId)) }}</strong>
                  <button type="button" :aria-label="t('pos.removeItem', { item: name(itemById.get(line.itemId)) })"
                    :disabled="saving" @click="remove(line)">×</button>
                </div>
                <div class="line-buttons">
                  <button type="button" :aria-label="t('pos.less')" :disabled="saving || line.quantity <= 1"
                    @click="line.quantity--">−</button>
                  <output :aria-label="t('pos.quantity')">{{ line.quantity }}</output>
                  <button type="button" :aria-label="t('pos.more')" :disabled="saving || line.quantity >= 999"
                    @click="line.quantity++">+</button>
                  <button type="button" :aria-expanded="expandedLines.has(line.key)" @click="expandedLines.has(line.key)
                    ? expandedLines.delete(line.key) : expandedLines.add(line.key)">{{ t('pos.options') }}</button>
                </div>
                <fieldset v-if="expandedLines.has(line.key)" class="options" :disabled="saving">
                  <legend>{{ t('pos.options') }}</legend>
                  <label>{{ t('pos.size') }}
                    <select v-model="line.sizeId">
                      <option v-for="size in itemById.get(line.itemId)?.sizes" :key="size.id" :value="size.id">{{
                        text(size.displayName, size.sizeKey) }}</option>
                    </select>
                  </label>
                  <label>{{ t('pos.lineNotes') }}<input v-model="line.notes" maxlength="255" /></label>
                  <fieldset v-for="group in itemById.get(line.itemId)?.modifierGroups" :key="group.code">
                    <legend>{{ text(group.name, group.code) }}</legend>
                    <label v-for="option in group.options" :key="option.code" class="choice">
                      <input type="checkbox"
                        :checked="line.modifiers.some((m) => m.group === group.code && m.option === option.code)"
                        @change="choose(line, group.code, option.code, group.multiple === true)" />
                      {{ text(option.name, option.code) }} <span v-if="option.extra">+{{ money(option.extra) }}</span>
                    </label>
                  </fieldset>
                </fieldset>
              </article>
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
            <button v-if="quoteError" type="button" :disabled="saving" @click="scheduleQuote">{{ t('pos.requote')
            }}</button>
            <button v-if="targetId == null || targetAllowed" type="button" :disabled="!valid" @click="save(false)">{{
              t(targetId
                != null ? (reopening ? 'kitchen.confirmReopen' : 'kitchen.addItems') : store.format?.autoKitchen ?
                'pos.saveAndSend'
                : 'ops.save') }}</button>
            <button v-if="targetId == null && canSend && !store.format?.autoKitchen" class="primary" type="button"
              :disabled="!valid" @click="save(true)">{{ t('pos.send') }}</button>
            <button v-if="canDispatch" class="primary" type="button" :disabled="saving || detailsDirty"
              @click="dispatch">{{
                t('pos.send') }}</button>
            <button v-if="targetId == null || dirty" type="button" :disabled="saving || !dirty" @click="discard">{{
              t('pos.discard') }}</button>
          </div>
        </footer>
      </article>
    </div>
    <button class="mobile-summary primary" type="button" aria-controls="pos-ticket" :aria-expanded="mobileTicket"
      @click="mobileTicket = !mobileTicket">{{ t('pos.ticket') }} · {{ ticketCount }} · {{ quoteMoney(totals?.total)
      }}</button>
  </section>
</template>

<style scoped>
/* ==============================
   ITEMS GRID
================================ */

.items-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 16px;
  padding: 8px 4px 16px;
}

/* ==============================
   PRODUCT CARD
================================ */

.item-card {
  width: 100%;
  min-width: 0;
  border-radius: 14px;
  border: 1px solid #eeeeee;
  background: #ffffff;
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
  background: #f7f7f7;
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
  DETAILS PRODUCT IMAGE
================================ */

.details-item-image-container {
  position: relative;
  width: 150px;
  height: 150px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #f7f7f7;
  border-radius: 14px;
  overflow: hidden;
}

.details-item-image {
  width: 100%;
  height: 100%;
  display: block;
  border-radius: inherit;
  overflow: hidden;
}

.details-item-image :deep(.el-image__inner) {
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: inherit;
}

.details-item-name {
  font-size: 18px;
  padding-right: 20px;
  font-weight: 400;
  line-height: 1.3;
  min-height: 13px;
}

.details-item-description {
  color: #999999;
  font-size: 13px;
  padding-right: 20px;
  font-weight: 400;
  line-height: 1.3;
  min-height: 13px;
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
  background: #409eff;
  color: white;
  border: 2px solid white;
  border-radius: 50%;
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
  color: #292929;
  font-size: 13px;
  font-weight: 700;
  line-height: 1.3;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.item-description {
  color: #999999;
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
  color: #292929;
  font-size: 14px;
  font-weight: 600;
}

.currency-symbol {
  color: #ef774f;
  font-weight: 700;
}

.order-total {
  color: #292929;
  font-size: 24px;
  margin-top: 4px;
  width: 100%;
  text-align: right;
  position: relative;
  font-weight: 600;
}

/* ==============================
   ADD / REMOVE BUTTONS
================================ */

.add-item-button {
  width: 32px;
  height: 32px;
  padding: 0;
  margin-left: 5px;
  border: none !important;
  background: #f58245 !important;
  color: #ffffff !important;
  box-shadow: 0 2px 5px rgba(245, 130, 69, 0.25);
  transition:
    transform 0.2s ease,
    background 0.2s ease;
}

.add-item-button:hover {
  background: #e86b30 !important;
  transform: scale(1.1);
}

.add-item-button:active {
  transform: scale(0.9);
}

.plus-icon {
  font-family: 'Nunito', sans-serif;
  font-size: 24px;
  font-weight: 900;
  line-height: 1;
}

.remove-item-button {
  width: 26px;
  height: 26px;
  margin-left: 5px;
  padding: 0;
  border: none !important;
  background: #ff2121 !important;
  color: #ffffff !important;
  box-shadow: 0 2px 5px rgba(255, 33, 33, 0.25);
  transition:
    transform 0.2s ease,
    background 0.2s ease;
}

.remove-item-button:hover {
  background: #d91414 !important;
  transform: scale(1.1);
}

.remove-item-button:active {
  transform: scale(0.9);
}

.minus-icon {
  font-family: 'Nunito', sans-serif;
  font-size: 20px;
  font-weight: 900;
  line-height: 1;
}


.field-label {
  display: block;
  margin-bottom: 5px;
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
  margin-top: 10px
}

.category-list button {
  white-space: nowrap;
}

.catalog-scroll,
.ticket-scroll {
  overflow: auto;
  min-height: 0;
  padding: .2rem 1rem;
  scrollbar-gutter: stable;
  overscroll-behavior: contain;
}

.products {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 9rem), 1fr));
  gap: .6rem;
}

.product {
  min-height: 7.3rem;
  height: 100%;
  text-align: start;
  display: grid;
  gap: .25rem;
  align-content: space-between;
  overflow-wrap: anywhere;
}

.product strong {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.count {
  min-height: 1.25em;
  color: var(--el-text-color-secondary);
}

.ticket {
  grid-template-rows: auto minmax(0, 1fr) auto;
}

.ticket-header,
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

.line {
  border-block-start: 1px solid var(--control-border);
  padding-block: .65rem;
}

.line-buttons output {
  min-width: 2rem;
  text-align: center;
}

.details,
.options {
  min-width: 0;
  border: 0;
  padding: 0;
  margin-block: .4rem;
}

.table-picks {
  display: flex;
  flex-wrap: wrap;
  gap: .4rem;
}

.details label,
.options label {
  display: flex;
  flex-direction: column;
}

.order-allergies summary {
  cursor: pointer;
  padding-block: .55rem;
}

.details .allergy-choice {
  flex-direction: row;
  align-items: center;
  min-height: 44px;
}

.existing-ticket h3,
.saved-line p {
  margin: .35rem 0;
}

.existing-ticket {
  overflow-wrap: anywhere;
}

.options .choice {
  flex-direction: row;
  align-items: center;
  min-height: 44px;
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
    display: block;
    position: fixed;
    z-index: 1040;
    inset: auto .75rem .75rem;
  }

  .mobile-close {
    display: inline-block;
  }
}
</style>
