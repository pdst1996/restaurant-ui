<script setup lang="ts">
import { Back, Delete, Refresh, Select } from '@element-plus/icons-vue'
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { isAxiosError } from 'axios'
import { ElMessage, type InputInstance } from 'element-plus'
import { discountApi, type Change, type Mode } from '@/api/discounts'
import type { ApiError } from '@/api/types'
import { useOperations, useQuery } from '@/composables/useOperations'
import OperationState from '@/components/OperationState.vue'

const props = defineProps<{ id: string }>()
const route = useRoute()
const { t, locale, money, text, errorText, confirm } = useOperations()
const { value: state, loading, error, load } = useQuery(() => discountApi.state(Number(props.id)))
const lineId = ref<number>()
const selected = computed(() => state.value?.lines.find(l => l.id === lineId.value))
const mode = ref<Mode>('PERCENT')
const amount = ref<number>()
const reason = ref('')
const failure = ref('')
const saving = ref(false)
const approval = ref(false)
const identifier = ref('')
const password = ref('')
const approver = ref<InputInstance>()
const back = computed(() => route.query.from === 'cash' ? { name: 'checkout', params: { id: props.id } }
  : route.query.from === 'waiter' ? { name: 'order-tickets', params: { id: props.id } }
    : { name: 'dashboard' })
const currentDiscount = computed(() => selected.value?.discount ?? state.value?.orderDiscount ?? 0)
const m = (value?: number) => money(value, state.value?.currency, state.value?.decimals)
const limit = computed(() => new Intl.NumberFormat(locale.value, { style: 'percent', maximumFractionDigits: 2 }).format(state.value?.limit ?? 0))
const step = computed(() => mode.value === 'PERCENT' ? 0.0001 : Math.pow(10, -(state.value?.decimals ?? 2)))

watch(() => props.id, () => {
  lineId.value = undefined
  state.value = undefined
  reset()
  void load()
}, { immediate: true })
watch([mode, amount, lineId, reason], clearApproval)
function clearApproval() { approval.value = false; identifier.value = ''; password.value = ''; failure.value = '' }
function reset() { reason.value = ''; amount.value = undefined; clearApproval() }
async function submit(operation: Change['operation']) {
  if (saving.value || !state.value?.editable) return
  if (!reason.value.trim()) { failure.value = t('ops.reasonInvalid'); return }
  if (operation === 'SET' && (typeof amount.value !== 'number' || !Number.isFinite(amount.value))) return
  if (operation === 'REMOVE' && !await confirm(t('discount.confirmRemove'))) return
  const payload: Change = { operation, itemId: lineId.value, reason: reason.value.trim() }
  if (operation === 'SET') {
    payload.mode = mode.value
    payload.value = amount.value
    if (approval.value) payload.approval = { identifier: identifier.value.trim(), password: password.value }
  }
  saving.value = true
  const id = Number(props.id)
  try {
    const updated = await discountApi.change(id, payload)
    if (id === Number(props.id)) {
      state.value = updated
      reset()
      ElMessage.success(t('ops.saved'))
    }
  } catch (cause) {
    if (id !== Number(props.id)) return
    const body = isAxiosError<ApiError>(cause) ? cause.response?.data : undefined
    const code = body?.error?.code ?? body?.errorCode
    if (code === 'DISCOUNT_APPROVAL_REQUIRED') {
      approval.value = true
      failure.value = ''
      await nextTick()
      approver.value?.focus()
    } else {
      failure.value = errorText(cause)
    }
  } finally {
    payload.approval = undefined
    password.value = ''
    saving.value = false
  }
}
</script>

