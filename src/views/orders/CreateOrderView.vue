<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage, ElNotification } from 'element-plus'
import { useI18n } from 'vue-i18n'
import { Bell, Notebook, Plus, CloseBold } from '@element-plus/icons-vue'
import type { AllergyResponse, FloorResponse, OrderItemResponse, OrderResponse, TableResponse } from '@/api/types'
import Utils from '@/common/Utils'
import APICallsProvider from '@/common/APICallsProvider'
import Check from '@/components/Check.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import RestaurantCheckbox from '@/components/RestaurantCheckbox.vue'
import { useAuth } from '@/composables/useAuth'
import { formatMoney, useStoreSettings } from '@/composables/useStoreSettings'
import CreateOrderItemView from './CreateOrderItemView.vue'
import ManageFloorplanView from '../floor/ManageFloorplanView.vue'

const { user, can } = useAuth()
const { t, locale } = useI18n()
const store = useStoreSettings()
const money = (amount: number) => formatMoney(amount, locale.value, store.format?.regional,
  currentOrder.value?.currency, currentOrder.value?.decimals)

const props = defineProps<{ orderToModify?: OrderResponse }>()
const emit = defineEmits<{
  created: [order: OrderResponse]
  submitted: [order: OrderResponse]
  loading: [value: boolean]
}>()

const isCreateOrderDialogOpen = defineModel<boolean>({ default: false })

// "Otra" solo existe en el selector; nunca se envía como ID al backend.
const OTHER_ALLERGY_ID = 11111111
const currentOrder = ref<OrderResponse | null>(null)
const draftOrders = ref<OrderResponse[]>([])
const availableTables = ref<TableResponse[]>([])
const availableAllergies = ref<AllergyResponse[]>([])
const checkedWaiterId = ref<number | null>(null)
const hasOtherAllergy = ref(false)
const isEditingOrder = ref(false)

const isProcessingOrder = ref(false)
const isUpdatingItems = ref(false)
const isItemSyncPending = ref(false)
const isDraftDialogOpen = ref(false)
const isProductDialogOpen = ref(false)
const isOrderSummaryDialogOpen = ref(false)
const isCancelOrderDialogVisible = ref(false)
const isFloorplanVisible = ref(false)
const orderToCancel = ref<OrderResponse | null>(null)
const cancelReason = ref('')
const orderItemsView = ref<InstanceType<typeof CreateOrderItemView> | null>(null)

// Descarta respuestas de un flujo anterior si se cierra y vuelve a abrir.
let flowVersion = 0

const isLoading = computed(() => isProcessingOrder.value || isUpdatingItems.value)
const isOrderBusy = computed(() => isLoading.value || isItemSyncPending.value)
const isDraftOrder = computed(() => currentOrder.value?.status === 'DRAFT')
const orderTitle = computed(() =>
  isEditingOrder.value
    ? t('orders.create.titleModify', {
        orderNumber: currentOrder.value?.orderNumber || currentOrder.value?.id,
      })
    : t('orders.create.titleCreate'),
)
const isOrderFormOpen = computed({
  get: () => isCreateOrderDialogOpen.value && currentOrder.value !== null,
  set: (open: boolean) => {
    if (!open && !isOrderBusy.value) isCreateOrderDialogOpen.value = false
  },
})

// Los selectores adaptan IDs a la misma orden, sin mantener un OrderRequest paralelo.
const selectedTableId = computed({
  get: () => currentOrder.value?.table?.id,
  set: (tableId: number | undefined) => {
    if (currentOrder.value) {
      currentOrder.value.table = availableTables.value.find((table) => table.id === tableId)
    }
  },
})

const floors = computed<Record<number, FloorWithTables>>(() => {
  return availableTables.value.reduce<Record<number, FloorWithTables>>((acc, table) => {
    const floor = table.floor;

    if (!floor || floor.id === undefined) return acc;

    let currentFloor = acc[floor.id];

    if (!currentFloor) {
      currentFloor = {
        ...floor,
        tables: []
      };

      acc[floor.id] = currentFloor;
    }

    currentFloor.tables.push(table);

    return acc;
  }, {});
});

