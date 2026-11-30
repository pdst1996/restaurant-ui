<script setup lang="ts">
import { Delete, Plus, Refresh, Select } from '@element-plus/icons-vue'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { ElMessage } from 'element-plus'
import { storeSettingsApi, type PaymentMethod, type Provider, type Regional, type StoreSection, type StoreSettingsSnapshot } from '@/api/storeSettings'
import { useOperations, useQuery } from '@/composables/useOperations'
import { formatMoney, useStoreSettings } from '@/composables/useStoreSettings'
import { useAuthStore } from '@/stores/auth'
import { pinia } from '@/stores'
import OperationState from '@/components/OperationState.vue'
import NlsInput from '@/components/NlsInput.vue'
import { cleanTranslations, type Translations } from '@/locales/nls'
import { previewOrderNumber } from '@/composables/orderNumberPattern'

type Field = [name: string, kind?: string, options?: (string | number)[]]
const fields: Record<StoreSection, Field[]> = {
  general: [['name'], ['legalName'], ['taxId'], ['address', 'textarea'], ['phone', 'tel'], ['email', 'email'],
    ['logo', 'url'], ['timeZone', 'zone'], ['dateStyle', 'select', ['SHORT', 'MEDIUM', 'LONG']], ['timeStyle', 'select', ['H12', 'H24']]],
  regional: [['currency'], ['symbol'], ['symbolPosition', 'select', ['BEFORE', 'AFTER']], ['groupSeparator'],
    ['decimalSeparator'], ['decimals', 'select', [0, 1, 2]], ['language', 'select', ['es', 'en']]],
  billing: [['taxIncluded', 'checkbox'], ['serviceRate', 'rate'], ['rounding', 'select', ['HALF_UP', 'HALF_EVEN', 'DOWN', 'UP']],
    ['tipRequired', 'checkbox']],
  payments: [['partial', 'checkbox'], ['split', 'checkbox'], ['discountLimit', 'rate']],
  orders: [['requireTable', 'checkbox'], ['requireCustomer', 'checkbox'],
    ['allowAfterServed', 'checkbox'], ['cancelReasonRequired', 'checkbox']],
  kitchen: [['automatic', 'checkbox'], ['preparationMinutes', 'minutes'], ['lateMinutes', 'minutes'], ['sound', 'checkbox']],
  tables: [['enabled', 'checkbox'], ['releaseOnPayment', 'checkbox'], ['occupancyMinutes', 'minutes']],
  inventory: [['enabled', 'checkbox'], ['deduction', 'select', ['KITCHEN', 'PAYMENT']], ['markSoldOut', 'checkbox'], ['lowStockAlerts', 'checkbox']],
  cash: [['requireOpenShift', 'checkbox'], ['suggestedFloat', 'money'], ['differenceTolerance', 'money'], ['blindClose', 'checkbox']],
  receipt: [['header', 'textarea'], ['footer', 'textarea'], ['taxBreakdown', 'checkbox'],
    ['showSuggestedTips', 'checkbox'], ['paperMm', 'select', [58, 80]]],
  hours: [],
}
const sections = Object.keys(fields) as StoreSection[]
const paymentMethods: PaymentMethod[] = ['CASH', 'CARD', 'TRANSFER']
const orderTypes = ['TABLE', 'TAKEOUT', 'DELIVERY']
const days = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY']
type Taxes = { name: string; rate: number; active: boolean }[]
type Hours = Record<string, { from: string; to: string }[]>
const section = ref<StoreSection>('general')
const draft = ref<StoreSettingsSnapshot['settings']>()
const snapshot = ref<StoreSettingsSnapshot>()
const active = computed(() => draft.value?.[section.value])
const dirty = (key: StoreSection) => JSON.stringify(draft.value?.[key]) !== JSON.stringify(snapshot.value?.settings[key])
const hasChanges = computed(() => sections.some(dirty))
const auth = useAuthStore(pinia)
const editable = computed(() => auth.can('settings:manage'))
const store = useStoreSettings()
const { t, locale, confirm, errorText } = useOperations()
const failure = ref('')
const saving = ref(false)
const taxes = computed(() => draft.value?.billing.taxes as Taxes | undefined)
const tips = computed(() => draft.value?.billing.suggestedTips as number[] | undefined)
const hours = computed(() => draft.value?.hours.days as Hours | undefined)
const methods = computed(() => draft.value?.payments.methods as Partial<Record<PaymentMethod, Provider>> | undefined)
const methodLabels = computed(() => draft.value?.payments.labels as Partial<Record<PaymentMethod, Translations>> | undefined)
const enabledTypes = computed(() => draft.value?.orders.types as string[] | undefined)
const folioPreview = computed(() => draft.value && previewOrderNumber(draft.value.orders.order_number_pattern,
  String(snapshot.value?.settings.general.timeZone ?? 'UTC')))
