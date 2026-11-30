<script setup lang="ts">
import { Close, Delete, EditPen, Plus, Select } from '@element-plus/icons-vue'
import { computed, ref } from 'vue'
import type { CategoryResponse, ItemAttributeResponse, ItemRequest, ItemResponse, ItemSizeResponse } from '@/api/types'
import { operations, itemPath } from '@/api/operations'
import { kitchenApi } from '@/api/kitchen'
import { useOperations, useMutation, usePaged, useQuery } from '@/composables/useOperations'
import OperationState from '@/components/OperationState.vue'
import NlsInput from '@/components/NlsInput.vue'
import { cleanTranslations, localizedText, type Translations } from '@/locales/nls'
import { useStoreSettings } from '@/composables/useStoreSettings'

const { t, locale, money, confirm } = useOperations()
const store = useStoreSettings()
const defaultLanguage = computed(() => store.format?.regional.language ?? 'es')
const categoryId = ref<number>()
const available = ref<boolean>()
const { rows, page, size, total, loading, error, load } = usePaged<ItemResponse>(itemPath,
  () => ({ categoryId: categoryId.value, available: available.value, includeInactive: true }))
const { value: catalogs, loading: catalogLoading, error: catalogError, load: loadCatalogs } = useQuery(async () => {
  const [categories, sizes, attributes, stations] = await Promise.all([
    operations.list<CategoryResponse>('/category/categories'),
    operations.list<ItemSizeResponse>('/item-size/item-sizes'),
    operations.list<ItemAttributeResponse>('/item-attribute/item-attributes'),
    kitchenApi.stations(),
  ])
  return { categories, sizes, attributes, stations }
})
void loadCatalogs()
const { saving, failure, run } = useMutation()
const editing = ref<ItemResponse>()
const dialog = ref<'item' | 'category' | 'size'>()
type Form = Omit<ItemRequest, 'categoryId'> & { categoryId?: number; stationId?: number }
const blank = (): Form => ({
  sku: '', displayName: {}, descriptionTranslations: {}, price: 0, modifierGroups: [],
  available: true, active: true, img: '', sizeIds: [], attributeIds: [], stationId: 0,
})
const form = ref<Form>(blank())
const category = ref<{ key: string; names: Translations }>({ key: '', names: {} })
const validation = ref('')
function dialogVisibility(shown: boolean) { if (!shown) dialog.value = undefined }
const label = (names?: Translations, fallback = '') => localizedText(names, locale.value, defaultLanguage.value, fallback)
const categoryLabel = (id?: number) => {
  const entry = catalogs.value?.categories.find((c) => c.id === id)
  return label(entry?.displayName, entry?.categoryKey)
}
const ids = (rows?: Array<{ id?: number }>) => (rows ?? []).flatMap((row) => row.id === undefined ? [] : [row.id])
function addGroup() {
  form.value.modifierGroups?.push({
    code: crypto.randomUUID(), name: {}, multiple: false, options: [{ code: crypto.randomUUID(), name: {}, extra: 0 }],
  })
}
function addOption(index: number) {
  form.value.modifierGroups?.[index]?.options.push({ code: crypto.randomUUID(), name: {}, extra: 0 })
}

function open(row?: ItemResponse) {
  editing.value = row
  form.value = row ? {
    sku: row.sku ?? '', displayName: row.displayName ?? {}, price: row.price ?? 0,
    descriptionTranslations: row.descriptionTranslations ?? (row.description ? { es: row.description } : {}),
    modifierGroups: JSON.parse(JSON.stringify(row.modifierGroups ?? [])),
    categoryId: row.categoryId, available: row.available, active: row.active, img: row.img ?? '',
    sizeIds: ids(row.sizes), attributeIds: ids(row.availableAttributes), barcodes: row.barcodes,
    stationId: row.stationId ?? 0,
  } : blank()
  validation.value = ''
  failure.value = ''
  dialog.value = 'item'
}

function openCatalog(kind: 'category' | 'size') {
  category.value = { key: '', names: {} }
  validation.value = ''
  failure.value = ''
  dialog.value = kind
}