interface FloorWithTables extends FloorResponse {
  tables: TableResponse[];
}

const selectedAllergyIds = computed({
  get: () => [
    ...(currentOrder.value?.allergies ?? []).flatMap((allergy) =>
      allergy.id === undefined ? [] : [allergy.id],
    ),
    ...(hasOtherAllergy.value ? [OTHER_ALLERGY_ID] : []),
  ],
  set: (allergyIds: number[]) => {
    const order = currentOrder.value
    if (!order) return
    hasOtherAllergy.value = allergyIds.includes(OTHER_ALLERGY_ID)
    const allergies = [...availableAllergies.value, ...(order.allergies ?? [])]
    order.allergies = allergyIds
      .filter((id) => id !== OTHER_ALLERGY_ID)
      .flatMap((id) => {
        const allergy = allergies.find((allergy) => allergy.id === id)
        return allergy ? [allergy] : []
      })
    if (!hasOtherAllergy.value) order.otherAllergies = ''
  },
})

const hasAllergy = computed(() => selectedAllergyIds.value.length > 0)
const allergyNames = computed(() => [
  ...(currentOrder.value?.allergies ?? []).map(getAllergenDisplayName),
  ...(hasOtherAllergy.value ? [t('common.other')] : []),
])
const isConfirmOrderDisabled = computed(
  () =>
    isOrderBusy.value ||
    (isDraftOrder.value && !can('orders:update_status')) ||
    !currentOrder.value?.status ||
    !currentOrder.value.items?.some((item) => (item.quantity ?? 0) > 0) ||
    !currentOrder.value.customer?.trim() ||
    (!currentOrder.value.table?.id && !currentOrder.value.togo),
)
const isSaveDraftDisabled = computed(() => isOrderBusy.value || !isDraftOrder.value)
const submitLabel = computed(() => {
  if (!isDraftOrder.value) return t('orders.create.submitNewChanges')
  return t(isEditingOrder.value ? 'orders.create.confirmSubmit' : 'orders.create.submit')
})

watch(isLoading, (loading) => emit('loading', loading), { flush: 'sync' })

watch(
  isCreateOrderDialogOpen,
  (open) => {
    const version = ++flowVersion
    resetOrderState()
    if (open) void startOrderFlow(version)
  },
  { immediate: true },
)

watch(
  () => user.value?.id,
  () => {
    if (isCreateOrderDialogOpen.value) isCreateOrderDialogOpen.value = false
  },
)

function isActiveFlow(version: number, waiterId: number): boolean {
  return version === flowVersion && isCreateOrderDialogOpen.value && user.value?.id === waiterId
}

async function startOrderFlow(version: number): Promise<void> {
  const waiterId = user.value?.id
  if (!waiterId) {
    ElMessage.error(t('orders.create.messages.waiterRequired'))
    isCreateOrderDialogOpen.value = false
    return
  }

  checkedWaiterId.value = waiterId
  isProcessingOrder.value = true
  try {
    const orderToModify = props.orderToModify
    if (orderToModify) {
      if (!orderToModify.id) throw new Error('Could not identify order to edit')
      const orders = await APICallsProvider.getOrders({ id: orderToModify.id })
      if (!isActiveFlow(version, waiterId)) return
      const order = orders?.find((order) => order.id === orderToModify.id)
      if (!order) throw new Error('Could not load order to edit')
      openOrder(order, waiterId, version, true)
      return
    }

    const orders = await APICallsProvider.getOrders({ status: 'DRAFT', waiterId })
    if (!isActiveFlow(version, waiterId)) return
    if (!orders) throw new Error('Could not load draft orders')

    draftOrders.value = orders
    if (orders.length) isDraftDialogOpen.value = true
    else await saveNewDraft(waiterId, version)
  } catch (error) {
    console.error('Could not start order:', error)
    if (isActiveFlow(version, waiterId)) {
      ElMessage.error(t('errors.apiError'))
      isCreateOrderDialogOpen.value = false
    }
  } finally {
    if (version === flowVersion) isProcessingOrder.value = false
  }
}