const invalidFolio = computed(() => section.value === 'orders' && !folioPreview.value)
const previewAmount = computed(() => {
  if (!draft.value) return ''
  const regional = draft.value.regional as Regional
  return formatMoney(1234.56, locale.value, regional)
})

function clone<T>(value: T): T { return JSON.parse(JSON.stringify(value)) as T }
const { load, loading, error } = useQuery(async () => {
  const value = await storeSettingsApi.get()
  snapshot.value = value
  draft.value = clone(value.settings)
  return value
})

async function save() {
  if (!editable.value || saving.value || !active.value || !snapshot.value || !draft.value || invalidFolio.value) return
  failure.value = ''
  saving.value = true
  const current = section.value
  try {
    const result = await storeSettingsApi.update(current, snapshot.value.version, clone(active.value))
    for (const key of sections) {
      if (key === current || !dirty(key)) draft.value[key] = clone(result.settings[key])
    }
    snapshot.value = result
    void store.load(true)
    ElMessage.success(t('ops.saved'))
  } catch (cause) {
    failure.value = errorText(cause)
  } finally {
    saving.value = false
  }
}

function reload() {
  return (async () => {
    if (hasChanges.value && !await confirm(t('settings.discard'))) return
    failure.value = ''
    await load()
  })()
}
function updateField(key: string, value: unknown) {
  if (active.value && editable.value && !saving.value) active.value[key] = value
}
function numberField(key: string, value: string | number) {
  updateField(key, value === '' ? '' : Number(value))
}
function selectValue(value: unknown) {
  return typeof value === 'string' || typeof value === 'number' ? value : undefined
}
function methodChange(method: PaymentMethod, value: Provider | 'DISABLED') {
  if (!methods.value) return
  if (value === 'DISABLED') delete methods.value[method]
  else methods.value[method] = value
}
function methodLabelChange(method: PaymentMethod, value: Translations) {
  if (!draft.value) return
  const labels = methodLabels.value ?? {}
  const clean = cleanTranslations(value)
  // Keep in-progress text intact until saving.
  if (Object.keys(clean).length) labels[method] = value
  else delete labels[method]
  draft.value.payments.labels = labels
}
function toggleType(type: string, checked: boolean) {
  if (!enabledTypes.value || !draft.value) return
  draft.value.orders.types = checked ? [...enabledTypes.value, type] : enabledTypes.value.filter((v) => v !== type)
}
function addHours(day: string) {
  if (!hours.value) return
  ;(hours.value[day] ??= []).push({ from: '09:00', to: '17:00' })
}
function beforeUnload(e: BeforeUnloadEvent) {
  if (hasChanges.value) e.preventDefault()
}
onBeforeRouteLeave(async () => !auth.isAuthenticated || !hasChanges.value || await confirm(t('settings.discard')))
onMounted(() => { window.addEventListener('beforeunload', beforeUnload); void load() })
onBeforeUnmount(() => window.removeEventListener('beforeunload', beforeUnload))
</script>

