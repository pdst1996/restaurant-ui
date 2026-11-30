<script setup lang="ts">
import { EditPen, Refresh } from '@element-plus/icons-vue'
import { ref, computed, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { isAxiosError } from 'axios'
import http from '@/api/http'
import type { components } from '@/api/api'
import Utils from '@/common/Utils'
import { useAuthStore } from '@/stores/auth'
import { pinia } from '@/stores'
import FloorplanView from '../floor/FloorplanView.vue'

type FloorResponse = components['schemas']['FloorResponse']
type TableResponse = components['schemas']['TableResponse']
type ElementPlanResponse = components['schemas']['ElementPlanResponse']
type ElementTypeResponse = components['schemas']['ElementTypeResponse']
type LayoutRequest = components['schemas']['LayoutRequest']
type ApiResponseLayoutResponse = components['schemas']['ApiResponseLayoutResponse']
type ApiError = components['schemas']['ApiError']

const props = withDefaults(defineProps<
  {
    editMode?: boolean
  }>(),
  {
    editMode: true
  }
)
const auth = useAuthStore(pinia)
const canEdit = computed(() => auth.can('floor:manage'))
const emit = defineEmits<{ 'table-click': [table: TableResponse] }>()
const { t } = useI18n()
const floors = ref<FloorResponse[]>([])
const tables = ref<TableResponse[]>([])
const elements = ref<ElementPlanResponse[]>([])
const elementTypes = ref<ElementTypeResponse[]>([])
const floorId = ref<number>()
const editing = ref(false)
const saving = ref(false)
const loading = ref(false)
const creatingFloor = ref(false)
const loaded = ref(false)
const busy = computed(() => loading.value || saving.value || creatingFloor.value)

function showApiError(error: unknown): void {
  Utils.showMessage(
    'error',
    error instanceof Error && !isAxiosError(error) ? error.message : t('errors.apiError'),
    isAxiosError<ApiError>(error) ? error.response?.data : undefined,
  )
}

async function loadAll(): Promise<void> {
  if (loading.value) return
  loading.value = true
  try {
    const [floorResponse, tableResponse, elementResponse, typeResponse] = await Promise.all([
      http.get<FloorResponse[]>('/floor/floors'),
      http.get<TableResponse[]>('/table/tables'),
      http.get<ElementPlanResponse[]>('/plan-element/plan-elements'),
      http.get<ElementTypeResponse[]>('/element-type/element-types'),
    ])
    floors.value = floorResponse.data
    tables.value = tableResponse.data
    elements.value = elementResponse.data
    elementTypes.value = typeResponse.data
    loaded.value = true
  } catch (error) {
    loaded.value = false
    showApiError(error)
  } finally {
    loading.value = false
  }
}
onMounted(loadAll)

async function onSave(payload: LayoutRequest): Promise<void> {
  if (!canEdit.value || !editing.value || busy.value) return
  saving.value = true
  try {
    const { data } = await http.put<ApiResponseLayoutResponse>('/floor/floors/floor-plan', payload)
    if (data.success === false) throw new Error(data.message || t('errors.apiError'))
    // La escritura ya terminó: no permitimos reenviar mesas nuevas si falla la recarga.
    editing.value = false
    await loadAll()
  } catch (error) {
    showApiError(error)
  } finally {
    saving.value = false
  }
}
async function onCreateFloor(name: string): Promise<void> {
  if (!canEdit.value || !editing.value || busy.value || !name.trim()) return
  creatingFloor.value = true
  try {
    const payload: components['schemas']['FloorRequest'] = { name: name.trim() }
    const { data } = await http.post<FloorResponse>('/floor/floors', payload)
    floors.value = [...floors.value, data]
    if (data.id != null) floorId.value = data.id
  } catch (error) {
    showApiError(error)
  } finally {
    creatingFloor.value = false
  }
}
function onTableClick(table: TableResponse): void {
  if (table.status === 'OUT_OF_SERVICE') return
  emit('table-click', table)
}

function onStatusEvent({ id, status }: Pick<TableResponse, 'id' | 'status'>): void {
  if (id == null || !status) return
  const table = tables.value.find((table) => table.id === id)
  if (table) table.status = status
}

defineExpose({ refresh: loadAll, onStatusEvent })
</script>

<template>
  <el-button v-if="canEdit && props.editMode" :disabled="busy || !loaded" @click="editing = !editing" :icon="EditPen" round plain>
    {{ t(editing ? 'ops.leaveFloorEdit' : 'ops.editFloor') }}
  </el-button>

  <el-button v-if="!loaded && !loading" :disabled="busy" @click="loadAll" :icon="Refresh" round plain>{{ t('common.retry') }}</el-button>

  <div v-loading="loading" style="height: 80vh">
    <FloorplanView v-if="loaded" v-model="floorId" :mode="(editing && canEdit && props.editMode) ? 'edit' : 'read'"
      :floors="floors" :tables="tables" :elements="elements" :element-types="elementTypes"
      :saving="saving || creatingFloor" @save="onSave" @create-floor="onCreateFloor" @table-click="onTableClick" />
  </div>
</template>