async function saveNewDraft(waiterId: number, version: number): Promise<void> {
  const order = await APICallsProvider.saveOrder({
    orderNumber: crypto.randomUUID(),
    waiterId,
    customer: '',
    status: 'DRAFT',
  })
  if (!order) throw new Error('Could not create draft order')

  emit('created', order)
  if (isActiveFlow(version, waiterId)) openOrder(order, waiterId, version)
}

async function createNewOrder(): Promise<void> {
  const waiterId = checkedWaiterId.value
  if (isOrderBusy.value || !waiterId || !isActiveFlow(flowVersion, waiterId)) return

  const version = flowVersion
  isProcessingOrder.value = true
  try {
    await saveNewDraft(waiterId, version)
  } catch (error) {
    console.error('Could not create draft order:', error)
    if (isActiveFlow(version, waiterId)) ElMessage.error(t('errors.apiError'))
  } finally {
    if (version === flowVersion) isProcessingOrder.value = false
  }
}

async function resumeDraft(draft: OrderResponse): Promise<void> {
  const waiterId = checkedWaiterId.value
  if (isOrderBusy.value || !waiterId || !draft.id || !isActiveFlow(flowVersion, waiterId)) return

  const version = flowVersion
  isProcessingOrder.value = true
  try {
    const orders = await APICallsProvider.getOrders({ id: draft.id, waiterId, status: 'DRAFT' })
    if (!isActiveFlow(version, waiterId)) return
    const order = orders?.find((order) => order.id === draft.id)
    if (!order) throw new Error('Draft order is no longer available')
    openOrder(order, waiterId, version, true)
  } catch (error) {
    console.error('Could not resume draft order:', error)
    if (isActiveFlow(version, waiterId)) ElMessage.error(t('errors.apiError'))
  } finally {
    if (version === flowVersion) isProcessingOrder.value = false
  }
}

function cancelOrder(order: OrderResponse): void {
  if (isOrderBusy.value || !can('orders:cancel')) return
  orderToCancel.value = order
  cancelReason.value = ''
  isCancelOrderDialogVisible.value = true
}

async function confirmCancelOrder(): Promise<void> {
  const waiterId = checkedWaiterId.value
  const order = orderToCancel.value
  if (isOrderBusy.value || !waiterId || !order?.id || !cancelReason.value.trim() || !isActiveFlow(flowVersion, waiterId)) return

  const version = flowVersion
  isProcessingOrder.value = true
  try {
    const cancelledOrder = await APICallsProvider.cancelOrder(order.id, cancelReason.value.trim())
    if (!cancelledOrder) throw new Error('Could not cancel draft order')
    const orders = await APICallsProvider.getOrders({ status: 'DRAFT', waiterId })
    if (!isActiveFlow(version, waiterId)) return
    if (!orders) throw new Error('Could not refresh draft orders')
    draftOrders.value = orders
    ElMessage.success(t('orders.create.messages.orderCancelled'))
    isCancelOrderDialogVisible.value = false
    orderToCancel.value = null
  } catch (error) {
    console.error('Could not cancel draft order:', error)
    if (isActiveFlow(version, waiterId)) ElMessage.error(t('errors.apiError'))
  } finally {
    if (version === flowVersion) isProcessingOrder.value = false
  }
}

function openOrder(order: OrderResponse, waiterId: number, version: number, editing = false): void {
  isEditingOrder.value = editing
  currentOrder.value = { ...order, user: order.user ?? { id: waiterId } }
  hasOtherAllergy.value = Boolean(order.otherAllergies)
  isDraftDialogOpen.value = false
  void fetchOrderDependencies(waiterId, version)
}

function cancelDraftSelection(): void {
  if (!isOrderBusy.value) isCreateOrderDialogOpen.value = false
}

function handleDraftDialogUpdate(open: boolean): void {
  if (!open && isDraftDialogOpen.value) cancelDraftSelection()
}

async function fetchOrderDependencies(waiterId: number, version: number): Promise<void> {
  try {
    const [tables, allergies] = await Promise.all([
      APICallsProvider.getTables({}),
      APICallsProvider.getAllergies({}),
    ])
    if (!isActiveFlow(version, waiterId)) return
    if (!tables || !allergies) throw new Error('Could not load order options')
    availableTables.value = tables
    availableAllergies.value = allergies
  } catch (error) {
    console.error('Could not load order options:', error)
    if (isActiveFlow(version, waiterId)) ElMessage.error(t('errors.apiError'))
  }
}