<template>
  <section class="ops-page">
    <div class="ops-toolbar">
      <h1>{{ t('settings.title') }}</h1>
      <el-button :disabled="saving || loading" :icon="Refresh" round plain @click="reload">{{ t('ops.refresh') }}</el-button>
    </div>
    <OperationState :loading="loading" :error="error" :empty="!draft" @retry="reload">
      <div v-if="draft && active" class="settings-layout">
        <div>
          <label class="field">
            <span>{{ t('settings.section') }}</span>
            <el-select v-model="section" :disabled="saving">
              <el-option v-for="key in sections" :key="key" :value="key"
                :label="t('settings.sections.' + key) + (dirty(key) ? ' •' : '')" />
            </el-select>
          </label>
          <el-form :disabled="!editable || saving" @submit.prevent="save">
            <h2>{{ t('settings.sections.' + section) }}</h2>
            <el-alert v-if="failure" :title="failure" type="error" :closable="false" show-icon />
            <fieldset :disabled="!editable || saving" class="fields">
              <label v-for="[key, kind, options] in fields[section]" :key="key" class="field" :class="{ toggle: kind === 'checkbox' }">
                <span>{{ t('settings.fields.' + key) }}</span>
                <el-input v-if="kind === 'textarea'" type="textarea" :model-value="String(active[key] ?? '')"
                  :rows="3" @update:model-value="updateField(key, $event)" />
                <el-select v-else-if="kind === 'select'" :model-value="selectValue(active[key])"
                  @update:model-value="updateField(key, $event)">
                  <el-option v-for="option in options" :key="option" :value="option"
                    :label="typeof option === 'number' ? String(option) : t('settings.options.' + option)" />
                </el-select>
                <el-switch v-else-if="kind === 'checkbox'" :model-value="Boolean(active[key])"
                  :aria-label="t('settings.fields.' + key)" @update:model-value="updateField(key, $event)" />
                <el-input v-else-if="kind === 'rate' || kind === 'minutes' || kind === 'money'" type="number"
                  :step="kind === 'rate' ? 0.0001 : kind === 'money' ? 0.01 : 1" :min="kind === 'minutes' ? 1 : 0"
                  :max="kind === 'rate' ? 1 : kind === 'minutes' ? 1440 : 99999999.99"
                  :model-value="String(active[key] ?? '')" required @update:model-value="numberField(key, $event)" />
                <el-input v-else :type="kind === 'zone' ? 'text' : kind ?? 'text'" :model-value="String(active[key] ?? '')"
                  :maxlength="key === 'currency' ? 3 : key === 'symbol' ? 8 : key.endsWith('Separator') ? 1 : undefined"
                  :pattern="key === 'currency' ? '[A-Z]{3}' : undefined"
                  :required="['name', 'timeZone', 'currency', 'symbol', 'decimalSeparator'].includes(key)"
                  @update:model-value="updateField(key, $event)" />
              </label>
              <section v-if="section === 'billing' && taxes && tips" class="full">
                <h3>{{ t('settings.fields.taxes') }}</h3>
                <p>{{ t('settings.rateHint') }}</p>
                <div v-for="(tax, index) in taxes" :key="index" class="fields row">
                  <label class="field">{{ t('settings.fields.name') }}<el-input v-model="tax.name" required maxlength="80" /></label>
                  <label class="field">{{ t('settings.fields.rate') }}<el-input v-model.number="tax.rate" type="number" min="0" max="1" step="0.0001" required /></label>
                  <el-checkbox v-model="tax.active">{{ t('settings.fields.active') }}</el-checkbox>
                  <el-button @click="taxes.splice(index, 1)" type="danger" :icon="Delete" round plain>{{ t('settings.remove') }}</el-button>
                </div>
                <el-button :disabled="taxes.length >= 12" @click="taxes.push({ name: '', rate: 0, active: true })" :icon="Plus" round plain>{{ t('settings.addTax') }}</el-button>
                <h3>{{ t('settings.fields.suggestedTips') }}</h3>
                <div v-for="(_, index) in tips" :key="index" class="fields row">
                  <label class="field">{{ t('settings.fields.rate') }}<el-input v-model.number="tips[index]" type="number" min="0" max="1" step="0.0001" required /></label>
                  <el-button @click="tips.splice(index, 1)" type="danger" :icon="Delete" round plain>{{ t('settings.remove') }}</el-button>
                </div>
                <el-button :disabled="tips.length >= 8" @click="tips.push(0)" :icon="Plus" round plain>{{ t('settings.addTip') }}</el-button>
              </section>
              <template v-if="section === 'payments' && methods">
                <h3 class="full">{{ t('settings.fields.methods') }}</h3>
                <label v-for="method in paymentMethods" :key="method" class="field">
                  {{ t('ops.method.' + method) }}
                  <el-select :model-value="methods[method] ?? 'DISABLED'" @change="methodChange(method, $event)">
                    <el-option value="DISABLED" :label="t('settings.options.DISABLED')" />
                    <el-option :value="method === 'CASH' ? 'CASH' : 'SIMULATED'"
                      :label="t('settings.options.' + (method === 'CASH' ? 'CASH' : 'SIMULATED'))" />
                  </el-select>
                </label>
                <NlsInput v-for="method in paymentMethods" :key="'label-' + method" :value="methodLabels?.[method]"
                  :label="t('nls.paymentLabel', { method: t('ops.method.' + method) })"
                  :default-language="String(snapshot?.settings.regional.language ?? 'es')" :maxlength="80" :disabled="!editable || saving"
                  @change="methodLabelChange(method, $event)" />
              </template>
              <template v-if="section === 'orders' && enabledTypes">
                <label class="field full">
                  {{ t('settings.fields.order_number_pattern') }}
                  <el-input :model-value="String(draft.orders.order_number_pattern ?? '')" maxlength="255" required
                    @update:model-value="draft.orders.order_number_pattern = $event"
                    :aria-invalid="invalidFolio" aria-describedby="folio-help folio-example" />
                </label>
                <p id="folio-help" class="full">{{ t('settings.folioHelp') }}</p>
                <p id="folio-example" class="full" aria-live="polite">
                  {{ folioPreview ? t('settings.folioExample', { folio: folioPreview }) : t('errorCodes.INVALID_ORDER_NUMBER_PATTERN') }}
                </p>
                <h3 class="full">{{ t('settings.fields.types') }}</h3>
                <el-checkbox v-for="type in orderTypes" :key="type" :model-value="enabledTypes.includes(type)"
                  @change="toggleType(type, Boolean($event))">
                  {{ t('settings.options.' + type) }}
                </el-checkbox>
              </template>
              <template v-if="section === 'hours' && hours">
                <p class="full">{{ t('settings.hoursHint') }}</p>
                <section v-for="day in days" :key="day" class="full">
                  <h3>{{ t('settings.days.' + day) }}</h3>
                  <div v-for="(slot, index) in hours[day]" :key="index" class="fields row">
                    <label class="field">{{ t('settings.fields.from') }}<el-input v-model="slot.from" type="time" required /></label>
                    <label class="field">{{ t('settings.fields.to') }}<el-input v-model="slot.to" type="time" required /></label>
                    <el-button @click="hours[day]?.splice(index, 1)" type="danger" :icon="Delete" round plain>{{ t('settings.remove') }}</el-button>
                  </div>
                  <el-button :disabled="(hours[day]?.length ?? 0) >= 6" @click="addHours(day)" :icon="Plus" round plain>{{ t('settings.addHours') }}</el-button>
                </section>
              </template>
            </fieldset>
            <p v-if="hasChanges" aria-live="polite">{{ t('settings.unsaved') }}</p>
            <el-button v-if="editable" type="primary" native-type="submit" round :icon="Select"
              :loading="saving" :disabled="!dirty(section) || invalidFolio">
              {{ t('settings.saveSection') }}
            </el-button>
          </el-form>
        </div>

        <aside class="preview" aria-live="polite">
          <h2>{{ t('settings.preview') }}</h2>
          <p>{{ t('settings.currencyExample') }}: {{ previewAmount }}</p>
          <div class="sample-receipt" :style="{ maxWidth: (Number(draft.receipt.paperMm) === 58 ? 58 : 80) + 'mm' }">
            <strong>{{ draft.general.name }}</strong>
            <p v-if="draft.receipt.header">{{ draft.receipt.header }}</p>
            <p>{{ t('ops.total') }}: {{ previewAmount }}</p>
            <p v-if="draft.receipt.taxBreakdown">{{ t('ops.tax') }}</p>
            <p v-if="draft.receipt.showSuggestedTips && tips?.length">
              {{ t('ops.tips') }}: {{ tips.map((tip) => Intl.NumberFormat(locale, { style: 'percent' }).format(tip)).join(' · ') }}
            </p>
            <p v-if="draft.receipt.footer">{{ draft.receipt.footer }}</p>
          </div>
        </aside>
      </div>
    </OperationState>
  </section>
</template>

<style scoped>
.settings-layout { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); gap: 2rem; align-items: start; }
.fields { padding: 0; border: 0; min-width: 0; display: grid; gap: .85rem; grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr)); margin-block: 1rem; }
.field { display: grid; gap: .35rem; align-content: start; min-width: 0; }
.toggle { display: flex; align-items: center; justify-content: space-between; min-height: 44px; }
.full { grid-column: 1 / -1; }
.fields.row { align-items: end; }
.preview { position: sticky; top: 5rem; }
.sample-receipt { border: 1px dashed var(--el-border-color); padding: 1rem; overflow-wrap: anywhere; white-space: pre-line; }
@media (max-width: 760px) { .settings-layout { grid-template-columns: minmax(0, 1fr); } .preview { position: static; } }
</style>
