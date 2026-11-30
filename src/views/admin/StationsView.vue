<script setup lang="ts">
import { Close, EditPen, Plus, Select, User } from '@element-plus/icons-vue'
import { computed, ref, watch } from 'vue'
import { kitchenApi, type Station, type StationInput } from '@/api/kitchen'
import { useOperations, useMutation, useQuery } from '@/composables/useOperations'
import { useStoreSettings } from '@/composables/useStoreSettings'
import { cleanTranslations } from '@/locales/nls'
import NlsInput from '@/components/NlsInput.vue'
import OperationState from '@/components/OperationState.vue'

const { t, locale, confirm } = useOperations()
const store = useStoreSettings()
const language = computed(() => store.format?.regional.language ?? 'es')
const { value: list, loading, error, load } = useQuery(kitchenApi.stations)
const staff = useQuery(kitchenApi.cooks)
const editing = ref<Station>()
const assigning = ref<Station>()
const assignment = useQuery(() => assigning.value ? kitchenApi.assignments(assigning.value.id) : Promise.resolve([]))
const showForm = ref(false)
const blank = (): StationInput => ({ code: '', name: {}, color: '#456795', displayOrder: 0, active: true })
const form = ref(blank())
const selected = ref<number[]>([])
const validation = ref('')
const { run, saving, failure } = useMutation()
watch(locale, load, { immediate: true })

function open(station?: Station) {
  editing.value = station
  form.value = station ? { code: station.code, name: { ...station.name }, color: station.color,
    displayOrder: station.displayOrder, active: station.active } : blank()
  failure.value = ''
  validation.value = ''
  showForm.value = true
}
async function editStaff(station: Station) {
  assigning.value = station
  selected.value = []
  failure.value = ''
  await Promise.all([assignment.load(), staff.load()])
  if (assigning.value?.id === station.id) selected.value = [...(assignment.value.value ?? [])]
}
async function save() {
  const body = { ...form.value, code: form.value.code.trim().toUpperCase(), name: cleanTranslations(form.value.name) }
  validation.value = !body.name[language.value] || !/^[A-Z0-9_-]{1,24}$/.test(body.code) ? t('kitchen.invalidStation') : ''
  if (validation.value) return
  if (await run(() => kitchenApi.save(body, editing.value?.id))) {
    showForm.value = false
    await load()
  }
}
async function deactivate(station: Station) {
  if (await confirm(t('kitchen.confirmDeactivate', { name: station.label }))
    && await run(() => kitchenApi.deactivate(station.id))) await load()
}
async function applyUsers() {
  if (assigning.value && await run(() => kitchenApi.assign(assigning.value!.id, selected.value))) assigning.value = undefined
}
</script>

<template>
  <section class="ops-page station-admin">
    <header class="ops-toolbar">
      <h1>{{ t('kitchen.stations') }}</h1>
      <el-button @click="open()" type="primary" :icon="Plus" round>{{ t('kitchen.newStation') }}</el-button>
    </header>
    <el-alert v-if="failure && !showForm && !assigning" :title="failure" type="error" :closable="false" show-icon />
    <OperationState :loading="loading" :error="error" :empty="!list?.length" @retry="load">
      <div class="stations">
        <article v-for="station in list" :key="station.id" class="station" :style="{ borderInlineStartColor: station.color }">
          <h2>{{ station.label }}</h2>
          <p>{{ station.code }} · {{ station.displayOrder }} · {{ t(station.active ? 'ops.active' : 'ops.inactive') }}</p>
          <p v-if="station.code === 'DEFAULT'">{{ t('kitchen.defaultStation') }}</p>
          <div class="actions">
            <el-button @click="open(station)" :icon="EditPen" round plain>{{ t('ops.edit') }}</el-button>
            <el-button @click="editStaff(station)" :icon="User" round plain>{{ t('kitchen.staff') }}</el-button>
            <el-button v-if="station.active && station.code !== 'DEFAULT'"
              :disabled="saving" @click="deactivate(station)" type="danger" :icon="Close" round plain>{{ t('kitchen.deactivate') }}</el-button>
          </div>
        </article>
      </div>
    </OperationState>
    <el-dialog v-model="showForm" :title="t(editing ? 'ops.edit' : 'kitchen.newStation')" width="min(94vw, 33rem)">
      <form class="station-form" @submit.prevent="save">
        <NlsInput v-model="form.name" :label="t('kitchen.stationName')" :default-language="language" :maxlength="80" required :disabled="saving" />
        <label>{{ t('kitchen.stationCode') }} <el-input v-model="form.code" maxlength="24" required :disabled="!!editing || saving" /></label>
        <div class="station-color">
          <span>{{ t('kitchen.color') }}</span>
          <el-color-picker :model-value="form.color" :disabled="saving" :aria-label="t('kitchen.color')"
            @update:model-value="form.color = $event || form.color" />
        </div>
        <label>{{ t('kitchen.displayOrder') }} <el-input v-model.number="form.displayOrder" type="number" min="0" max="9999" required :disabled="saving" /></label>
        <el-checkbox v-model="form.active" :disabled="form.code === 'DEFAULT' || saving">{{ t('ops.active') }}</el-checkbox>
        <p v-if="validation || failure" role="alert">{{ validation || failure }}</p>
        <el-button native-type="submit" :disabled="saving" type="primary" :icon="Select" round>{{ t('ops.save') }}</el-button>
      </form>
    </el-dialog>
    <el-dialog :model-value="!!assigning" :title="t('kitchen.staff') + ' · ' + (assigning?.label ?? '')" width="min(94vw, 34rem)"
      @update:model-value="!$event && (assigning = undefined)">
      <p>{{ t('kitchen.staffHint') }}</p>
      <OperationState :loading="assignment.loading.value || staff.loading.value" :error="assignment.error.value || staff.error.value"
        :empty="!staff.value.value?.length" @retry="assigning && editStaff(assigning)">
        <el-checkbox-group v-model="selected" :disabled="saving" :aria-label="t('kitchen.staff')" class="members">
          <el-checkbox v-for="cook in staff.value.value" :key="cook.id" :value="cook.id">{{ cook.name }}</el-checkbox>
        </el-checkbox-group>
      </OperationState>
      <p v-if="failure" role="alert">{{ failure }}</p>
      <template #footer>
        <el-button :disabled="saving || assignment.loading.value || staff.loading.value
          || !!assignment.error.value || !!staff.error.value" @click="applyUsers" type="primary" :icon="Select" round>{{ t('ops.save') }}</el-button>
      </template>
    </el-dialog>
  </section>
</template>

<style scoped>
.stations { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr)); gap: .75rem; }
.station { border: 1px solid var(--el-border-color); border-inline-start-width: 6px; border-radius: .6rem; padding: .8rem; min-width: 0; overflow-wrap: anywhere; }
.station h2 { margin: 0; font-size: 1.15rem; }
.actions { display: flex; flex-wrap: wrap; gap: .5rem; }
.actions button { margin: 0; }
.station-form { display: grid; gap: .75rem; }
.station-form > label:not(.el-checkbox) { display: grid; gap: .3rem; }
.station-color { display: flex; gap: .75rem; align-items: center; }
.members { display: flex; flex-wrap: wrap; }
</style>
