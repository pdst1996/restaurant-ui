<script setup lang="ts">
import { Delete, FullScreen, Plus, RefreshLeft, Select } from '@element-plus/icons-vue'
/**
 * Floorplan.vue — plano de mesas (modo 'edit' | 'read').
 * Props (formas tal cual las devuelve tu API):
 *  - floors        FloorResponse[]        { id, name, width, height, sort_order }
 *  - tables        TableResponse[]        { id, tableName, capacity, status, floor:{id}, x, y, width, height, rotation, shape }
 *  - elements      ElementPlanResponse[]  { id, floorId, type, x, y, width, height, rotation, label, elementType }
 *  - elementTypes  ElementTypeResponse[]  catálogo para la paleta (label por idioma, fill, stroke, round)
 *  - v-model       id del piso activo
 *  - saving        loading del botón Guardar
 *
 * Eventos:
 *  - table-click(TableResponse)  solo en modo 'read' -> aquí agregas la mesa a la orden
 *  - save(LayoutRequest)         solo en modo 'edit' -> se manda tal cual a PUT /floor/floors/floor-plan
 *  - create-floor(name)          solo en modo 'edit'
 */
import { ref, reactive, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessageBox, ElMessage } from 'element-plus'
import type { components } from '@/api/api'

type FloorResponse = components['schemas']['FloorResponse']
type TableResponse = components['schemas']['TableResponse']
type ElementPlanResponse = components['schemas']['ElementPlanResponse']
type ElementTypeResponse = components['schemas']['ElementTypeResponse']
type LayoutRequest = components['schemas']['LayoutRequest']
type ItemKind = 'table' | 'element'
type Geometry = {
  x: number | null
  y: number | null
  width: number
  height: number
  rotation: number
}
type DraftBase = Geometry & { _key: string; id?: number; floorId?: number }
type DraftTable = DraftBase & {
  tableName: string
  capacity?: number
  status: NonNullable<TableResponse['status']>
  shape: NonNullable<TableResponse['shape']>
}
type DraftElement = DraftBase & { type: string; label: string }
type DraftItem = DraftTable | DraftElement
type Point = { x: number; y: number }
type Drag =
  | { mode: 'pan'; cx: number; cy: number; vx: number; vy: number }
  | {
    mode: 'move' | 'resize' | 'rotate'
    item: DraftItem
    p0: Point
    o: { x: number; y: number; w: number; h: number; r: number }
  }

const props = withDefaults(defineProps<{
  mode?: 'read' | 'edit'
  floors?: FloorResponse[]
  tables?: TableResponse[]
  elements?: ElementPlanResponse[]
  elementTypes?: ElementTypeResponse[]
  modelValue?: number | null
  saving?: boolean
}>(), {
  mode: 'read',
  floors: () => [],
  tables: () => [],
  elements: () => [],
  elementTypes: () => [],
  saving: false,
})
const emit = defineEmits<{
  'update:modelValue': [id: number | undefined]
  'table-click': [table: TableResponse]
  save: [layout: LayoutRequest]
  'create-floor': [name: string]
}>()
const { t, locale } = useI18n()

/* ---------- constantes ---------- */
const GRID = 20
const uid = Math.random().toString(36).slice(2, 8)
const STATUS = {
  FREE: { color: '#67c23a', fill: '#e1f3d8' },
  OCCUPIED: { color: '#f56c6c', fill: '#fde2e2' },
  RESERVED: { color: '#409eff', fill: '#d9ecff' },
  CLEANING: { color: '#e6a23c', fill: '#faecd8' },
  OUT_OF_SERVICE: { color: '#909399', fill: '#e9e9eb' },
}
const statusOf = (s: TableResponse['status']) => STATUS[s ?? 'FREE']

/* ---------- estado ---------- */
const isEdit = computed(() => props.mode === 'edit')
const snap = ref(true)
const view = reactive({ x: 0, y: 0, k: 1 })
const sel = ref<{ kind: ItemKind; key: string } | null>(null)
const wrapEl = ref<HTMLDivElement | null>(null)
const svgEl = ref<SVGSVGElement | null>(null)

