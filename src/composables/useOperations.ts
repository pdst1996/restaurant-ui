import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { isAxiosError } from 'axios'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useI18n } from 'vue-i18n'
import type { ApiError } from '@/api/types'
import { operations, type Query } from '@/api/operations'
import { formatDate, formatMoney, useStoreSettings } from './useStoreSettings'
import { localizedText } from '@/locales/nls'

export function useOperations() {
  const { t, te, locale } = useI18n()
  const store = useStoreSettings()
  const money = (value?: number | null, currency?: string, decimals?: number) =>
    formatMoney(value ?? 0, locale.value, store.format?.regional, currency, decimals)
  const date = (value?: string | null) => value ? formatDate(value, locale.value, store.format) : '—'
  const errorText = (error: unknown) => {
    const body = isAxiosError<ApiError>(error) ? error.response?.data : undefined
    const code = body?.error?.code ?? body?.errorCode
    const key = 'errorCodes.' + code
    return code && te(key) ? t(key) : body?.errorMessage?.[locale.value] || body?.errorMessage?.es || t('errors.apiError')
  }
  const text = (values?: Record<string, string>, fallback = '') =>
    localizedText(values, locale.value, store.format?.regional.language ?? 'es', fallback)
  const reason = async (title: string, maxLength = 500) => {
    try {
      const result = await ElMessageBox.prompt(t('ops.reason'), title, {
        confirmButtonText: t('ops.confirm'), cancelButtonText: t('common.cancel'),
        inputValidator: (value) => !!value?.trim() && value.trim().length <= maxLength ||
          (maxLength === 500 ? t('ops.reasonInvalid') : t('kitchen.reasonLimit', { n: maxLength })),
      })
      return result.value.trim()
    } catch {
      return undefined
    }
  }
  const confirm = async (message: string) => {
    try {
      await ElMessageBox.confirm(message, t('ops.confirm'), {
        type: 'warning', confirmButtonText: t('ops.confirm'), cancelButtonText: t('common.cancel'),
      })
      return true
    } catch {
      return false
    }
  }
  return { t, locale, money, date, errorText, reason, confirm, text }
}

export function useQuery<T>(fetch: () => Promise<T>) {
  const value = shallowRef<T>()
  const error = shallowRef<unknown>()
  const loading = ref(false)
  let version = 0

  async function load() {
    const request = ++version
    loading.value = true
    error.value = undefined
    try {
      const result = await fetch()
      if (version === request) value.value = result
    } catch (cause) {
      if (version === request) error.value = cause
    } finally {
      if (version === request) loading.value = false
    }
  }
  onScopeDispose(() => { version++ })
  return { value, error, loading, load }
}

export function usePaged<T>(path: string, filters: () => Query, size = 20) {
  const page = ref(1)
  const query = useQuery(async () => {
    const params = filters()
    const [rows, total] = await Promise.all([
      operations.list<T>(path, { ...params, page: page.value - 1, size }),
      operations.count(path, params),
    ])
    return { rows, total }
  })
  const rows = computed(() => query.value.value?.rows ?? [])
  const total = computed(() => query.value.value?.total ?? 0)
  watch(filters, () => {
    if (page.value === 1) void query.load()
    else page.value = 1
  })
  watch(page, () => { void query.load() })
  watch(total, (count) => { page.value = Math.min(page.value, Math.max(1, Math.ceil(count / size))) })
  void query.load()
  return { ...query, rows, total, page, size }
}

export function useMutation() {
  const { t, errorText } = useOperations()
  const saving = ref(false)
  const failure = ref('')
  async function run<T>(action: () => Promise<T>, success = true) {
    if (saving.value) return undefined
    saving.value = true
    failure.value = ''
    try {
      const result = await action()
      if (success) ElMessage.success(t('ops.saved'))
      return result
    } catch (cause) {
      failure.value = errorText(cause)
      return undefined
    } finally {
      saving.value = false
    }
  }
  return { saving, failure, run }
}
