import http from './http'
import type { PaymentMethod } from './storeSettings'

export const methods: PaymentMethod[] = ['CASH', 'CARD', 'TRANSFER']
export const movementTypes = ['IN', 'OUT', 'EXPENSE', 'TIP_PAYOUT', 'CORRECTION_IN', 'CORRECTION_OUT'] as const
export type MovementType = typeof movementTypes[number]
type Amounts = Partial<Record<PaymentMethod, number>>
export type Register = { id: number; name: string; active: boolean }
export type CashMovement = { id: number; type: MovementType; amount: number; reason: string; proof?: string; actorId: number; at: string }
type MethodTotal = { collected: number; tips: number; refunded: number; refundedTips: number; expected: number }
type Totals = { methods: Record<PaymentMethod, MethodTotal>; cashMovements: number; cancelledOrders: number; discounts: number }
type Closing = { totals: Totals; counted: Amounts; differences: Amounts; note?: string }
export type ShiftSummary = { id: number; register: Register; openedBy: number; openedAt: string; closedAt?: string; currency: string; decimals: number; timeZone: string; cashDifference?: number }
export type Shift = ShiftSummary & { initialFloat: number; closedBy?: number; blind: boolean; own: boolean; totals?: Totals; closing?: Closing; movements: CashMovement[]; pendingOrders: number[] }
type Panel = { registers: Register[]; current?: Shift; suggestedFloat: number; required: boolean; blind: boolean }
export type HistoryFilters = { registerId?: number; userId?: number; fromDay?: string; toDay?: string; closed?: boolean; page: number }
const base = '/cash'
export const cashApi = {
  panel: () => http.get<Panel>(base + '/panel').then(r => r.data),
  get: (id: number) => http.get<Shift>(base + '/shifts/' + id).then(r => r.data),
  history: (params: HistoryFilters) => http.get<{ shifts: ShiftSummary[]; total: number }>(base + '/shifts', { params }).then(r => r.data),
  open: (registerId: number, initialFloat: number) => http.post<Shift>(base + '/shifts', { registerId, initialFloat }).then(r => r.data),
  close: (id: number, counted: Amounts, note: string, acknowledgePending: boolean) =>
    http.post<Shift>(base + '/shifts/' + id + '/close', { counted, note, acknowledgePending }).then(r => r.data),
  move: (id: number, body: { type: MovementType; amount: number; reason: string; proof?: string }) =>
    http.post<Shift>(base + '/shifts/' + id + '/movements', body).then(r => r.data),
  registers: () => http.get<Register[]>(base + '/registers').then(r => r.data),
  saveRegister: (body: { name: string; active: boolean }, id?: number) =>
    (id ? http.put<Register>(base + '/registers/' + id, body) : http.post<Register>(base + '/registers', body)).then(r => r.data),
}