const dTables = ref<DraftTable[]>([])
const dElements = ref<DraftElement[]>([])
const deletedElementIds = ref<number[]>([])
let seq = 0
const baseline = ref(new Map<string, string>())
const withKey = <T extends { id?: number }>(o: T): T & { _key: string } => ({
  ...o, _key: o.id != null ? `id-${o.id}` : `new-${++seq}`,
})

const tableSig = (o: DraftTable) => JSON.stringify([o.tableName, o.capacity, o.floorId, o.x, o.y, o.width, o.height, o.rotation, o.shape])
const elementSig = (o: DraftElement) => JSON.stringify([o.floorId, o.type, o.x, o.y, o.width, o.height, o.rotation, o.label])

const tableFromApi = (tb: TableResponse): DraftTable => withKey({
  id: tb.id,
  tableName: tb.tableName ?? '',
  capacity: tb.capacity,
  status: tb.status ?? 'FREE',
  floorId: tb.floor?.id,
  x: tb.x ?? null,
  y: tb.y ?? null,
  width: tb.width ?? 100,
  height: tb.height ?? 80,
  rotation: tb.rotation ?? 0,
  shape: tb.shape ?? 'RECTANGULAR',
})
const elementFromApi = (e: ElementPlanResponse): DraftElement => withKey({
  id: e.id,
  floorId: e.floorId,
  type: e.type ?? e.elementType?.type ?? '',
  x: e.x ?? 0,
  y: e.y ?? 0,
  width: e.width ?? 100,
  height: e.height ?? 40,
  rotation: e.rotation ?? 0,
  label: e.label ?? '',
})

function load() {
  endDrag()
  dTables.value = props.tables.map(tableFromApi)
  dElements.value = props.elements.map(elementFromApi)
  deletedElementIds.value = []
  baseline.value = new Map()
  dTables.value.forEach((o) => baseline.value.set(`table:${o._key}`, tableSig(o)))
  dElements.value.forEach((o) => baseline.value.set(`element:${o._key}`, elementSig(o)))
  sel.value = null
}

watch(() => props.mode, load)
watch(() => props.elements, () => { if (!isEdit.value) load() }, { deep: true })
watch(() => props.tables, (nv) => {
  if (!isEdit.value) return load()
  // en edición no pisamos el borrador: solo sincronizamos el estado (libre/ocupada)
  nv.forEach((tb) => {
    const d = dTables.value.find((x) => x.id === tb.id)
    if (d) d.status = tb.status ?? 'FREE'
  })
}, { deep: true })

/* ---------- catálogo de elementos ---------- */
const typeMap = computed(() => {
  const m: Record<string, ElementTypeResponse> = {}
  props.elements.forEach((e) => {
    const type = e.type ?? e.elementType?.type
    if (type && e.elementType) m[type] = e.elementType
  })
  props.elementTypes.forEach((ty) => { if (ty.type) m[ty.type] = ty })
  return m
})
const typeOf = (e: DraftItem): ElementTypeResponse => 'type' in e ? typeMap.value[e.type] ?? {} : {}
const typeLabel = (ty: ElementTypeResponse) => {
  const l = ty?.label
  return (l && (l[locale.value] ?? l.default ?? l.es ?? Object.values(l)[0])) || ty?.type || ''
}

/* ---------- pisos ---------- */
const sortedFloors = computed(() =>
  props.floors.filter((f): f is FloorResponse & { id: number } => f.id != null)
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.id - b.id))
const activeId = ref(props.modelValue ?? undefined)
watch(() => props.modelValue, (v) => {
  activeId.value = sortedFloors.value.some((f) => f.id === v) ? v ?? undefined : sortedFloors.value[0]?.id
})
watch(activeId, (v) => { endDrag(); emit('update:modelValue', v); sel.value = null; nextTick(fit) })
watch(sortedFloors, (f) => {
  if (!f.find((x) => x.id === activeId.value)) activeId.value = f[0]?.id
}, { immediate: true })

const floor = computed(() => {
  const f = props.floors.find((x) => x.id === activeId.value) || {}
  return { width: f.width || 1200, height: f.height || 800 }
})
watch(() => [floor.value.width, floor.value.height], () => nextTick(fit))