function getAllergenDisplayName(allergy: AllergyResponse): string {
  return Utils.getNlsMessageString(allergy.displayName, allergy.allergyKey ?? '')
}

function openOrderSummary(): void {
  if (!isConfirmOrderDisabled.value) isOrderSummaryDialogOpen.value = true
}

async function saveCurrentOrder(submit: boolean): Promise<void> {
  const order = currentOrder.value
  const waiterId = checkedWaiterId.value
  if (!order || !waiterId || isOrderBusy.value || !isActiveFlow(flowVersion, waiterId)) return
  if (submit ? isConfirmOrderDisabled.value : isSaveDraftDisabled.value) return

  const version = flowVersion
  isProcessingOrder.value = true
  try {
    const savedOrder = await APICallsProvider.updateOrder({
      ...order,
      customer: order.customer?.trim() ?? '',
      table: order.togo ? undefined : order.table,
      otherAllergies: hasOtherAllergy.value ? (order.otherAllergies ?? '') : '',
      status: submit && isDraftOrder.value ? 'OPEN' : order.status,
    })
    if (!isActiveFlow(version, waiterId)) return
    if (!savedOrder) throw new Error('Could not save order')

    currentOrder.value = savedOrder
    isOrderSummaryDialogOpen.value = false
    if (submit) {
      emit('submitted', savedOrder)
      ElNotification.success(
        t(isEditingOrder.value ? 'orders.create.messages.orderUpdated' : 'orders.create.messages.orderCreated'),
      )
      isCreateOrderDialogOpen.value = false
    } else {
      ElMessage.success(t('orders.create.messages.draftSaved'))
    }
  } catch (error) {
    console.error('Could not save order:', error)
    if (isActiveFlow(version, waiterId)) ElMessage.error(t('errors.apiError'))
  } finally {
    if (version === flowVersion) isProcessingOrder.value = false
  }
}

function removeItemFromOrder(item: OrderItemResponse): void {
  if (Utils.canRemoveOrderItem(item) && !isOrderBusy.value) {
    orderItemsView.value?.removeItemFromOrder(item)
  }
}

function resetOrderState(): void {
  currentOrder.value = null
  checkedWaiterId.value = null
  draftOrders.value = []
  availableTables.value = []
  availableAllergies.value = []
  hasOtherAllergy.value = false
  isEditingOrder.value = false
  isProcessingOrder.value = false
  isUpdatingItems.value = false
  isItemSyncPending.value = false
  isDraftDialogOpen.value = false
  isProductDialogOpen.value = false
  isOrderSummaryDialogOpen.value = false
  isCancelOrderDialogVisible.value = false
  isFloorplanVisible.value = false
  orderToCancel.value = null
}

function setTable(table: TableResponse) {
  selectedTableId.value = table.id;
  isFloorplanVisible.value = false;
}
</script>

