import http from '@/api/http'
import type { Balance } from './operations'
import type { OrderResponse } from './types'
import type { Ticket } from './kitchen'

export type OrderType = 'TABLE' | 'TAKEOUT' | 'DELIVERY'
export type Choice = { group: string; option: string }
export type PosLine = { itemId: number; sizeId: number; quantity: number; notes?: string; modifiers: Choice[] }
export type PosWaiter = { id: number; name: string }
export type PosSave = { draftId: string; type: OrderType; waiterId?: number; tableId?: number; customer?: string
  notes?: string; allergyIds?: number[]; otherAllergies?: string; send: boolean; expectedTotal?: number; lines: PosLine[] }
export type PosEditor = { order: OrderResponse; tickets: Ticket[]
  totals: Pick<Balance, 'currency' | 'decimals' | 'subtotal' | 'tax' | 'discount' | 'serviceCharge' | 'total'> }
export const posApi = {
  quote: (lines: PosLine[]) => http.post<Balance>('/pos/quote', { lines }).then((response) => response.data),
  save: (data: PosSave) => http.post<OrderResponse>('/pos/orders', data).then((response) => response.data),
  waiters: () => http.get<PosWaiter[]>('/pos/waiters').then((response) => response.data),
  editor: (id: number) => http.get<PosEditor>('/pos/orders/' + id).then((response) => response.data),
}
