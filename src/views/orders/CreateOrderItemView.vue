<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ElNotification, useZIndex } from 'element-plus'
import { Close, ShoppingCart } from '@element-plus/icons-vue'
import { useI18n } from 'vue-i18n'
import type {
  CategoryResponse,
  ItemResponse,
  OrderItemRequest,
  OrderItemResponse,
  OrderResponse,
} from '@/api/types'
import APICallsProvider from '@/common/APICallsProvider'
import Utils from '@/common/Utils'
import { FALLBACK_IMG } from '@/common/Constants'
import Search from '@/components/Search.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import { formatMoney, useStoreSettings } from '@/composables/useStoreSettings'

// Hay varias raíces: los atributos no deben heredarse en un diálogo arbitrario.
defineOptions({ inheritAttrs: false })

const { t, locale } = useI18n()
const store = useStoreSettings()
const money = (amount: number, current = false) => formatMoney(amount, locale.value, store.format?.regional,
  current ? currentOrder.value?.currency : undefined, current ? currentOrder.value?.decimals : undefined)
const { nextZIndex } = useZIndex()
const currentOrder = defineModel<OrderResponse>('currentOrder')
const isProductDialogOpen = defineModel<boolean>({ default: false })
const emit = defineEmits<{
  loading: [value: boolean]
  'sync-pending': [value: boolean]
}>()

const availableItems = ref<ItemResponse[]>([])
const availableCategories = ref<CategoryResponse[]>([])
const searchQuery = ref('')
const expandedCategoryKeys = ref<string[]>([])
const selectedItem = ref<ItemResponse | null>(null)
const selectedAttributeIds = ref<number[]>([])
const selectedSizeId = ref<number>()
const itemNotes = ref('')
const pendingRemovalId = ref<number>()

const isProductDetailsOpen = ref(false)
const isDeleteItemDialogOpen = ref(false)
const isSaving = ref(false)
const needsOrderRefresh = ref(false)
const animationOrigin = ref({ x: 0, y: 0 })
const overlayZIndex = ref(3000)
const detailsDialogRef = ref<HTMLElement>()
let orderVersion = 0
let isUnmounted = false

const isItemActionDisabled = computed(() => isSaving.value || needsOrderRefresh.value)
const pendingRemoval = computed(() => {
  const id = pendingRemovalId.value
  if (!id) return undefined
  const line = currentOrder.value?.items?.find((item) => item.id === id)
  return Utils.canRemoveOrderItem(line) ? line : undefined
})
const isAddItemDisabled = computed(
  () =>
    isItemActionDisabled.value ||
    !currentOrder.value?.id ||
    !selectedItem.value?.id ||
    !selectedSizeId.value,
)
const normalizedQuery = computed(() => searchQuery.value.trim().toLowerCase())
const filteredItems = computed(() =>
  availableItems.value.filter(
    (item) =>
      Utils.getNlsMessageString(item.displayName, '')
        .toLowerCase()
        .includes(normalizedQuery.value) ||
      Utils.getNlsMessageString(item.descriptionTranslations, item.description ?? '').toLowerCase().includes(normalizedQuery.value),
  ),
)
const itemsByCategory = computed(() => {
  const groupedItems = new Map<number, ItemResponse[]>()
  for (const item of filteredItems.value) {
    if (item.categoryId === undefined) continue
    const categoryItems = groupedItems.get(item.categoryId) ?? []
    categoryItems.push(item)
    groupedItems.set(item.categoryId, categoryItems)
  }
  return groupedItems
})
const categoriesWithItems = computed(() =>
  availableCategories.value.filter(
    (category) => category.id !== undefined && itemsByCategory.value.has(category.id),
  ),
)
const orderQuantity = computed(() =>
  (currentOrder.value?.items ?? []).reduce((total, item) => total + (item.cancellationReason ? 0 : Number(item.quantity ?? 0)), 0),
)
const orderTotal = computed(
  () =>
    currentOrder.value?.total !== undefined ? currentOrder.value?.total :
      (currentOrder.value?.items ?? []).reduce(
        (total, item) => total + (item.cancellationReason ? 0 : Number(item.unitPrice ?? 0) * Number(item.quantity ?? 0)),
        0,
      )
)
const quantityByItem = computed(() => {
  const quantities = new Map<number, number>()
  for (const orderItem of currentOrder.value?.items ?? []) {
    const itemId = orderItem.item?.id
    if (itemId === undefined || orderItem.cancellationReason) continue
    quantities.set(itemId, (quantities.get(itemId) ?? 0) + Number(orderItem.quantity ?? 0))
  }
  return quantities
})
const removableLineByItemId = computed(() => {
  const lines = new Map<number, OrderItemResponse>()
  for (const line of currentOrder.value?.items ?? []) {
    const itemId = line.item?.id
    if (itemId !== undefined && Utils.canRemoveOrderItem(line)) lines.set(itemId, line)
  }
  return lines
})