<template>
  <section class="ops-page discounts">
    <div class="ops-toolbar">
      <el-button :to="back" tag="router-link" :icon="Back" round plain>{{ t('discount.back') }}</el-button>
      <el-button :disabled="saving" @click="load" :icon="Refresh" round plain>{{ t('ops.refresh') }}</el-button>
    </div>
    <h1>{{ t('discount.title') }} <template v-if="state">· {{ state.folio }}</template></h1>
    <OperationState :loading="loading" :error="error" :empty="!state" @retry="load">
      <template v-if="state">
        <dl class="summary">
          <dt>{{ t('discount.beforeTax') }}</dt><dd>{{ m(state.grossSubtotal) }}</dd>
          <dt>{{ t('discount.title') }}</dt><dd>{{ m(state.discount) }}</dd>
          <dt>{{ t('ops.total') }}</dt><dd>{{ m(state.total) }}</dd>
        </dl>
        <p v-if="!state.editable" role="status">{{ t('errorCodes.DISCOUNT_ORDER_LOCKED') }}</p>
        <p v-else-if="!state.lines.length" role="status">{{ t('discount.noItems') }}</p>
        <form v-else @submit.prevent="submit('SET')">
          <p>{{ t('discount.limit', { limit }) }}</p>
          <label>{{ t('discount.target') }}
            <el-select v-model="lineId" :disabled="saving" clearable :placeholder="t('discount.order')" :value-on-clear="() => undefined">
              <el-option v-for="line in state.lines" :key="line.id" :value="line.id"
                :label="`${line.quantity} × ${text(line.name, line.sku)} (#${line.id})`" />
            </el-select>
          </label>
          <p v-if="selected">{{ t('discount.menuPrice') }}: {{ m(selected.gross) }}</p>
          <p v-if="currentDiscount > 0">{{ t('discount.applied') }}: {{ m(currentDiscount) }}</p>
          <p v-if="state.scope && state.scope !== (lineId == null ? 'ORDER' : 'ITEM')" role="status">{{ t('errorCodes.DISCOUNT_SCOPE_CONFLICT') }}</p>
          <label>{{ t('discount.method') }}<el-select v-model="mode" :disabled="saving">
            <el-option value="PERCENT" :label="t('discount.percent')" /><el-option value="AMOUNT" :label="t('ops.amount')" />
          </el-select></label>
          <label>{{ t(mode === 'PERCENT' ? 'discount.percent' : 'ops.amount') }}
            <el-input v-model.number="amount" :min="step" :step="step" :max="mode === 'PERCENT' ? 100 : undefined"
              type="number" required :disabled="saving" />
          </label>
          <label>{{ t('ops.reason') }}<el-input v-model.trim="reason" maxlength="500" required :disabled="saving" type="textarea" /></label>
          <fieldset v-if="approval" :disabled="saving">
            <legend>{{ t('discount.approval') }}</legend>
            <p>{{ t('errorCodes.DISCOUNT_APPROVAL_REQUIRED') }}</p>
            <label>{{ t('discount.identifier') }}<el-input ref="approver" v-model.trim="identifier" maxlength="255" autocomplete="off" required /></label>
            <label>{{ t('discount.password') }}<el-input v-model="password" type="password" autocomplete="off" maxlength="72" required /></label>
          </fieldset>
          <p v-if="failure" role="alert">{{ failure }}</p>
          <div class="ops-toolbar">
            <el-button native-type="submit" :disabled="saving || (state.scope != null && state.scope !== (lineId == null ? 'ORDER' : 'ITEM'))" type="primary" :icon="Select" round>
              {{ t(approval ? 'discount.authorize' : 'discount.apply') }}
            </el-button>
            <el-button v-if="currentDiscount > 0 && state.scope === (lineId == null ? 'ORDER' : 'ITEM')"
              :disabled="saving" @click="submit('REMOVE')" type="danger" :icon="Delete" round plain>{{ t('discount.remove') }}</el-button>
          </div>
        </form>
      </template>
    </OperationState>
  </section>
</template>

<style scoped>
.discounts form, fieldset, label { display: grid; gap: .5rem; max-width: 34rem; }
.discounts form { gap: .75rem; }
fieldset { padding: .75rem; border: 1px solid var(--el-border-color); border-radius: .5rem; }
.summary { display: grid; grid-template-columns: 1fr auto; gap: .4rem; max-width: 34rem; }
.summary dd { margin: 0; text-align: end; }
</style>