<template>
  <el-dialog :model-value="isDraftDialogOpen" :title="t('orders.create.drafts.title')" width="min(900px, 94vw)"
    :close-on-click-modal="false" :close-on-press-escape="!isProcessingOrder" :show-close="!isProcessingOrder"
    @update:model-value="handleDraftDialogUpdate">
    <p>{{ t('orders.create.drafts.description') }}</p>
    <el-table :data="draftOrders" max-height="55vh" stripe>
      <el-table-column prop="orderNumber" :label="t('orders.create.drafts.orderNumber')" min-width="180" />
      <el-table-column :label="t('orders.create.fields.table')" min-width="100">
        <template #default="{ row }">{{ row.table?.tableName || '—' }}</template>
      </el-table-column>
      <el-table-column prop="customer" :label="t('orders.create.fields.customerName')" min-width="140" />
      <el-table-column :label="t('orders.create.fields.products')" width="100">
        <template #default="{ row }">{{ row.itemsQty ?? row.items?.length ?? 0 }}</template>
      </el-table-column>
      <el-table-column :label="t('orders.create.drafts.actions')" width="260">
        <template #default="{ row }">
          <el-button type="primary" :disabled="isProcessingOrder" @click="resumeDraft(row)">
            {{ t('orders.create.drafts.resume') }}
          </el-button>
          <el-button v-if="can('orders:cancel')" type="danger" :disabled="isProcessingOrder" @click="cancelOrder(row)">
            {{ t('orders.create.drafts.cancel') }}
          </el-button>
        </template>
      </el-table-column>
    </el-table>
    <template #footer>
      <el-button :disabled="isProcessingOrder" @click="cancelDraftSelection">{{
        t('common.cancel')
      }}</el-button>
      <el-button type="primary" :loading="isProcessingOrder" @click="createNewOrder">
        <span>{{ t('orders.create.drafts.createNew') }}</span>
      </el-button>
    </template>
  </el-dialog>
  <el-dialog v-model="isOrderFormOpen" fullscreen :show-close="false" :close-on-press-escape="!isOrderBusy"
    :close-on-click-modal="false">
    <CreateOrderItemView v-if="currentOrder" ref="orderItemsView" :key="currentOrder.id ?? currentOrder.orderNumber"
      v-model:current-order="currentOrder" v-model="isProductDialogOpen" @loading="isUpdatingItems = $event"
      @sync-pending="isItemSyncPending = $event" />
    <el-dialog v-if="currentOrder" v-model="isOrderSummaryDialogOpen" width="70%" append-to-body
      :close-on-press-escape="!isLoading" :close-on-click-modal="false">
      <template #header="{ titleId, titleClass }">
        <div class="my-header">
          <h3 :id="titleId" :class="titleClass">
            <span>{{ t('orders.create.summaryTitle') }}</span>
          </h3>
        </div>
      </template>
      <el-descriptions :column="2" border>
        <el-descriptions-item :label="t('orders.create.fields.table')">
          {{ currentOrder.togo ? '—' : currentOrder.table?.tableName || '—' }}
        </el-descriptions-item>
        <el-descriptions-item :label="t('orders.create.fields.waiterId')">
          {{ currentOrder.user?.id }}
        </el-descriptions-item>
        <el-descriptions-item :label="t('orders.create.fields.takeaway')">
          {{ currentOrder.togo ? t('common.yes') : t('common.no') }}
        </el-descriptions-item>
        <el-descriptions-item :label="t('orders.create.fields.allergies')" :span="2">
          <span :style="{
            color: selectedAllergyIds?.length ? 'var(--el-color-danger)' : 'inherit',
            fontWeight: selectedAllergyIds?.length ? 'bold' : 'normal',
          }">
            {{ allergyNames.join(', ') || '—' }}
          </span>
        </el-descriptions-item>
        <el-descriptions-item v-if="hasOtherAllergy" :label="t('orders.create.fields.otherAllergies')" :span="2">
          {{ currentOrder.otherAllergies }}
        </el-descriptions-item>
        <el-descriptions-item :label="t('orders.create.fields.notes')" :span="2" v-if="currentOrder.notes">
          {{ currentOrder.notes }}
        </el-descriptions-item>
      </el-descriptions>
      <h4 style="margin-top: 20px">{{ t('orders.create.fields.products') }}</h4>
      <el-table :data="currentOrder.items ?? []" border stripe style="width: 100%">
        <el-table-column :label="t('orders.create.fields.product')">
          <template #default="{ row }">
            {{ Utils.getNlsMessageString(row.item?.displayName, '') }}
          </template>
        </el-table-column>
        <el-table-column :label="t('orders.create.fields.quantity')" width="100" align="center">
          <template #default="{ row }">{{ row.quantity }}</template>
        </el-table-column>
        <el-table-column :label="t('orders.create.fields.size')" width="100" align="center">
          <template #default="{ row }">{{
            Utils.getNlsMessageString(row.size?.displayName, row.size?.sizeKey ?? '')
          }}</template>
        </el-table-column>
        <el-table-column :label="t('orders.create.fields.attributes')">
          <template #default="{ row }">
            <el-tag v-for="attr in row.attributes" :key="attr.id" size="small" style="margin: 2px">
              {{ Utils.getNlsMessageString(attr.displayName, attr.attributeKey ?? '') }}
            </el-tag>
            <span v-if="!row.attributes?.length" style="color: var(--el-text-color-secondary)">—</span>
          </template>
        </el-table-column>
        <el-table-column :label="t('orders.create.fields.notes')">
          <template #default="{ row }">
            {{ row.notes || '—' }}
          </template>
        </el-table-column>
      </el-table>
      <template #footer>
        <div class="dialog-footer">
          <el-button :disabled="isLoading" @click="isOrderSummaryDialogOpen = false">
            {{ t('common.back') }}
          </el-button>
          <el-button type="success" :loading="isProcessingOrder" :disabled="isConfirmOrderDisabled"
            @click="saveCurrentOrder(true)">
            {{ t(isDraftOrder ? 'orders.create.confirmSubmit' : 'orders.create.submitNewChanges') }}
          </el-button>
        </div>
      </template>
    </el-dialog>
    <template #header="{ titleId, titleClass }">
      <div class="order-header">
        <h3 :id="titleId" :class="titleClass">{{ orderTitle }}</h3>
        <div class="order-header__actions">
          <el-button size="default" :disabled="isOrderBusy" @click="isCreateOrderDialogOpen = false">
            <el-icon>
              <CloseBold />
            </el-icon>
            <span class="order-header__submit-text">{{ t('orders.create.cancel') }}</span>
          </el-button>
          <el-button v-if="isDraftOrder" size="default" type="primary" :loading="isProcessingOrder" :disabled="isSaveDraftDisabled"
            @click="saveCurrentOrder(false)">
            <el-icon>
              <Notebook />
            </el-icon>
            <span class="order-header__submit-text">{{ t('orders.create.draft') }}</span>
          </el-button>
          <el-button size="large" type="primary" :disabled="isConfirmOrderDisabled" @click="openOrderSummary">
            <el-icon>
              <Bell />
            </el-icon>
            <span class="order-header__submit-text">{{ submitLabel }}</span>
          </el-button>
        </div>
      </div>
    </template>
    <div v-if="currentOrder" v-loading="isProcessingOrder" class="order-form">
      <el-alert v-if="isItemSyncPending" :title="t('orders.create.messages.refreshFailed')" type="warning"
        :closable="false">
        <el-button :loading="isUpdatingItems" @click="orderItemsView?.refreshOrder()">
          {{ t('common.retry') }}
        </el-button>
      </el-alert>
      <!-- FILA 1: Mesa + Cliente (apilados) | Alergias -->
      <section class="order-grid" :aria-label="orderTitle">
        <div class="order-grid__side">
          <article v-if="!currentOrder.togo" class="action-card action-card--active">
            <div class="action-card__top">
              <h3>{{ t('orders.create.fields.table') }}</h3>
              <div class="action-card__actions">
                <Check v-if="selectedTableId" :size="30" />
                <el-button type="primary" :icon="Plus" circle style="background: #f58245" tooltip="Agregar mesa"
                  @click="isFloorplanVisible = true" />
              </div>
            </div>
            <el-select v-model="selectedTableId" class="full-width" :placeholder="t('orders.create.tablePlaceholder')"
              filterable clearable size="large">
              <el-option-group v-for="group in floors" :key="group.id" :label="group.name">
                <el-option v-for="item in group.tables" :key="item.id" :label="item.tableName" :value="item.id" />
              </el-option-group>
              <!-- <el-option v-for="table in availableTables" :key="table.id" :label="table.tableName" :value="table.id" /> -->
            </el-select>
          </article>
          <article class="action-card action-card--active">
            <div class="action-card__top">
              <h3>{{ t('orders.create.fields.customerName') }}</h3>
              <Check v-if="currentOrder.customer" :size="30" />
            </div>
            <el-input v-model="currentOrder.customer" :placeholder="t('orders.create.customerNamePlaceholder')"
              size="large" />
          </article>
        </div>
        <article class="action-card action-card--mine">
          <div class="action-card__top">
            <h3>{{ t('orders.create.fields.allergies') }}</h3>
            <Check v-if="hasAllergy" :size="30" />
          </div>
          <div class="allergy-grid" role="group" :aria-label="t('orders.create.fields.allergies')">
            <RestaurantCheckbox v-for="allergen in availableAllergies" :key="allergen.id" v-model="selectedAllergyIds"
              :value="allergen.id as number" :label="getAllergenDisplayName(allergen)" variant="danger" />
            <RestaurantCheckbox v-model="selectedAllergyIds" :value="OTHER_ALLERGY_ID" :label="t('common.other')" />
          </div>
          <el-input v-if="hasOtherAllergy" v-model="currentOrder.otherAllergies" type="textarea" :rows="2"
            :placeholder="t('orders.create.otherAllergiesPlaceholder')" />
        </article>
      </section>
      <!-- FILA 2: Productos -->
      <section aria-label="Productos">
        <article class="action-card action-card--active">
          <div class="action-card__top">
            <h3>{{ t('orders.create.fields.products') }}</h3>
            <div class="action-card__actions">
              <Check v-if="currentOrder.items?.length" :size="30" />
            </div>
          </div>
          <p v-if="currentOrder.items?.some((item) => !Utils.canRemoveOrderItem(item))">
            {{ t('orders.create.messages.onlyPendingItemsRemovable') }}
          </p>
          <div class="items-grid">
            <button type="button" class="add-item-btn" :disabled="isOrderBusy" @click="isProductDialogOpen = true">
              <span class="add-item-btn__icon">
                <el-icon>
                  <Plus />
                </el-icon>
              </span>
              <span class="add-item-btn__text">{{ t('orders.create.addProduct') }}</span>
            </button>
            <el-card v-for="item in currentOrder?.items" :key="item.id" class="item-card" shadow="hover">
              <div class="item-information">
                <div class="item-title" :title="Utils.getNlsMessageString(item.item?.displayName, '')">
                  {{ Utils.getNlsMessageString(item.item?.displayName, '') }}
                </div>
                <div class="item-description">
                  {{ Utils.getNlsMessageString(item.item?.descriptionTranslations, item.item?.description || ' ') }}
                </div>
                <div class="item-attributes">
                  <div v-for="attr in item?.attributes" :key="attr.id">
                    {{ Utils.getNlsMessageString(attr.displayName, attr.attributeKey || ' ') }}
                  </div>
                </div>
              </div>
              <div class="item-footer">
                <div class="item-price">
                  {{ item.cancellationReason ? t('kitchen.cancelledLine', { reason: item.cancellationReason }) : money(Utils.getOrderItemPrice(item)) }}
                </div>
                <el-button v-if="Utils.canRemoveOrderItem(item)" circle class="remove-item-button" :aria-label="t('orders.create.removeProduct')"
                  :disabled="isOrderBusy" @click.stop="removeItemFromOrder(item)">
                  <span class="minus-icon">-</span>
                </el-button>
              </div>
            </el-card>
          </div>
        </article>
      </section>
      <!-- FILA 3: Notas + Para llevar -->
      <section aria-label="Notas">
        <article class="action-card action-card--active">
          <div class="action-card__top">
            <h3>{{ t('orders.create.fields.notes') }}</h3>
          </div>
          <el-input v-model="currentOrder.notes" type="textarea" :rows="3" resize="none" />
          <div class="togo-row">
            <h3>{{ t('orders.create.fields.takeaway') }}</h3>
            <el-switch v-model="currentOrder.togo" />
          </div>
        </article>
      </section>
    </div>
    <template #footer>
      <div class="dialog-footer"></div>
    </template>
  </el-dialog>


  <el-dialog v-model="isFloorplanVisible" title="Selecciona una mesa" width="min(1200px, 94vw)" top="6vh"
    destroy-on-close>
    <ManageFloorplanView @table-click="setTable"></ManageFloorplanView>
  </el-dialog>

  <!-- CONFIRM DIALOGS -->
  <ConfirmDialog v-model="isCancelOrderDialogVisible" :title="t('ops.cancelOrder')"
    :message="t('ops.confirmCancel')" :confirm-text="t('ops.confirm')" :cancel-text="t('common.cancel')" confirm-type="danger"
    :confirm-disabled="!cancelReason.trim()" :loading="isProcessingOrder" @confirm="confirmCancelOrder">
    <el-input v-model="cancelReason" type="textarea" maxlength="500" :placeholder="t('ops.reason')" :aria-label="t('ops.reason')" />
  </ConfirmDialog>