watch(isSaving, (loading) => emit('loading', loading), { flush: 'sync' })
watch(needsOrderRefresh, (pending) => emit('sync-pending', pending), { flush: 'sync' })
watch([normalizedQuery, categoriesWithItems], () => {
  if (normalizedQuery.value) {
    expandedCategoryKeys.value = categoriesWithItems.value.flatMap((category) =>
      category.categoryKey ? [category.categoryKey] : [],
    )
  }
})
watch(isProductDetailsOpen, (open) => {
  if (open) window.addEventListener('keydown', handleDetailsKeydown, true)
  else window.removeEventListener('keydown', handleDetailsKeydown, true)
})
watch(isProductDialogOpen, (open) => {
  if (!open) closeProductDetails()
})
watch(pendingRemoval, (line) => {
  if (!line) cancelRemoval()
})
watch(
  () => currentOrder.value?.id,
  () => {
    orderVersion++
    closeProductDetails()
    cancelRemoval()
    needsOrderRefresh.value = false
    isSaving.value = false
  },
)

onMounted(loadMenu)
onBeforeUnmount(() => {
  isUnmounted = true
  orderVersion++
  window.removeEventListener('keydown', handleDetailsKeydown, true)
})

async function loadMenu(): Promise<void> {
  try {
    const [items, categories] = await Promise.all([
      APICallsProvider.getItems({ available: true }),
      APICallsProvider.getCategories({}),
    ])
    if (isUnmounted) return
    if (!items || !categories) throw new Error('Could not load menu')
    availableItems.value = items
    availableCategories.value = categories
    const firstCategory = categoriesWithItems.value[0]?.categoryKey
    if (firstCategory && !expandedCategoryKeys.value.length) {
      expandedCategoryKeys.value = [firstCategory]
    }
  } catch (error) {
    console.error('Could not load menu:', error)
    if (!isUnmounted) ElNotification.error(t('errors.apiError'))
  }
}

async function openItemDetails(item: ItemResponse, event: MouseEvent): Promise<void> {
  if (isItemActionDisabled.value || !currentOrder.value?.id) return
  const button = event.currentTarget as HTMLElement
  const bounds = button.getBoundingClientRect()
  animationOrigin.value = {
    x: bounds.left + bounds.width / 2,
    y: bounds.top + bounds.height / 2,
  }

  // Reiniciar al abrir conserva el contenido durante la animación de salida.
  selectedAttributeIds.value = []
  selectedSizeId.value = item.sizes?.length === 1 ? item.sizes[0]?.id : undefined
  itemNotes.value = ''
  selectedItem.value = item
  overlayZIndex.value = nextZIndex()
  isProductDetailsOpen.value = true
  await nextTick()
  detailsDialogRef.value?.focus()
}

function closeProductDetails(): void {
  isProductDetailsOpen.value = false
}

function closeProductDialog(): void {
  if (!isSaving.value) isProductDialogOpen.value = false
}

function handleDetailsAfterLeave(): void {
  if (!isProductDetailsOpen.value) selectedItem.value = null
}

function handleDetailsKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return
  event.stopPropagation()
  if (!isSaving.value) closeProductDetails()
}

function isActiveOrder(orderId: number, version: number): boolean {
  return !isUnmounted && version === orderVersion && currentOrder.value?.id === orderId
}

async function loadOrderItems(orderId: number, version: number): Promise<boolean> {
  // La sincronización mantiene visible el catálogo sin mostrar el loader global.
  const orders = await APICallsProvider.getOrders({ id: orderId }, { showLoading: false })
  if (!isActiveOrder(orderId, version)) return false
  const refreshedOrder = orders?.find((order) => order.id === orderId)
  if (!refreshedOrder) throw new Error('Could not refresh order')

  // Estado, ítems, cantidades y totales vienen del servidor; los campos del formulario
  // se conservan porque el usuario puede no haber guardado sus cambios todavía.
  currentOrder.value = {
    ...currentOrder.value,
    status: refreshedOrder.status ?? currentOrder.value?.status,
    items: refreshedOrder.items ?? [],
    itemsQty: refreshedOrder.itemsQty,
    total: refreshedOrder.total,
  }
  needsOrderRefresh.value = false
  return true
}

async function refreshOrder(): Promise<void> {
  const orderId = currentOrder.value?.id
  if (!orderId || isSaving.value) return
  const version = orderVersion
  isSaving.value = true
  try {
    await loadOrderItems(orderId, version)
  } catch (error) {
    console.error('Could not refresh order:', error)
    if (isActiveOrder(orderId, version))
      ElNotification.error(t('orders.create.messages.refreshFailed'))
  } finally {
    if (isActiveOrder(orderId, version)) isSaving.value = false
  }
}

async function persistItemChange(
  save: () => Promise<unknown>,
  closeDialog: () => void,
): Promise<boolean> {
  const orderId = currentOrder.value?.id
  if (!orderId || isItemActionDisabled.value) return false

  const version = orderVersion
  let changeSaved = false
  isSaving.value = true
  try {
    const result = await save()
    if (!isActiveOrder(orderId, version)) return false
    if (!result) throw new Error('Could not save order item')

    // Si falla la lectura posterior, se reintenta solo la consulta, no la mutación.
    changeSaved = true
    closeDialog()
    return await loadOrderItems(orderId, version)
  } catch (error) {
    console.error('Could not update order items:', error)
    if (isActiveOrder(orderId, version)) {
      needsOrderRefresh.value = changeSaved
      ElNotification.error(
        t(needsOrderRefresh.value ? 'orders.create.messages.refreshFailed' : 'errors.apiError'),
      )
    }
    return false
  } finally {
    if (isActiveOrder(orderId, version)) isSaving.value = false
  }
}

async function confirmAddItem(): Promise<void> {
  const orderId = currentOrder.value?.id
  const itemId = selectedItem.value?.id
  const sizeId = selectedSizeId.value
  if (isAddItemDisabled.value || !orderId || !itemId || !sizeId || !selectedItem.value) return

  const request: OrderItemRequest = {
    orderId,
    itemId,
    sizeId,
    quantity: 1,
    attributeIds: [...selectedAttributeIds.value],
    unitPrice: Utils.getItemPrice(selectedItem.value),
    notes: itemNotes.value,
  }
  const saved = await persistItemChange(
    () => APICallsProvider.saveOrderItem(request, { showLoading: false }),
    closeProductDetails,
  )
  if (saved) ElNotification.success({ message: t('orders.create.messages.itemAdded'), offset: 100 })
}

function removeItemFromOrder(orderItem: OrderItemResponse): void {
  if (isItemActionDisabled.value || !currentOrder.value?.id || !orderItem.id) return
  const line = currentOrder.value?.items?.find((item) => item.id === orderItem.id)
  if (!Utils.canRemoveOrderItem(line)) return
  pendingRemovalId.value = line.id
  isDeleteItemDialogOpen.value = true
}

