import { defineStore } from 'pinia'
import { shallowRef, watch } from 'vue'
import { storeSettingsApi, type Regional, type StoreFormat } from '@/api/storeSettings'
import { useAuthStore } from '@/stores/auth'
import { pinia } from '@/stores'

const useStoreSettingsCache = defineStore('store-settings', () => {
  const auth = useAuthStore()
  const format = shallowRef<StoreFormat>()
  let inFlight: Promise<void> | undefined
  let request = 0

  function load(force = false): Promise<void> {
    if (!auth.token || (!force && format.value)) return Promise.resolve()
    if (!force && inFlight) return inFlight
    const id = ++request
    const token = auth.token
    inFlight = storeSettingsApi.format().then((result) => {
      if (id === request && token === auth.token) format.value = result
    }).catch(() => {
      // No guessed currency when settings are unavailable. Retry on next load.
    }).finally(() => {
      if (id === request) inFlight = undefined
    })
    return inFlight
  }

  watch(() => auth.token, () => {
    request++
    inFlight = undefined
    format.value = undefined
    if (auth.token) queueMicrotask(() => { void load() })
  }, { immediate: true, flush: 'sync' })
  return { format, load }
})

export function useStoreSettings() {
  return useStoreSettingsCache(pinia)
}

export function formatMoney(value: number, locale: string, regional?: Regional, currency?: string, decimals?: number) {
  const scale = decimals ?? regional?.decimals
  const precision = scale == null ? {} : { minimumFractionDigits: scale, maximumFractionDigits: scale }
  if (currency && currency !== regional?.currency) {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, ...precision }).format(value)
  }
  const parts = new Intl.NumberFormat(locale, { ...precision, useGrouping: true }).formatToParts(value)
  if (!regional) return parts.map((part) => part.value).join('')
  const negative = parts.find((part) => part.type === 'minusSign')?.value ?? ''
  const number = parts.filter((part) => part.type !== 'minusSign').map((part) =>
    part.type === 'group' ? regional.groupSeparator : part.type === 'decimal' ? regional.decimalSeparator : part.value,
  ).join('')
  return negative + (regional.symbolPosition === 'BEFORE'
    ? regional.symbol + number : number + '\u00a0' + regional.symbol)
}

export function formatDate(value: string, locale: string, format?: StoreFormat) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  const dateStyles = { SHORT: 'short', MEDIUM: 'medium', LONG: 'long' } as const
  return new Intl.DateTimeFormat(locale, {
    dateStyle: dateStyles[format?.dateStyle ?? 'SHORT'],
    timeStyle: 'short',
    timeZone: format?.timeZone,
    hourCycle: format?.timeStyle === 'H12' ? 'h12' : format?.timeStyle === 'H24' ? 'h23' : undefined,
  }).format(date)
}
