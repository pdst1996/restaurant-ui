import http from './http'

export type Scope = 'ORDER' | 'ITEM'
export type Mode = 'PERCENT' | 'AMOUNT'
export type Change = {
  operation: 'SET' | 'REMOVE'; itemId?: number; mode?: Mode; value?: number; reason: string
  approval?: { identifier: string; password: string }
}
type Line = { id: number; name: Record<string, string>; sku: string; quantity: number; gross: number; scope?: Scope; discount: number }
type DiscountState = {
  folio: string; currency: string; decimals: number; total: number; grossSubtotal: number; discount: number
  limit: number; scope?: Scope; orderDiscount: number; editable: boolean; lines: Line[]
}
const path = (id: number) => '/order/orders/' + id + '/discounts'
export const discountApi = {
  state: (id: number) => http.get<DiscountState>(path(id)).then(r => r.data),
  change: (id: number, body: Change) => http.put<DiscountState>(path(id), body).then(r => r.data),
}