function requestProductRemoval(item: ItemResponse): void {
  if (item.id === undefined) return
  const line = removableLineByItemId.value.get(item.id)
  if (line) removeItemFromOrder(line)
}

function cancelRemoval(): void {
  isDeleteItemDialogOpen.value = false
  pendingRemovalId.value = undefined
}

async function confirmItemRemoval(): Promise<void> {
  const orderItemId = pendingRemoval.value?.id
  if (!isDeleteItemDialogOpen.value || !orderItemId) return
  const deleted = await persistItemChange(
    () => APICallsProvider.deleteOrderItem(orderItemId, { showLoading: false }),
    cancelRemoval,
  )
  if (deleted) ElNotification.success(t('orders.create.messages.itemRemoved'))
}

function getItemQuantityInOrder(itemId?: number): number {
  return itemId === undefined ? 0 : (quantityByItem.value.get(itemId) ?? 0)
}

defineExpose({ removeItemFromOrder, refreshOrder })
</script>

<template>
  <!-- MAIN PRODUCT MODAL -->
  <el-dialog v-model="isProductDialogOpen" fullscreen destroy-on-close :show-close="false"
    :close-on-press-escape="!isSaving" :close-on-click-modal="false">
    <template #header="{ titleId, titleClass }">
      <div class="my-header">
        <el-row :gutter="20">
          <el-col :lg="11" :sm="0" :xs="0">
            <h3 :id="titleId" :class="titleClass" style="margin-top: 10px">
              {{ t('orders.create.addProductTitle') }}
            </h3>
          </el-col>
          <el-col :lg="1" :sm="3" :xs="2">
            <el-badge :value="orderQuantity" class="item" style="margin-top: 10px">
              <el-icon style="font-size: 2em">
                <ShoppingCart />
              </el-icon>
            </el-badge>
          </el-col>
          <el-col :lg="3" :sm="5" :xs="6">
            <div class="order-total">
              {{ money(orderTotal, true) }}
            </div>
          </el-col>
          <el-col :lg="7" :sm="12" :xs="12">
            <Search :placeholder="t('orders.create.searchMenuPlaceholder')" v-model="searchQuery" />
          </el-col>
          <el-col :lg="2" :sm="4" :xs="4">
            <el-button type="primary" style="height: 42px; width: 100%" :disabled="isSaving"
              @click="closeProductDialog">
              {{ t('common.done', 'Listo') }}
            </el-button>
          </el-col>
        </el-row>
      </div>
    </template>

    <div class="form-new-order-product">
      <el-alert v-if="needsOrderRefresh" :title="t('orders.create.messages.refreshFailed')" type="warning"
        :closable="false">
        <el-button :loading="isSaving" @click="refreshOrder">{{ t('common.retry') }}</el-button>
      </el-alert>
      <el-empty v-if="!categoriesWithItems.length && normalizedQuery" :description="t('common.noResults')" />

      <el-collapse v-else expand-icon-position="left" v-model="expandedCategoryKeys">
        <el-collapse-item v-for="category in categoriesWithItems" :key="category.id"
          :title="Utils.getNlsMessageString(category.displayName ?? {}, category.categoryKey || '')"
          :name="category.categoryKey">
          <div class="items-grid">
            <el-card v-for="item in itemsByCategory.get(category.id as number) ?? []" :key="item.id" class="item-card"
              shadow="hover">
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
                  {{ Utils.getNlsMessageString(item.descriptionTranslations, item.description || ' ') }}
                </div>
              </div>

              <div class="item-footer">
                <div class="item-price">
                  {{ money(Utils.getItemPrice(item)) }}
                </div>

                <el-button v-if="item.id !== undefined && removableLineByItemId.has(item.id)" circle class="remove-item-button"
                  :aria-label="t('orders.create.removeProduct')" :disabled="isItemActionDisabled"
                  @click.stop="requestProductRemoval(item)">
                  <span class="minus-icon">-</span>
                </el-button>

                <el-button circle class="add-item-button" :aria-label="t('orders.create.addProduct')"
                  :disabled="isItemActionDisabled" @click.stop="openItemDetails(item, $event)">
                  <span class="plus-icon">+</span>
                </el-button>
              </div>
            </el-card>
          </div>
        </el-collapse-item>
      </el-collapse>
    </div>
  </el-dialog>

  <!-- PRODUCT DETAILS MODAL -->
  <Teleport to="body">
    <Transition name="details-overlay" :duration="{ enter: 550, leave: 350 }" @after-leave="handleDetailsAfterLeave">
      <div v-if="isProductDetailsOpen" class="details-overlay" :style="{ zIndex: overlayZIndex }"
        @click.self="!isSaving && closeProductDetails()">
        <div ref="detailsDialogRef" class="details-dialog" role="dialog" aria-modal="true"
          aria-labelledby="details-title" tabindex="-1" :style="{
            '--origin-x': `${animationOrigin.x}px`,
            '--origin-y': `${animationOrigin.y}px`,
          }">
          <div class="details-header">
            <i18n-t keypath="orders.create.details.title" scope="global" tag="h3" id="details-title">
              <template #product>
                <span class="product-name">
                  {{ Utils.getNlsMessageString(selectedItem?.displayName, '') }}
                </span>
              </template>
            </i18n-t>

            <el-button circle text :aria-label="t('common.close')" :disabled="isSaving" @click="closeProductDetails">
              <el-icon>
                <Close />
              </el-icon>
            </el-button>
          </div>

          <div class="details-body">
            <template v-if="selectedItem">
              <div class="details-product-image">
                <el-row align="middle" :gutter="20">
                  <el-col :span="8">
                    <div class="details-item-image-container" style="margin-bottom: 15px">
                      <el-image :src="Utils.getItemImage(selectedItem)" fit="cover" class="details-item-image">
                        <template #error>
                          <img :src="FALLBACK_IMG" :alt="Utils.getNlsMessageString(selectedItem.displayName, '')"
                            class="fallback-image" />
                        </template>
                      </el-image>
                    </div>
                    <div class="details-item-name">
                      {{ Utils.getNlsMessageString(selectedItem.displayName, '') }}
                    </div>
                    <div class="details-price">
                      {{ money(Utils.getItemPrice(selectedItem)) }}
                    </div>
                    <div class="details-item-description">
                      {{ Utils.getNlsMessageString(selectedItem.descriptionTranslations, selectedItem.description || ' ') }}
                    </div>
                  </el-col>
                  <el-col :span="16">
                    <div>
                      <div style="margin-bottom: 10px">
                        <h3>{{ t('orders.create.details.options', 'Opciones disponibles') }}</h3>
                      </div>
                      <el-checkbox-group v-model="selectedAttributeIds" size="large">
                        <el-checkbox-button v-for="attr in selectedItem.availableAttributes" :key="attr.id"
                          :value="attr.id">
                          {{ Utils.getNlsMessageString(attr.displayName, attr.attributeKey || '') }}
                        </el-checkbox-button>
                      </el-checkbox-group>
                    </div>
                    <div>
                      <div style="margin-bottom: 10px; margin-top: 10px">
                        <h3>{{ t('orders.create.details.size', 'Tamaño') }}</h3>
                      </div>
                      <div class="m-4">
                        <el-select v-model="selectedSizeId" :placeholder="t('orders.create.details.selectSize', 'Selecciona un tamaño')
                          " style="width: 240px">
                          <el-option v-for="size in selectedItem.sizes" :key="size.id"
                            :label="Utils.getNlsMessageString(size.displayName, size.sizeKey || '')" :value="size.id" />
                        </el-select>
                      </div>
                    </div>
                    <div>
                      <div style="margin-bottom: 10px; margin-top: 10px">
                        <h3>{{ t('orders.create.details.notes', 'Notas') }}</h3>
                      </div>
                      <div>
                        <el-input v-model="itemNotes" :rows="3" type="textarea" placeholder="" />
                      </div>
                    </div>
                  </el-col>
                </el-row>
              </div>
            </template>
          </div>

          <div class="details-footer">
            <el-button :disabled="isSaving" @click="closeProductDetails">{{
              t('common.cancel')
              }}</el-button>
            <el-button type="primary" :loading="isSaving" :disabled="isAddItemDisabled" @click="confirmAddItem">
              {{ t('orders.create.addProduct') }}
            </el-button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>

  <!-- CONFIRM DIALOGS -->
  <ConfirmDialog v-model="isDeleteItemDialogOpen" :title="t('common.confirm', 'Confirmar')"
    :message="t('orders.create.confirmRemove', '¿Seguro que quieres eliminar el producto? ') + ' ' + Utils.getNlsMessageString(pendingRemoval?.item?.displayName, '')"
    :confirm-text="t('common.confirm', 'Confirmar')" :cancel-text="t('common.cancel', 'Cancelar')" confirm-type="danger"
    @confirm="confirmItemRemoval" />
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