const floorTables = computed(() => activeId.value == null ? [] : dTables.value.filter(
  (tb) => tb.floorId === activeId.value && tb.x != null && tb.y != null,
))
const floorElements = computed(() => activeId.value == null ? [] : dElements.value.filter((e) => e.floorId === activeId.value))
const unplaced = computed(() => dTables.value.filter((tb) => tb.floorId == null || tb.x == null || tb.y == null))

const selected = computed<DraftItem | null>(() => {
  const selection = sel.value
  if (!selection) return null
  const list = selection.kind === 'table' ? dTables.value : dElements.value
  return list.find((i) => i._key === selection.key) || null
})
const selectedTable = computed(() => sel.value?.kind === 'table'
  ? dTables.value.find((tb) => tb._key === sel.value?.key) : undefined)
const selectedElement = computed(() => sel.value?.kind === 'element'
  ? dElements.value.find((e) => e._key === sel.value?.key) : undefined)

/* ---------- cambios pendientes ---------- */
const changedTables = computed(() => dTables.value.filter((o) => o.id == null || baseline.value.get(`table:${o._key}`) !== tableSig(o)))
const changedElements = computed(() => dElements.value.filter((o) => o.id == null || baseline.value.get(`element:${o._key}`) !== elementSig(o)))
const pending = computed(() => changedTables.value.length + changedElements.value.length + deletedElementIds.value.length)

/* ---------- geometría ---------- */
const snapV = (v: number) => (snap.value && isEdit.value ? Math.round(v / GRID) * GRID : Math.round(v))
const tf = (i: Geometry) => `translate(${i.x ?? 0} ${i.y ?? 0}) rotate(${i.rotation || 0} ${i.width / 2} ${i.height / 2})`
const fs = (tb: Geometry) => Math.max(10, Math.min(22, Math.min(tb.width, tb.height) * 0.26))

// el backend exige x, y >= 0: mantenemos todo dentro del piso
function clampPos(it: Geometry) {
  if (it.x == null || it.y == null) return
  it.x = Math.min(Math.max(0, it.x), Math.max(0, floor.value.width - it.width))
  it.y = Math.min(Math.max(0, it.y), Math.max(0, floor.value.height - it.height))
}

function toWorld(ev: PointerEvent): Point {
  const r = svgEl.value?.getBoundingClientRect()
  if (!r) return { x: 0, y: 0 }
  return { x: (ev.clientX - r.left - view.x) / view.k, y: (ev.clientY - r.top - view.y) / view.k }
}
function viewCenter() {
  const r = svgEl.value?.getBoundingClientRect()
  if (!r) return { x: floor.value.width / 2, y: floor.value.height / 2 }
  return { x: (r.width / 2 - view.x) / view.k, y: (r.height / 2 - view.y) / view.k }
}

/* ---------- zoom / pan ---------- */
function fit() {
  if (!wrapEl.value) return
  const w = wrapEl.value.clientWidth
  const h = wrapEl.value.clientHeight
  if (!w || !h) return
  const k = Math.min(w / (floor.value.width + 40), h / (floor.value.height + 40), 1.5)
  view.k = k
  view.x = (w - floor.value.width * k) / 2
  view.y = (h - floor.value.height * k) / 2
}
function zoomAt(factor: number, mx: number, my: number) {
  const k = Math.min(3, Math.max(0.2, view.k * factor))
  view.x = mx - ((mx - view.x) * k) / view.k
  view.y = my - ((my - view.y) * k) / view.k
  view.k = k
}
function zoomBy(factor: number) {
  if (!wrapEl.value) return
  zoomAt(factor, wrapEl.value.clientWidth / 2, wrapEl.value.clientHeight / 2)
}
function onWheel(ev: WheelEvent) {
  const r = svgEl.value?.getBoundingClientRect()
  if (!r) return
  zoomAt(ev.deltaY < 0 ? 1.1 : 1 / 1.1, ev.clientX - r.left, ev.clientY - r.top)
}

