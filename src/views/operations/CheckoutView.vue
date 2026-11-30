<script setup lang="ts">
import { Back, CreditCard, PriceTag, Printer, Refresh, RefreshLeft, Wallet } from '@element-plus/icons-vue'
import { computed, ref, watch } from 'vue'
import { isAxiosError } from 'axios'
import { ElMessage } from 'element-plus'
import { operations, type Payment, type PaymentInput } from '@/api/operations'
import { useMutation, useOperations, useQuery } from '@/composables/useOperations'
import OperationState from '@/components/OperationState.vue'
import { useAuthStore } from '@/stores/auth'
import { pinia } from '@/stores'
import { useStoreSettings } from '@/composables/useStoreSettings'
import type { PaymentMethod } from '@/api/storeSettings'

const props = defineProps<{ id: string }>()
const auth = useAuthStore(pinia)
const { t, locale, date, money: baseMoney, reason, confirm, errorText, text } = useOperations()
const store = useStoreSettings()
const orderId = computed(() => Number(props.id))
const { value, loading, error, load } = useQuery(async () => {
  const id = orderId.value
  const [order, balance] = await Promise.all([operations.order(id), operations.balance(id)])
  return order ? { order, balance } : undefined
})
const { saving, failure, run } = useMutation()
const submitting = ref(false)
const formError = ref('')
const method = ref<PaymentInput['method']>('CASH')
const amount = ref<number>()
const tip = ref<number | undefined>(0)
const cashReceived = ref<number>()
const outcome = ref<NonNullable<PaymentInput['mockOutcome']>>('APPROVE')
type Attempt = { key: string; body: PaymentInput }
const attempt = ref<Attempt>()
const storageKey = (id: number) => 'restaurant.payment-attempt.' + id

function savedAttempt(id: number): Attempt | undefined {
  try {
    const result = JSON.parse(sessionStorage.getItem(storageKey(id)) ?? 'null') as Attempt | null
    return result?.body.orderId === id && result.key ? result : undefined
  } catch {
    return undefined
  }
}
watch(orderId, (id) => {
  formError.value = ''
  failure.value = ''
  attempt.value = savedAttempt(id)
  amount.value = undefined
  tip.value = 0
  cashReceived.value = undefined
  method.value = (Object.keys(store.format?.methods ?? {})[0] ?? 'CASH') as PaymentMethod
  outcome.value = 'APPROVE'
  void load()
}, { immediate: true })

const decimals = computed(() => value.value?.balance.decimals ?? store.format?.regional.decimals ?? 2)
const units = computed(() => 10 ** decimals.value)
const toMinor = (number: number) => Math.round(number * units.value)
const available = computed(() => Math.max(0, toMinor(value.value?.balance.balance ?? 0) -
  toMinor(value.value?.balance.pending ?? 0)) / units.value)
const money = (amount?: number | null) => baseMoney(amount, value.value?.balance.currency, decimals.value)
const methods = computed(() => Object.keys(store.format?.methods ??
  { CASH: true, CARD: true, TRANSFER: true }) as PaymentMethod[])
watch(methods, (allowed) => {
  if (!allowed.includes(method.value) && allowed[0]) method.value = allowed[0]
}, { immediate: true })
const receipt = computed(() => store.format?.receipt)
const tipLabel = (rate: number) => new Intl.NumberFormat(locale.value, { style: 'percent', maximumFractionDigits: 2 }).format(rate)
function suggestTip(rate: number) {
  tip.value = toMinor((value.value?.balance.total ?? 0) * rate) / units.value
}
const closed = computed(() => value.value?.order.status === 'PAID')
const containsMock = computed(() => value.value?.order.payments?.some(p => p.externalReference?.startsWith('mock-') && p.status === 'COMPLETED'))
const payable = computed(() => value.value?.order.status === 'SERVED' && (available.value > 0 || !!attempt.value))
const canClose = computed(() => auth.can('orders:complete') && value.value?.order.status === 'SERVED' &&
    value.value.balance.balance === 0 && !value.value.balance.pending && !!value.value.order.items?.length && !attempt.value)

function lineName(names?: Record<string, string>, fallback?: string) {
  return text(names, fallback || '—')
}
function methodName(method?: PaymentMethod) {
  return method ? text(store.format?.methodLabels?.[method], t('ops.method.' + method)) : '—'
}

function clearAttempt(transaction: Attempt) {
  sessionStorage.removeItem(storageKey(transaction.body.orderId))
  if (attempt.value?.key === transaction.key) attempt.value = undefined
}