/* ==============================
   DETAILS OVERLAY
================================ */

.details-overlay {
  position: fixed;
  inset: 0;
  /* z-index va inline (useZIndex) */
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.45);
  backdrop-filter: blur(3px);
}

/* ==============================
   DETAILS DIALOG
================================ */

.details-dialog {
  width: min(920px, calc(100vw - 32px));
  max-height: calc(100vh - 40px);
  display: flex;
  flex-direction: column;
  background: #ffffff;
  border-radius: 8px;
  overflow: hidden;
  box-shadow: 0 15px 50px rgba(0, 0, 0, 0.25);
  outline: none;
}

.details-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 18px 22px;
}

.details-header h3 {
  margin: 0;
  font-size: 18px;
}

.product-name {
  font-weight: 700;
}

.details-body {
  padding: 24px;
  padding-top: 10px;
  padding-bottom: 0px;
  overflow-y: auto;
}

.details-product-image {
  margin-bottom: 20px;
}

.details-price {
  color: #f58245;
  font-weight: 700;
  font-size: 18px;
}

.details-footer {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  padding: 16px 22px;
}

/* ==============================
   DETAILS ANIMATION
================================ */

.details-overlay-enter-active,
.details-overlay-leave-active {
  transition:
    background 0.35s ease,
    backdrop-filter 0.35s ease;
}