/* ---------- arrastre (mover / redimensionar / rotar / paneo) ---------- */
let drag: Drag | null = null
let panMoved = false

function attach() {
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', endDrag, { once: true })
  window.addEventListener('pointercancel', endDrag, { once: true })
}
function endDrag() {
  window.removeEventListener('pointermove', onMove)
  window.removeEventListener('pointerup', endDrag)
  window.removeEventListener('pointercancel', endDrag)
  drag = null
}

function startItem(ev: PointerEvent, mode: 'move' | 'resize' | 'rotate', kind: ItemKind, item: DraftItem) {
  if (!isEdit.value || props.saving || ev.button !== 0 || item.x == null || item.y == null) return
  ev.stopPropagation()
  sel.value = { kind, key: item._key }
  drag = {
    mode, item, p0: toWorld(ev),
    o: { x: item.x, y: item.y, w: item.width, h: item.height, r: item.rotation || 0 },
  }
  attach()
}

function onBgDown(ev: PointerEvent) {
  if (ev.button !== 0 || props.saving) return
  panMoved = false
  if (isEdit.value) sel.value = null
  drag = { mode: 'pan', cx: ev.clientX, cy: ev.clientY, vx: view.x, vy: view.y }
  attach()
}

function onMove(ev: PointerEvent) {
  if (!drag) return
  if (drag.mode === 'pan') {
    const dx = ev.clientX - drag.cx
    const dy = ev.clientY - drag.cy
    if (Math.abs(dx) + Math.abs(dy) > 4) panMoved = true
    view.x = drag.vx + dx
    view.y = drag.vy + dy
    return
  }
  const p = toWorld(ev)
  const it = drag.item
  const o = drag.o
  if (drag.mode === 'move') {
    it.x = snapV(o.x + p.x - drag.p0.x)
    it.y = snapV(o.y + p.y - drag.p0.y)
    clampPos(it)
  } else if (drag.mode === 'rotate') {
    const cx = (it.x ?? 0) + it.width / 2
    const cy = (it.y ?? 0) + it.height / 2
    let a = (Math.atan2(p.y - cy, p.x - cx) * 180) / Math.PI + 90
    a = snap.value ? Math.round(a / 15) * 15 : Math.round(a)
    it.rotation = ((a % 360) + 360) % 360
  } else if (drag.mode === 'resize') {
    // la esquina superior-izquierda se mantiene fija aunque el objeto esté rotado
    const rad = (o.r * Math.PI) / 180
    const c = Math.cos(rad)
    const s = Math.sin(rad)
    const dx = p.x - drag.p0.x
    const dy = p.y - drag.p0.y
    const lx = dx * c + dy * s
    const ly = -dx * s + dy * c
    const w = Math.max(20, snapV(o.w + lx))
    const h = Math.max(20, snapV(o.h + ly))
    const cx0 = o.x + o.w / 2
    const cy0 = o.y + o.h / 2
    const tlx = cx0 - (o.w / 2) * c + (o.h / 2) * s
    const tly = cy0 - (o.w / 2) * s - (o.h / 2) * c
    const cx = tlx + (w / 2) * c - (h / 2) * s
    const cy = tly + (w / 2) * s + (h / 2) * c
    it.width = w
    it.height = h
    it.x = Math.round(cx - w / 2)
    it.y = Math.round(cy - h / 2)
    clampPos(it)
  }
}

onMounted(() => { load(); nextTick(fit); window.addEventListener('resize', fit) })
onBeforeUnmount(() => {
  window.removeEventListener('resize', fit)
  endDrag()
})

/* ---------- modo lectura ---------- */
function onTableClick(tb: DraftTable) {
  if (isEdit.value || panMoved || tb.status === 'OUT_OF_SERVICE') return
  const src = props.tables.find((x) => x.id === tb.id)
  if (src) emit('table-click', src) // TableResponse original
}

/* ---------- acciones de edición ---------- */
function placeTable(tb: DraftTable) {
  if (!isEdit.value || props.saving || activeId.value == null) return
  const c = viewCenter()
  tb.floorId = activeId.value
  tb.x = snapV(c.x - tb.width / 2)
  tb.y = snapV(c.y - tb.height / 2)
  clampPos(tb)
  sel.value = { kind: 'table', key: tb._key }
}