async function pay() {
  if (submitting.value || saving.value) return
  formError.value = ''
  if (!attempt.value) {
    const principal = store.format?.partial === false ? available.value : amount.value ?? available.value
    const gratuity = tip.value ?? 0
    const changeCents = method.value === 'CASH'
      ? toMinor(cashReceived.value ?? 0) - toMinor(principal) - toMinor(gratuity)
      : 0
    if (!Number.isFinite(principal) || principal <= 0 || principal > available.value ||
        !Number.isFinite(gratuity) || gratuity < 0 || (store.format?.tipRequired && gratuity === 0) || changeCents < 0) {
      formError.value = t('ops.invalidPayment')
      return
    }
    const transaction = {
      key: crypto.randomUUID(),
      body: { orderId: orderId.value, amount: principal, tip: gratuity, method: method.value,
        cashReceived: method.value === 'CASH' ? cashReceived.value : undefined,
        mockOutcome: method.value !== 'CASH' ? outcome.value : undefined },
    }
    sessionStorage.setItem(storageKey(orderId.value), JSON.stringify(transaction))
    attempt.value = transaction
  }
  const transaction = attempt.value
  submitting.value = true
  try {
    const payment = await operations.pay(transaction.body, transaction.key)
    clearAttempt(transaction)
    if (orderId.value !== transaction.body.orderId) return
    amount.value = undefined
    tip.value = 0
    cashReceived.value = undefined
    if (payment.status === 'FAILED') ElMessage.warning(t('ops.paymentDeclined'))
    else if (payment.status === 'PENDING') ElMessage.info(t('ops.paymentPending'))
    else ElMessage.success(payment.change != null ? t('ops.paymentCashSaved', { change: money(payment.change) }) : t('ops.saved'))
    await load()
  } catch (cause) {
    const status = isAxiosError(cause) ? cause.response?.status : undefined
    if (status && [400, 404, 409, 422].includes(status)) {
      clearAttempt(transaction)
      await load()
    }
    formError.value = errorText(cause)
  } finally {
    submitting.value = false
  }
}

async function refund(payment: Payment) {
  if (!payment.id || submitting.value) return
  const why = await reason(t(payment.status === 'PENDING' ? 'ops.voidPayment' : 'ops.refund'))
  if (why && await run(() => operations.refund(payment.id!, why))) await load()
}

async function closeOrder() {
  if (!canClose.value || submitting.value || !await confirm(t('ops.confirmComplete'))) return
  if (await run(() => operations.complete(orderId.value))) await load()
}

function printReceipt() { window.print() }
</script>