</template>

<style scoped>
/* Header */
.order-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.order-header h3 {
  margin: 0;
  min-width: 0;
}

.order-header__actions {
  display: flex;
  gap: 8px;
  flex-shrink: 0;
}

/* Layout */
.order-form {
  display: flex;
  flex-direction: column;
  gap: 16px;
  margin: 0 auto;
}

.order-grid {
  display: grid;
  grid-template-columns: minmax(260px, 1fr) minmax(0, 2fr);
  gap: 16px;
  align-items: start;
}

.order-grid__side {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.action-card {
  height: auto;
}

.full-width {
  width: 100%;
}

.allergy-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  gap: 10px;
  margin-bottom: 12px;
}

.togo-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 16px;
}

.togo-row h3 {
  margin: 0;
}

/* Tablet y mobile: una sola columna */
@media (max-width: 992px) {
  .order-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 600px) {
  .order-form {
    gap: 12px;
  }

  .order-grid,
  .order-grid__side {
    gap: 12px;
  }

  .allergy-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }

  /* En mobile el botón de crear solo muestra el icono */
  .order-header__submit-text {
    display: none;
  }
}

/* ==============================
   PRODUCT CARD
   ============================== */
.items-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
  gap: 16px;
  padding: 8px 4px 16px;
}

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

