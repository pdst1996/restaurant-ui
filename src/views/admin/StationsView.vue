<script setup lang="ts">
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
      <button type="button" class="el-button el-button--primary" @click="open()">{{ t('kitchen.newStation') }}</button>
    </header>
    <el-alert v-if="failure && !showForm && !assigning" :title="failure" type="error" :closable="false" show-icon />
    <OperationState :loading="loading" :error="error" :empty="!list?.length" @retry="load">
      <div class="stations">
        <article v-for="station in list" :key="station.id" class="station" :style="{ borderInlineStartColor: station.color }">
          <h2>{{ station.label }}</h2>
          <p>{{ station.code }} · {{ station.displayOrder }} · {{ t(station.active ? 'ops.active' : 'ops.inactive') }}</p>
          <p v-if="station.code === 'DEFAULT'">{{ t('kitchen.defaultStation') }}</p>
          <div class="actions">
            <button type="button" class="el-button" @click="open(station)">{{ t('ops.edit') }}</button>
            <button type="button" class="el-button" @click="editStaff(station)">{{ t('kitchen.staff') }}</button>
            <button v-if="station.active && station.code !== 'DEFAULT'" type="button" class="el-button el-button--danger is-plain"
              :disabled="saving" @click="deactivate(station)">{{ t('kitchen.deactivate') }}</button>
          </div>
        </article>
      </div>
    </OperationState>
    <el-dialog v-model="showForm" :title="t(editing ? 'ops.edit' : 'kitchen.newStation')" width="min(94vw, 33rem)">
      <form class="station-form" @submit.prevent="save">
        <NlsInput v-model="form.name" :label="t('kitchen.stationName')" :default-language="language" :maxlength="80" required :disabled="saving" />
        <label>{{ t('kitchen.stationCode') }} <input v-model="form.code" maxlength="24" required :disabled="!!editing || saving" /></label>
        <label>{{ t('kitchen.color') }} <input v-model="form.color" type="color" :disabled="saving" /></label>
        <label>{{ t('kitchen.displayOrder') }} <input v-model.number="form.displayOrder" type="number" min="0" max="9999" required :disabled="saving" /></label>
        <label class="check"><input v-model="form.active" type="checkbox" :disabled="form.code === 'DEFAULT' || saving" /> {{ t('ops.active') }}</label>
        <p v-if="validation || failure" role="alert">{{ validation || failure }}</p>
        <button class="el-button el-button--primary" type="submit" :disabled="saving">{{ t('ops.save') }}</button>
      </form>
    </el-dialog>
    <el-dialog :model-value="!!assigning" :title="t('kitchen.staff') + ' · ' + (assigning?.label ?? '')" width="min(94vw, 34rem)"
      @update:model-value="!$event && (assigning = undefined)">
      <p>{{ t('kitchen.staffHint') }}</p>
      <OperationState :loading="assignment.loading.value || staff.loading.value" :error="assignment.error.value || staff.error.value"
        :empty="!staff.value.value?.length" @retry="assigning && editStaff(assigning)">
        <label v-for="cook in staff.value.value" :key="cook.id" class="check member">
          <input v-model="selected" type="checkbox" :value="cook.id" :disabled="saving" /> {{ cook.name }}
        </label>
      </OperationState>
      <p v-if="failure" role="alert">{{ failure }}</p>
      <template #footer>
        <button class="el-button el-button--primary" type="button" :disabled="saving || assignment.loading.value || staff.loading.value
          || !!assignment.error.value || !!staff.error.value" @click="applyUsers">{{ t('ops.save') }}</button>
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
.station-form > label { display: grid; gap: .3rem; }
.station-form input, button { min-height: 44px; }
.station-form input { color: var(--el-text-color-primary); background: var(--el-bg-color); border: 1px solid var(--el-border-color); }
.station-form .check, .check { display: flex; gap: .45rem; align-items: center; min-height: 44px; }
</style>