async function submit() {
  const { displayName, descriptionTranslations, sku, categoryId, img, price, ...fields } = form.value
  const names = cleanTranslations(displayName)
  const descriptions = cleanTranslations(descriptionTranslations)
  validation.value = ''
  if (!sku.trim() || !names[defaultLanguage.value] ||
      (Object.keys(descriptions).length && !descriptions[defaultLanguage.value]) || !categoryId || !fields.sizeIds?.length ||
      typeof price !== 'number' || !Number.isFinite(price) || price < 0 ||
      (img?.trim() && !/^(https?:\/\/\S+|\/?[a-z0-9_][a-z0-9_./%?&=+#-]*)$/i.test(img.trim()))) {
    validation.value = t('ops.invalidItem')
    return
  }
  if (editing.value?.active && !fields.active && !await confirm(t('ops.confirmItemDeactivate'))) return
  const body: ItemRequest = {
    ...fields, categoryId, price, sku: sku.trim(), img: img?.trim(), descriptionTranslations: descriptions,
    displayName: names,
    modifierGroups: fields.modifierGroups?.map((group) => ({
      ...group, name: cleanTranslations(group.name),
      options: group.options.map((option) => ({ ...option, name: cleanTranslations(option.name) })),
    })),
  }
  const result = await run(() => operations.saveItem(body, editing.value?.id))
  if (result) {
    dialog.value = undefined
    await load()
  }
}

async function saveCatalog() {
  const { key } = category.value
  const names = cleanTranslations(category.value.names)
  validation.value = ''
  if (!key.trim() || !names[defaultLanguage.value]) {
    validation.value = t('ops.invalidCategory')
    return
  }
  const result = await run<CategoryResponse | ItemSizeResponse>(() => dialog.value === 'size'
    ? operations.createSize({ sizeKey: key.trim(), displayName: names })
    : operations.createCategory({ categoryKey: key.trim(), displayName: names }))
  if (result) {
    dialog.value = undefined
    await loadCatalogs()
  }
}
</script>

<template>
  <section class="ops-page">
    <h1>{{ t('ops.items') }}</h1>
    <div class="ops-toolbar">
      <el-select v-model="categoryId" :placeholder="t('ops.category')" :aria-label="t('ops.category')" :loading="catalogLoading" clearable>
        <el-option v-for="c in catalogs?.categories" :key="c.id" :label="label(c.displayName, c.categoryKey)" :value="c.id!" />
      </el-select>
      <el-select v-model="available" :placeholder="t('ops.availability')" :aria-label="t('ops.availability')" clearable>
        <el-option :label="t('ops.available')" :value="true" /><el-option :label="t('ops.unavailable')" :value="false" />
      </el-select>
      <el-button type="primary" :disabled="catalogLoading || !!catalogError" @click="open()" :icon="Plus" round>{{ t('ops.newItem') }}</el-button>
      <el-button @click="openCatalog('category')" :icon="Plus" round plain>{{ t('ops.newCategory') }}</el-button>
      <el-button @click="openCatalog('size')" :icon="Plus" round plain>{{ t('ops.newSize') }}</el-button>
    </div>
    <OperationState v-if="catalogError" :loading="catalogLoading" :error="catalogError" @retry="loadCatalogs" />
    <OperationState :loading="loading" :error="error" :empty="!rows.length" @retry="load">
      <el-table :data="rows" row-key="id">
        <el-table-column prop="sku" label="SKU" min-width="100" />
        <el-table-column :label="t('ops.name')" min-width="155">
          <template #default="{ row }">{{ label(row.displayName, row.sku) }}</template>
        </el-table-column>
        <el-table-column :label="t('ops.category')" min-width="125">
          <template #default="{ row }">{{ categoryLabel(row.categoryId) }}</template>
        </el-table-column>
        <el-table-column :label="t('ops.price')" min-width="105">
          <template #default="{ row }">{{ money(row.price) }}</template>
        </el-table-column>
        <el-table-column :label="t('ops.availability')" min-width="125">
          <template #default="{ row }">
            <el-tag :type="row.active && row.available ? 'success' : 'info'">{{ t(!row.active ? 'ops.inactive' : row.available ? 'ops.available' : 'ops.unavailable') }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="t('ops.actions')" min-width="95">
          <template #default="{ row }"><el-button text :disabled="catalogLoading || !!catalogError" @click="open(row)" :icon="EditPen">{{ t('ops.edit') }}</el-button></template>
        </el-table-column>
      </el-table>
    </OperationState>
    <el-pagination v-if="total > size" v-model:current-page="page" class="ops-pagination" :page-size="size" :total="total" layout="prev, pager, next" :pager-count="5" />

    <el-dialog :model-value="dialog !== undefined" :title="t(dialog === 'category' ? 'ops.newCategory' : dialog === 'size' ? 'ops.newSize' : editing ? 'ops.editItem' : 'ops.newItem')"
      width="min(95vw, 48rem)" :close-on-click-modal="false" @update:model-value="dialogVisibility">
      <el-alert v-if="validation || failure" class="ops-error" :title="validation || failure" type="error" :closable="false" />
      <el-form v-if="dialog === 'item'" label-position="top" :disabled="saving" @submit.prevent="submit">
        <div class="ops-form-grid">
          <el-form-item label="SKU" required><el-input v-model="form.sku" maxlength="255" /></el-form-item>
          <el-form-item :label="t('ops.category')" required>
            <el-select v-model="form.categoryId">
              <el-option v-for="c in catalogs?.categories" :key="c.id" :label="label(c.displayName, c.categoryKey)" :value="c.id!" />
            </el-select>
          </el-form-item>
          <NlsInput v-model="form.displayName" :label="t('ops.name')" :default-language="defaultLanguage" :disabled="saving" required />
          <el-form-item :label="t('ops.price')" required><el-input-number v-model="form.price" :min="0" :max="9999999999.99" :precision="2" :step="1" /></el-form-item>
          <el-form-item :label="t('ops.image')"><el-input v-model="form.img" maxlength="2048" placeholder="https://…" /></el-form-item>
          <el-form-item :label="t('ops.sizes')" required>
            <el-select v-model="form.sizeIds" multiple collapse-tags>
              <el-option v-for="s in catalogs?.sizes" :key="s.id" :label="label(s.displayName, s.sizeKey)" :value="s.id!" />
            </el-select>
          </el-form-item>
          <el-form-item :label="t('ops.attributes')">
            <el-select v-model="form.attributeIds" multiple collapse-tags>
              <el-option v-for="attr in catalogs?.attributes" :key="attr.id" :label="label(attr.displayName, attr.attributeKey)" :value="attr.id!" />
            </el-select>
          </el-form-item>
          <el-form-item :label="t('kitchen.station')">
            <el-select v-model="form.stationId">
              <el-option :value="0" :label="t('kitchen.defaultStation')" />
              <el-option v-for="station in catalogs?.stations" :key="station.id" :value="station.id"
                :disabled="!station.active" :label="label(station.name, station.code) + (station.active ? '' : ' · ' + t('ops.inactive'))" />
            </el-select>
          </el-form-item>
          <el-form-item :label="t('ops.active')"><el-switch v-model="form.active" /></el-form-item>
          <el-form-item :label="t('ops.available')"><el-switch v-model="form.available" /></el-form-item>
        </div>
        <NlsInput v-model="form.descriptionTranslations" :label="t('ops.description')"
          :default-language="defaultLanguage" mode="textarea" :disabled="saving" />
        <details class="modifier-editor ops-disclosure">
          <summary>{{ t('pos.modifierGroups') }}</summary>
          <fieldset v-for="(group, groupIndex) in form.modifierGroups" :key="group.code" :disabled="saving">
            <NlsInput v-model="group.name" :label="t('pos.groupName')" :default-language="defaultLanguage" :maxlength="80" required />
            <el-checkbox v-model="group.multiple">{{ t('pos.multiple') }}</el-checkbox>
            <fieldset v-for="(option, optionIndex) in group.options" :key="option.code">
              <NlsInput v-model="option.name" :label="t('pos.optionName')" :default-language="defaultLanguage" :maxlength="80" required />
              <el-form-item :label="t('pos.extra')"><el-input-number v-model="option.extra" :min="0" :max="99999999.99" :precision="2" /></el-form-item>
              <el-button :disabled="group.options.length <= 1" @click="group.options.splice(optionIndex, 1)" :icon="Delete" type="danger" round plain>{{ t('settings.remove') }}</el-button>
            </fieldset>
            <el-button :disabled="group.options.length >= 20" @click="addOption(groupIndex)" :icon="Plus" round plain>
              {{ t('pos.addOption') }}
            </el-button>
            <el-button @click="form.modifierGroups?.splice(groupIndex, 1)" :icon="Delete" type="danger" round plain>{{ t('pos.removeGroup') }}</el-button>
          </fieldset>
          <el-button :disabled="(form.modifierGroups?.length ?? 0) >= 12" @click="addGroup" :icon="Plus" round plain>{{ t('pos.addGroup') }}</el-button>
        </details>
        <div class="ops-actions">
          <el-button @click="dialog = undefined" :icon="Close" round plain>{{ t('common.cancel') }}</el-button>
          <el-button type="primary" native-type="submit" :loading="saving" :icon="Select" round>{{ t('ops.save') }}</el-button>
        </div>
      </el-form>
      <el-form v-else-if="dialog" label-position="top" :disabled="saving" @submit.prevent="saveCatalog">
        <el-form-item :label="t(dialog === 'category' ? 'ops.categoryKey' : 'ops.sizeKey')" required><el-input v-model="category.key" maxlength="255" /></el-form-item>
        <NlsInput v-model="category.names" :label="t('ops.name')" :default-language="defaultLanguage" :disabled="saving" required />
        <div class="ops-actions">
          <el-button @click="dialog = undefined" :icon="Close" round plain>{{ t('common.cancel') }}</el-button>
          <el-button type="primary" native-type="submit" :loading="saving" :icon="Select" round>{{ t('ops.save') }}</el-button>
        </div>
      </el-form>
    </el-dialog>
  </section>
</template>

<style scoped>
.modifier-editor, .modifier-editor fieldset { padding: .6rem; border: 1px solid var(--el-border-color); margin: .5rem 0; min-width: 0; }
.modifier-editor summary { min-height: 44px; cursor: pointer; }
.modifier-editor :deep(.el-button) { min-height: 44px; }
</style>