async function newTable() {
  if (!isEdit.value || props.saving || activeId.value == null) return
  try {
    const { value } = await ElMessageBox.prompt(t('floorPlan.tableNamePrompt', 'Nombre de la mesa'), t('floorPlan.newTable'), {
      confirmButtonText: t('floorPlan.add', 'Agregar'), cancelButtonText: t('common.cancel'),
      inputPattern: /\S+/, inputErrorMessage: t('floorPlan.nameRequired', 'El nombre es obligatorio'),
    })
    const name = value.trim()
    if (dTables.value.some((x) => x.tableName.trim() === name)) return ElMessage.warning(t('floorPlan.duplicateName', 'Ya existe una mesa con ese nombre'))
    const tb = withKey<Omit<DraftTable, '_key'>>({
      tableName: name, capacity: 4, status: 'FREE', shape: 'RECTANGULAR',
      width: 100, height: 80, rotation: 0, floorId: activeId.value, x: null, y: null,
    })
    dTables.value.push(tb)
    placeTable(tb)
  } catch { /* cancelado */ }
}

function addElement(ty: ElementTypeResponse) {
  if (!isEdit.value || props.saving || activeId.value == null || !ty.type) return
  const c = viewCenter()
  const w = ty.width || 100
  const h = ty.fill ? ty.height || 40 : Math.max(ty.height || 0, 30) // tipo sin color = texto
  const e = withKey<Omit<DraftElement, '_key'>>({ floorId: activeId.value, type: ty.type, x: 0, y: 0, width: w, height: h, rotation: 0, label: '' })
  e.x = snapV(c.x - w / 2)
  e.y = snapV(c.y - h / 2)
  clampPos(e)
  dElements.value.push(e)
  sel.value = { kind: 'element', key: e._key }
}

function removeSelected() {
  const it = selected.value
  if (!isEdit.value || props.saving || !it || !sel.value) return
  if (sel.value.kind === 'table') {
    if (it.id == null) dTables.value = dTables.value.filter((x) => x._key !== it._key) // mesa nueva sin guardar
    else { it.x = null; it.y = null } // no se borra de la BD: queda sin ubicar (su piso se conserva)
  } else {
    if (it.id != null) deletedElementIds.value.push(it.id)
    dElements.value = dElements.value.filter((e) => e._key !== it._key)
  }
  sel.value = null
}

async function newFloor() {
  if (!isEdit.value || props.saving) return
  try {
    const { value } = await ElMessageBox.prompt(t('floorPlan.floorNamePrompt', 'Nombre del piso'), t('floorPlan.newFloor'), {
      confirmButtonText: t('floorPlan.create', 'Crear'), cancelButtonText: t('common.cancel'),
      inputPattern: /\S+/, inputErrorMessage: t('floorPlan.nameRequired', 'El nombre es obligatorio'),
    })
    emit('create-floor', value.trim())
  } catch { /* cancelado */ }
}

/** Arma el LayoutRequest del backend con solo lo que cambió. */
function buildLayout(): LayoutRequest {
  const int = (v: number | null) => Math.max(0, Math.round(Number(v) || 0))
  const size = (v: number) => Math.max(1, Math.round(Number(v) || 1))
  return {
    tables: changedTables.value.map((tb) => {
      if (tb.floorId == null) throw new Error(t('floorPlan.floorRequired', 'Asigna un piso a cada mesa'))
      return {
        id: tb.id,
        table: {
          tableName: tb.tableName.trim(),
          capacity: tb.capacity,
          floorId: tb.floorId,
          x: tb.x == null ? undefined : int(tb.x),
          y: tb.y == null ? undefined : int(tb.y),
          width: size(tb.width),
          height: size(tb.height),
          rotation: Math.round(tb.rotation || 0),
          shape: tb.shape,
        },
      }
    }),
    elements: changedElements.value.map((e) => {
      if (e.floorId == null || !e.type) throw new Error(t('floorPlan.invalidElement', 'El elemento requiere un piso y un tipo'))
      return {
        id: e.id,
        element: {
          floorId: e.floorId,
          type: e.type,
          x: int(e.x),
          y: int(e.y),
          width: size(e.width),
          height: size(e.height),
          rotation: Math.round(e.rotation || 0),
          label: e.label,
        },
      }
    }),
    deletedElementIds: [...deletedElementIds.value],
  }
}