<template>
  <section class="ops-page checkout">
    <div class="ops-toolbar checkout-controls">
      <el-button :to="{ name: 'cash' }" tag="router-link" :icon="Back" round plain>{{ t('ops.backToCash') }}</el-button>
      <el-button v-if="auth.can('shifts:open') || auth.can('shifts:view_all')" :to="{ name: 'cash-shifts' }" tag="router-link" :icon="Wallet" round plain>{{ t('shift.title') }}</el-button>
      <el-button :disabled="submitting || saving" @click="load" :icon="Refresh" round plain>{{ t('ops.refresh') }}</el-button>
      <el-button v-if="value?.order.status === 'SERVED' && auth.can('discounts:apply') && !attempt && !submitting"
        :to="{ name: 'discounts', params: { id }, query: { from: 'cash' } }" tag="router-link" :icon="PriceTag" round plain>{{ t('discount.title') }}</el-button>
      <el-button v-if="closed" type="primary" @click="printReceipt" :icon="Printer" round>{{ t('ops.printReceipt') }}</el-button>
    </div>
    <h1 class="checkout-controls">{{ t('ops.checkout') }}</h1>
    <OperationState :loading="loading" :error="error" :empty="!value" @retry="load">
      <template v-if="value">
        <article class="receipt" :style="{ '--paper': (receipt?.paperMm ?? 80) + 'mm' }">
          <header>
            <strong v-if="store.format?.businessName">{{ store.format.businessName }}</strong>
            <p v-if="receipt?.header" class="receipt-copy">{{ receipt.header }}</p>
            <h2>{{ t(closed ? 'ops.receipt' : 'ops.orderSummary') }} · {{ value.order.orderNumber }}</h2>
            <p>{{ date(value.order.createdAt) }} · {{ t('ops.status.' + value.order.status) }}</p>
            <p v-if="value.order.customer">{{ value.order.customer }}</p>
          </header>
          <ul class="receipt-lines">
            <li v-for="line in value.order.items?.filter((item) => !item.cancellationReason)" :key="line.id">
              <span>{{ line.quantity }} × {{ lineName(line.item?.displayName, line.item?.sku) }}</span>
              <span>{{ money((line.quantity ?? 0) * (line.unitPrice ?? 0)) }}</span>
            </li>
          </ul>
          <dl class="receipt-totals">
            <template v-if="value.balance.discount">
              <dt>{{ t('discount.beforeTax') }}</dt><dd>{{ money(value.balance.grossSubtotal) }}</dd>
              <dt>{{ t('discount.title') }}</dt><dd>{{ money(-value.balance.discount) }}</dd>
            </template>
            <dt>{{ t('ops.subtotal') }}</dt><dd>{{ money(value.balance.subtotal) }}</dd>
            <template v-if="receipt?.taxBreakdown !== false">
              <template v-if="value.balance.taxes?.length">
                <template v-for="(tax, index) in value.balance.taxes" :key="index">
                  <dt>{{ tax.name }}</dt><dd>{{ money(tax.amount) }}</dd>
                </template>
              </template>
              <template v-else><dt>{{ t('ops.tax') }}</dt><dd>{{ money(value.balance.tax) }}</dd></template>
            </template>
            <template v-if="value.balance.serviceCharge">
              <dt>{{ t('settings.serviceCharge') }}</dt><dd>{{ money(value.balance.serviceCharge) }}</dd>
            </template>
            <dt>{{ t('ops.total') }}</dt><dd>{{ money(value.balance.total) }}</dd>
            <dt>{{ t('ops.tips') }}</dt><dd>{{ money(value.balance.tip) }}</dd>
            <dt>{{ t('ops.paid') }}</dt><dd>{{ money(value.balance.paid) }}</dd>
            <template v-if="value.balance.pending">
              <dt>{{ t('ops.reserved') }}</dt><dd>{{ money(value.balance.pending) }}</dd>
            </template>
            <dt><strong>{{ t('ops.balance') }}</strong></dt><dd><strong>{{ money(value.balance.balance) }}</strong></dd>
          </dl>
          <p v-if="containsMock" class="mock-label">{{ t('ops.mockReceipt') }}</p>
          <p v-if="receipt?.showSuggestedTips && store.format?.suggestedTips.length">
            {{ t('settings.suggestedTips') }}: {{ store.format.suggestedTips.map(tipLabel).join(' · ') }}
          </p>
          <p v-if="receipt?.footer" class="receipt-copy">{{ receipt.footer }}</p>
          <p v-if="closed">{{ t('ops.notInvoice') }}</p>
          <section v-if="closed" class="print-payments">
            <h3>{{ t('ops.payments') }}</h3>
            <p v-for="payment in value.order.payments?.filter(p => p.status === 'COMPLETED')" :key="payment.id">
              {{ methodName(payment.method) }} · {{ money(payment.amount) }}
              <span v-if="payment.tip"> + {{ money(payment.tip) }} {{ t('ops.tips') }}</span>
              <span v-if="payment.change != null"> · {{ t('ops.change') }}: {{ money(payment.change) }}</span>
            </p>
          </section>
        </article>

        <div class="checkout-controls">
          <el-alert v-if="failure || formError" class="ops-error" :title="failure || formError" type="error" :closable="false" show-icon />
          <el-button v-if="canClose" class="close-order" type="success" :loading="saving" :disabled="submitting" @click="closeOrder">
            {{ t('ops.complete') }}
          </el-button>
          <section v-if="(payable || attempt) && auth.can('payments:create')">
            <h2>{{ t('ops.addPayment') }}</h2>
            <el-alert v-if="attempt && !submitting" :title="t('ops.retryPaymentNotice')" type="warning" :closable="false" />
            <el-form label-position="top" :disabled="submitting || saving" @submit.prevent="pay">
              <div v-if="!attempt" class="ops-form-grid">
                <el-form-item :label="t('ops.amount')" required>
                  <el-input-number v-model="amount" :placeholder="String(available)" :min="1 / units" :max="available"
                    :precision="decimals" :step="1 / units" :disabled="store.format?.partial === false" />
                </el-form-item>
                <el-form-item :label="t('ops.tips')" :required="store.format?.tipRequired">
                  <el-input-number v-model="tip" :min="0" :precision="decimals" :step="1 / units" />
                  <div class="suggestions">
                    <el-button v-for="rate in store.format?.suggestedTips" :key="rate" @click="suggestTip(rate)">{{ tipLabel(rate) }}</el-button>
                  </div>
                </el-form-item>
                <el-form-item :label="t('ops.paymentMethod')" required>
                  <el-select v-model="method">
                    <el-option v-for="option in methods" :key="option" :label="methodName(option)" :value="option" />
                  </el-select>
                </el-form-item>
                <el-form-item v-if="method === 'CASH'" :label="t('ops.cashReceived')" required>
                  <el-input-number v-model="cashReceived" :min="0" :precision="decimals" :step="1 / units" />
                </el-form-item>
                <el-form-item v-else :label="t('ops.mockOutcome')">
                  <el-select v-model="outcome">
                    <el-option v-for="option in ['APPROVE', 'DECLINE', 'PENDING']" :key="option" :label="t('ops.mock.' + option)" :value="option" />
                  </el-select>
                </el-form-item>
              </div>
              <div class="ops-actions">
                <el-button type="primary" native-type="submit" :loading="submitting" :icon="CreditCard" round>{{ t(attempt ? 'ops.retryPayment' : 'ops.addPayment') }}</el-button>
              </div>
            </el-form>
          </section>

          <h2>{{ t('ops.payments') }}</h2>
          <el-empty v-if="!value.order.payments?.length" :description="t('ops.empty')" />
          <el-table v-else :data="value.order.payments" row-key="id">
            <el-table-column :label="t('ops.paymentMethod')" min-width="135">
              <template #default="{ row }">{{ methodName(row.method) }}</template>
            </el-table-column>
            <el-table-column :label="t('ops.paymentState')" min-width="135">
              <template #default="{ row }">
                <el-tag :type="row.status === 'COMPLETED' ? 'success' : row.status === 'FAILED' ? 'danger' : 'warning'">
                  {{ t('ops.paymentStatus.' + row.status) }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column :label="t('ops.amount')" min-width="115"><template #default="{ row }">{{ money(row.amount) }}</template></el-table-column>
            <el-table-column :label="t('ops.tips')" min-width="110"><template #default="{ row }">{{ money(row.tip) }}</template></el-table-column>
            <el-table-column :label="t('ops.change')" min-width="110"><template #default="{ row }">{{ row.change == null ? '—' : money(row.change) }}</template></el-table-column>
            <el-table-column :label="t('ops.date')" min-width="150"><template #default="{ row }">{{ date(row.createdAt) }}</template></el-table-column>
            <el-table-column v-if="auth.can('payments:refund')" :label="t('ops.actions')" min-width="130">
              <template #default="{ row }">
                <el-button v-if="row.status === 'COMPLETED' || row.status === 'PENDING'" type="danger" text
                  :disabled="saving || submitting" @click="refund(row)" :icon="RefreshLeft">{{ t(row.status === 'PENDING' ? 'ops.voidPayment' : 'ops.refund') }}</el-button>
                <span v-else-if="row.refundReason">{{ row.refundReason }}</span>
              </template>
            </el-table-column>
          </el-table>
        </div>
      </template>
    </OperationState>
  </section>
</template>

<style scoped>
.receipt { border: 1px solid var(--el-border-color); border-radius: .75rem; max-width: 42rem; padding: 1rem; margin-bottom: 1.5rem; }
.receipt-lines { padding: 0; }
.receipt-copy { white-space: pre-line; overflow-wrap: anywhere; }
.suggestions { display: flex; gap: .4rem; flex-wrap: wrap; margin-top: .4rem; }
.suggestions :deep(.el-button) { margin: 0; min-height: 44px; }
.receipt-lines li { display: flex; justify-content: space-between; gap: 1rem; }
.receipt-totals { display: grid; grid-template-columns: 1fr auto; gap: .25rem 1rem; }
.receipt-totals dd { margin: 0; text-align: right; }
.close-order { margin-bottom: 1rem; }
.mock-label { font-weight: 700; }
.print-payments { display: none; }
@media print {
  :global(body *) { visibility: hidden; }
  .receipt, .receipt :deep(*) { visibility: visible; }
  .receipt { position: absolute; left: 0; top: 0; border: 0; max-width: var(--paper); width: 100%; color: black; }
  .checkout-controls { display: none; }
  .print-payments { display: block; }
}
</style>
