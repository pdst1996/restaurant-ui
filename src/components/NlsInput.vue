<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { LOCALES } from '@/common/Constants'
import type { Translations } from '@/locales/nls'

const props = withDefaults(defineProps<{
  value?: Translations
  modelValue?: Translations
  mode?: 'input' | 'textarea'
  label: string
  required?: boolean
  languages?: readonly { key: string; label: string }[]
  defaultLanguage?: string
  disabled?: boolean
  error?: string
  maxlength?: number
}>(), { mode: 'input', languages: () => LOCALES, defaultLanguage: 'es', maxlength: 255 })
const emit = defineEmits<{ change: [value: Translations]; 'update:modelValue': [value: Translations] }>()
const { t } = useI18n()
const id = useId()
const selected = ref(props.defaultLanguage)
const values = computed(() => props.modelValue ?? props.value ?? {})
const complete = (code: string) => Boolean(values.value[code]?.trim())
const missingDefault = computed(() => (props.required || props.languages.some(({ key }) => complete(key))) &&
  !complete(props.defaultLanguage))
watch(() => props.defaultLanguage, (language, previous) => {
  if (selected.value === previous) selected.value = language
})

function update(text: string) {
  const next = { ...values.value }
  if (text) next[selected.value] = text
  else delete next[selected.value]
  emit('update:modelValue', next)
  emit('change', next)
}
</script>

<template>
  <fieldset class="nls-input" :disabled="disabled">
    <legend>{{ label }}<span v-if="required" aria-hidden="true"> *</span></legend>
    <div class="entry">
      <label class="sr-only" :for="id + '-language'">{{ t('nls.language') }}</label>
      <el-select :id="id + '-language'" v-model="selected" :disabled="disabled">
        <el-option v-for="{ key, label: language } in languages" :key="key" :value="key"
          :label="`${language} · ${t(complete(key) ? 'nls.complete' : 'nls.missing')}`" />
      </el-select>
      <label class="sr-only" :for="id + '-text'">{{ label }}</label>
      <el-input :type="mode === 'textarea' ? 'textarea' : 'text'" :id="id + '-text'"
        :model-value="values[selected] ?? ''" :maxlength="maxlength" :lang="selected" :disabled="disabled"
        :required="required && selected === defaultLanguage"
        :aria-invalid="Boolean(error || missingDefault)" :aria-describedby="id + '-status'" @input="update" />
    </div>
    <small :id="id + '-status'" aria-live="polite">
      {{ error || (missingDefault ? t('nls.defaultRequired', {
        language: languages.find(({ key }) => key === defaultLanguage)?.label ?? defaultLanguage,
      }) : '') }}
    </small>
  </fieldset>
</template>

<style scoped>
.nls-input { padding: 0; border: 0; min-width: 0; width: 100%; margin: .25rem 0 .6rem; }
.entry { display: flex; flex-wrap: wrap; gap: .35rem; }
.entry > .el-select { flex: 0 1 11rem; }
.entry > .el-input, .entry > .el-textarea { flex: 1; min-width: min(100%, 12rem); }
small { min-height: 1em; display: block; color: var(--el-color-danger); }
.sr-only { position: absolute; width: 1px; height: 1px; clip-path: inset(50%); overflow: hidden; }
</style>