function save() {
  if (!isEdit.value || props.saving || !pending.value) return
  const names = dTables.value.map((tb) => (tb.tableName || '').trim())
  if (names.some((n) => !n) || new Set(names).size !== names.length) {
    return ElMessage.error(t('floorPlan.invalidNames', 'Los nombres de las mesas deben ser únicos y no estar vacíos'))
  }
  try {
    emit('save', buildLayout())
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : t('errors.apiError'))
  }
}

defineExpose({ reset: load, fit })
</script>

<template>
  <div class="fp">
    <div class="fp-toolbar">
      <el-select v-model="activeId" :placeholder="t('floorPlan.floor')" :disabled="saving" style="width: 170px">
        <el-option v-for="fl in sortedFloors" :key="fl.id" :label="fl.name" :value="fl.id" />
      </el-select>
      <el-button v-if="isEdit" :disabled="saving" @click="newFloor" :icon="Plus" round plain>{{ t('floorPlan.newFloor') }}</el-button>

      <el-button-group>
        <el-button @click="zoomBy(1.2)">+</el-button>
        <el-button @click="zoomBy(1 / 1.2)">−</el-button>
        <el-button @click="fit" :icon="FullScreen">{{ t('floorPlan.fit') }}</el-button>
      </el-button-group>

      <template v-if="isEdit">
        <el-switch v-model="snap" :active-text="t('floorPlan.grid', 'Cuadrícula')" />
        <span class="fp-spacer" />
        <el-button type="primary" :loading="saving" :disabled="!pending" @click="save" :icon="Select" round>
          {{ t('floorPlan.save') }}
        </el-button>
        <el-button :disabled="!pending || saving" @click="load" :icon="RefreshLeft" round plain>{{ t('floorPlan.discard') }}</el-button>
      </template>
      <template v-else>
        <span class="fp-spacer" />
        <span v-for="(s, k) in STATUS" :key="k" class="fp-legend">
          <i :style="{ background: s.color }" />{{ t(`floorPlan.status.${k}`) }}
        </span>
      </template>
    </div>

    <div class="fp-body">
      <aside v-if="isEdit" class="fp-side">
        <h4>{{ t('floorPlan.unplaced') }}</h4>
        <p v-if="!unplaced.length" class="fp-muted">{{ t('floorPlan.allPlaced') }}</p>
        <el-button v-for="tb in unplaced" :key="tb._key" size="small" class="fp-block"
          :disabled="activeId == null || saving" @click="placeTable(tb)">
          {{ t('floorPlan.place') }} {{ tb.tableName }}
        </el-button>
        <el-button type="primary" plain size="small" class="fp-block" :disabled="activeId == null || saving"
          @click="newTable">
          {{ t('floorPlan.newTable') }}
        </el-button>

        <h4>{{ t('floorPlan.elements') }}</h4>
        <el-button v-for="ty in elementTypes" :key="ty.id ?? ty.type" size="small" class="fp-block"
          :disabled="activeId == null || !ty.type || saving" @click="addElement(ty)">
          {{ typeLabel(ty) }}
        </el-button>
      </aside>

      <div ref="wrapEl" class="fp-canvas">
        <svg ref="svgEl" class="fp-svg" @pointerdown="onBgDown" @wheel.prevent="onWheel">
          <defs>
            <pattern :id="`grid-${uid}`" :width="GRID" :height="GRID" patternUnits="userSpaceOnUse">
              <path :d="`M ${GRID} 0 L 0 0 0 ${GRID}`" fill="none" class="fp-grid" stroke-width="1" />
            </pattern>
          </defs>

          <g :transform="`translate(${view.x} ${view.y}) scale(${view.k})`">
            <rect :width="floor.width" :height="floor.height" class="fp-floor" />
            <rect v-if="isEdit && snap" :width="floor.width" :height="floor.height" :fill="`url(#grid-${uid})`"
              pointer-events="none" />

            <!-- elementos decorativos (el estilo viene del catálogo element_type) -->
            <g v-for="e in floorElements" :key="e._key" :transform="tf(e)" :class="{ 'fp-move': isEdit }"
              @pointerdown="isEdit && startItem($event, 'move', 'element', e)">
              <template v-if="!typeOf(e).fill">
                <rect :width="e.width" :height="e.height" fill="transparent" />
                <text :x="e.width / 2" :y="e.height / 2" text-anchor="middle" dominant-baseline="middle"
                  :font-size="Math.max(12, e.height * 0.6)" class="fp-text">{{ e.label }}</text>
              </template>
              <template v-else>
                <ellipse v-if="typeOf(e).round" :cx="e.width / 2" :cy="e.height / 2" :rx="e.width / 2"
                  :ry="e.height / 2" :fill="typeOf(e).fill" :stroke="typeOf(e).stroke || typeOf(e).fill"
                  stroke-width="2" />
                <rect v-else :width="e.width" :height="e.height" rx="2" :fill="typeOf(e).fill"
                  :stroke="typeOf(e).stroke || typeOf(e).fill" stroke-width="2" />
                <text v-if="e.label" :x="e.width / 2" :y="e.height / 2" text-anchor="middle" dominant-baseline="middle"
                  font-size="13" fill="#1f2937">{{ e.label }}</text>
              </template>
            </g>

            <!-- mesas -->
            <g v-for="tb in floorTables" :key="tb._key" :transform="tf(tb)" :class="isEdit ? 'fp-move' : 'fp-click'"
              @pointerdown="isEdit && startItem($event, 'move', 'table', tb)" @click="onTableClick(tb)">
              <ellipse v-if="tb.shape === 'CIRCULAR'" :cx="tb.width / 2" :cy="tb.height / 2" :rx="tb.width / 2"
                :ry="tb.height / 2" :fill="statusOf(tb.status).fill" :stroke="statusOf(tb.status).color"
                stroke-width="3" />
              <rect v-else :width="tb.width" :height="tb.height" rx="8" :fill="statusOf(tb.status).fill"
                :stroke="statusOf(tb.status).color" stroke-width="3" />
              <g :transform="`rotate(${-(tb.rotation || 0)} ${tb.width / 2} ${tb.height / 2})`" pointer-events="none">
                <text :x="tb.width / 2" :y="tb.height / 2 - fs(tb) * 0.2" text-anchor="middle"
                  dominant-baseline="middle" :font-size="fs(tb)" font-weight="600" fill="#1f2937">{{ tb.tableName
                  }}</text>
                <text :x="tb.width / 2" :y="tb.height / 2 + fs(tb) * 0.9" text-anchor="middle"
                  dominant-baseline="middle" :font-size="fs(tb) * 0.65" fill="#475569">
                  {{ t('floorPlan.people') }}: {{ tb.capacity ?? '-' }}
                </text>
              </g>
            </g>

            <!-- selección: borde, asa de tamaño y asa de rotación -->
            <g v-if="isEdit && selected && sel && selected.x != null && selected.y != null" :transform="tf(selected)">
              <rect :width="selected.width" :height="selected.height" fill="none" stroke="#409eff"
                :stroke-width="1.5 / view.k" :stroke-dasharray="`${5 / view.k}`" pointer-events="none" />
              <line :x1="selected.width / 2" y1="0" :x2="selected.width / 2" :y2="-24 / view.k" stroke="#409eff"
                :stroke-width="1.5 / view.k" pointer-events="none" />
              <circle :cx="selected.width / 2" :cy="-24 / view.k" :r="8 / view.k" fill="#fff" stroke="#409eff"
                :stroke-width="2 / view.k" class="fp-handle-rotate"
                @pointerdown="startItem($event, 'rotate', sel.kind, selected)" />
              <rect :x="selected.width - 7 / view.k" :y="selected.height - 7 / view.k" :width="14 / view.k"
                :height="14 / view.k" fill="#409eff" class="fp-handle-resize"
                @pointerdown="startItem($event, 'resize', sel.kind, selected)" />
            </g>
          </g>
        </svg>
        <p v-if="isEdit && !sortedFloors.length" class="fp-empty">{{ t('floorPlan.noFloors') }}</p>
      </div>

      <aside v-if="isEdit && selected && sel" class="fp-side">
        <h4>{{ selectedTable ? t('floorPlan.table') : typeLabel(typeOf(selected)) }}</h4>
        <el-form label-position="top" size="small" :disabled="saving">
          <template v-if="selectedTable">
            <el-form-item :label="t('floorPlan.tableName')"><el-input
                v-model="selectedTable.tableName" /></el-form-item>
            <el-form-item :label="t('floorPlan.capacity')">
              <el-input-number v-model="selectedTable.capacity" :min="1" :max="50" />
            </el-form-item>
            <el-form-item :label="t('floorPlan.shape')">
              <el-radio-group v-model="selectedTable.shape">
                <el-radio-button value="RECTANGULAR">{{ t('floorPlan.rect') }}</el-radio-button>
                <el-radio-button value="CIRCULAR">{{ t('floorPlan.round') }}</el-radio-button>
              </el-radio-group>
            </el-form-item>
            <el-form-item :label="t('floorPlan.floor')">
              <el-select v-model="selectedTable.floorId">
                <el-option v-for="fl in sortedFloors" :key="fl.id" :label="fl.name" :value="fl.id" />
              </el-select>
            </el-form-item>
          </template>
          <el-form-item v-else-if="selectedElement" :label="t('floorPlan.text')">
            <el-input v-model="selectedElement.label" maxlength="255" />
          </el-form-item>

          <el-form-item :label="t('floorPlan.width')">
            <el-input-number v-model="selected.width" :min="10" :step="10" />
          </el-form-item>
          <el-form-item :label="t('floorPlan.height')">
            <el-input-number v-model="selected.height" :min="10" :step="10" />
          </el-form-item>
          <el-form-item :label="t('floorPlan.rotation')">
            <el-input-number v-model="selected.rotation" :min="0" :max="359" :step="15" />
          </el-form-item>
        </el-form>
        <el-button type="danger" plain size="small" class="fp-block" :disabled="saving" @click="removeSelected" :icon="Delete" round>
          {{ sel.kind === 'table' ? t('floorPlan.removeFromPlan') : t('floorPlan.delete') }}
        </el-button>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.fp {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 480px;
  gap: 8px;
}