.details-overlay-enter-from,
.details-overlay-leave-to {
  background: rgba(0, 0, 0, 0);
  backdrop-filter: blur(0);
}

.details-overlay-enter-active .details-dialog {
  animation: expand-from-origin 0.55s cubic-bezier(0.16, 1, 0.3, 1) both;
}

.details-overlay-leave-active .details-dialog {
  animation: collapse-to-origin 0.35s cubic-bezier(0.7, 0, 0.84, 0) both;
}

@keyframes expand-from-origin {
  0% {
    opacity: 0;
    transform: translate(calc(var(--origin-x) - 50vw), calc(var(--origin-y) - 50vh)) scale(0.05);
    border-radius: 7%;
  }

  60% {
    opacity: 1;
  }

  100% {
    opacity: 1;
    transform: translate(0, 0) scale(1);
    border-radius: 8px;
  }
}

@keyframes collapse-to-origin {
  0% {
    opacity: 1;
    transform: translate(0, 0) scale(1);
    border-radius: 8px;
  }

  100% {
    opacity: 0;
    transform: translate(calc(var(--origin-x) - 50vw), calc(var(--origin-y) - 50vh)) scale(0.05);
    border-radius: 7%;
  }
}

/* ==============================
   RESPONSIVE
================================ */

@media (max-width: 600px) {
  .items-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }

  .item-image-container {
    height: 105px;
  }

  .item-card :deep(.el-card__body) {
    padding: 7px;
  }
}

/* ==============================
   ACCESSIBILITY
================================ */

@media (prefers-reduced-motion: reduce) {

  *,
  *::before,
  *::after {
    animation-duration: 0.01ms !important;
    transition-duration: 0.01ms !important;
  }
}
</style>
