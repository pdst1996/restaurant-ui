import http from './http'

export const adjustmentKinds = ['IN', 'OUT', 'WASTE'] as const
export type AdjustKind = typeof adjustmentKinds[number]
export type Tracking = { unit: string; unitsPerSale: number; lowAt: number }
export type Stock = Tracking & { itemId: number; name: Record<string, string>; sku: string; onHand: number; low: boolean; soldOut: boolean }
export type Movement = { id: number; kind: AdjustKind | 'CONSUMPTION'; delta: number; balance: number; unit: string; reason?: string; actorId?: number; orderItemId?: number; at: string }
const base = '/inventory/stock'
export const inventoryApi = {
  list: (low: boolean, page: number) => http.get<{ items: Stock[]; total: number; enabled: boolean }>(base, { params: { low, page } }).then(r => r.data),
  track: (id: number, body: Tracking) => http.put<Stock>(base + '/' + id, body).then(r => r.data),
  movements: (id: number, page: number) => http.get<{ movements: Movement[]; total: number }>(`${base}/${id}/movements`, { params: { page } }).then(r => r.data),
  adjust: (id: number, body: { kind: AdjustKind; quantity: number; reason: string }) =>
    http.post<Stock>(`${base}/${id}/movements`, body).then(r => r.data),
}
