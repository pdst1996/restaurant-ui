import http from './http'
import type { PaymentMethod } from './storeSettings'

export const reportKinds = ['SALES', 'METHODS', 'WAITERS', 'ITEMS', 'CATEGORIES', 'PEAK',
  'KITCHEN', 'ADJUSTMENTS', 'TABLES', 'STOCK', 'INVENTORY', 'SHIFTS'] as const
export type ReportKind = typeof reportKinds[number]
export type ReportFilter = {
  from?: string; to?: string; shift?: number; waiter?: number; station?: number; method?: PaymentMethod
  type?: 'TABLE' | 'TAKEOUT' | 'DELIVERY'; granularity?: 'DAY' | 'WEEK' | 'MONTH';
  sort?: string; direction?: 'ASC' | 'DESC'; page: number; size: number
}
type Option = { id: number; name: string }
export type Catalog = { reports: ReportKind[]; waiters: Option[]; stations: Option[]; shifts: Option[]; ownOnly: boolean; timeZone: string }
export type ReportRow = Record<string, string | number | null | undefined>
type Report = { columns: string[]; rows: ReportRow[]; kpis: ReportRow[]; total: number; timeZone: string }

export const reportApi = {
  catalog: () => http.get<Catalog>('/reports/catalog').then(r => r.data),
  report: (kind: ReportKind, params: ReportFilter) => http.get<Report>('/reports/' + kind, { params }).then(r => r.data),
  csv: (kind: ReportKind, params: ReportFilter) =>
    http.get<Blob>('/reports/' + kind + '/export', { params, responseType: 'blob' }).then(r => r.data),
}