.add-item-btn {
  align-self: center;
  /* no se estira al alto de las cards */
  width: 100%;
  min-height: 90px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 0 16px;
  border: 2px #c9653f;
  border-radius: 14px;
  background: #fff6f1;
  color: #c9653f;
  font-family: inherit;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
  transition:
    color 0.2s ease,
    border-color 0.2s ease,
    transform 0.2s ease,
    box-shadow 0.2s ease;
}

.add-item-btn__icon {
  width: 28px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: #f58245;
  color: #ffffff;
  font-size: 16px;
  box-shadow: 0 2px 5px rgba(245, 130, 69, 0.25);
  transition: transform 0.25s ease;
}

.add-item-btn:hover {
  border-style: solid;
  border-color: #f58245;
  background: #f58245;
  color: #ffffff;
  transform: translateY(-2px);
  box-shadow: 0 8px 20px rgba(245, 130, 69, 0.28);
}

.add-item-btn:hover .add-item-btn__icon {
  background: #ffffff;
  color: #f58245;
  transform: rotate(90deg);
}

.add-item-btn:active {
  transform: scale(0.97);
}

.add-item-btn:focus-visible {
  outline: 3px solid rgba(245, 130, 69, 0.4);
  outline-offset: 2px;
}

/* ==============================
   PRODUCT IMAGE
   ============================== */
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
   QUANTITY BADGE
   ============================== */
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
   ============================== */
.item-information {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  padding: 0 3px;
}

.item-title {
  color: #292929;
  font-size: 14px;
  font-weight: 700;
  line-height: 1.3;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.item-description {
  color: #999999;
  font-size: 12px;
  font-weight: 400;
  line-height: 1.3;
  min-height: 13px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.item-attributes {
  color: #545454;
  font-size: 12px;
  font-weight: 400;
  line-height: 1.3;
  min-height: 13px;
}

/* ==============================
   PRODUCT FOOTER
   ============================== */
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
   ============================== */
.add-item-button {
  width: 32px;
  height: 32px;
  padding: 0;
  margin-left: 5px;
  border: none !important;
  background: #f58245 !important;
  color: #ffffff !important;
  box-shadow: 0 2px 5px rgba(245, 130, 69, 0.25);
  transition: transform 0.2s ease;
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
  box-shadow: 0 2px 5px rgba(245, 130, 69, 0.25);
  transition: transform 0.2s ease;
}

.remove-item-button:hover {
  background: #dd865d !important;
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
</style>