.fp-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.fp-spacer {
  flex: 1;
}

.fp-legend {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: var(--el-text-color-regular);
}

.fp-legend i {
  width: 12px;
  height: 12px;
  border-radius: 3px;
  display: inline-block;
}

.fp-body {
  flex: 1;
  min-height: 0;
  display: flex;
  gap: 8px;
}

.fp-side {
  width: 210px;
  flex-shrink: 0;
  overflow-y: auto;
  padding: 8px 10px;
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  background: var(--el-bg-color);
}

.fp-side h4 {
  margin: 8px 0 6px;
  font-size: 14px;
}

.fp-block {
  display: block;
  width: 100%;
  margin: 0 0 6px !important;
}

.fp-muted {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.fp-canvas {
  position: relative;
  flex: 1;
  min-width: 0;
  background: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  overflow: hidden;
}

.fp-empty {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  margin: 0;
  color: var(--el-text-color-secondary);
  pointer-events: none;
}

.fp-svg {
  width: 100%;
  height: 100%;
  display: block;
  touch-action: none;
  user-select: none;
}

.fp-floor {
  fill: var(--el-bg-color);
  stroke: var(--el-border-color);
}

.fp-grid {
  stroke: var(--el-border-color-lighter);
}

.fp-text {
  fill: var(--el-text-color-primary);
}

.fp-move {
  cursor: move;
}

.fp-click {
  cursor: pointer;
}

.fp-click:hover {
  filter: brightness(0.96);
}

.fp-handle-rotate {
  cursor: grab;
}

.fp-handle-resize {
  cursor: nwse-resize;
}
</style>
