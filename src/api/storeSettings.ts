import http from '@/api/http'

export type StoreSection = 'general' | 'regional' | 'billing' | 'payments' | 'orders' | 'kitchen' |
  'tables' | 'inventory' | 'cash' | 'receipt' | 'hours'
export type PaymentMethod = 'CASH' | 'CARD' | 'TRANSFER'
export type Provider = 'CASH' | 'SIMULATED'
export type Regional = {
  currency: string
  symbol: string
  symbolPosition: 'BEFORE' | 'AFTER'
  groupSeparator: string
  decimalSeparator: string
  decimals: number
  language: 'es' | 'en'
}
export type Receipt = {
  header: string; footer: string; taxBreakdown: boolean; showSuggestedTips: boolean; paperMm: number
}
export type StoreFormat = {
  businessName: string
  timeZone: string
  dateStyle: 'SHORT' | 'MEDIUM' | 'LONG'
  timeStyle: 'H12' | 'H24'
  regional: Regional
  receipt: Receipt
  suggestedTips: number[]
  tipRequired: boolean
  methods: Partial<Record<PaymentMethod, Provider>>
  methodLabels?: Partial<Record<PaymentMethod, Record<string, string>>>
  partial: boolean
  orderTypes: ('TABLE' | 'TAKEOUT' | 'DELIVERY')[]
  tablesEnabled?: boolean
  requireTable?: boolean
  requireCustomer?: boolean
  autoKitchen?: boolean
  allowAfterServed?: boolean
}
export type StoreSettingsSnapshot = {
  version: number
  settings: Record<StoreSection, Record<string, unknown>>
}

export const storeSettingsApi = {
  format: () => http.get<StoreFormat>('/store/format').then((response) => response.data),
  get: () => http.get<StoreSettingsSnapshot>('/store/settings').then((response) => response.data),
  update: (section: StoreSection, version: number, document: Record<string, unknown>) =>
    http.put<StoreSettingsSnapshot>('/store/settings/' + section, document, { params: { version } })
      .then((response) => response.data),
}
