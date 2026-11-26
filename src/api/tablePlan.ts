import http from '@/api/http'
import type { FloorRequest, FloorResponse, OrderResponse, TableRequest, TableResponse } from './types'
import type { OrderStatus } from './operations'

export const tableStatuses = ['FREE', 'OCCUPIED', 'RESERVED', 'CLEANING', 'OUT_OF_SERVICE'] as const
export type TableStatus = typeof tableStatuses[number]
export type MapTable = Omit<TableResponse, 'status'> & { status: TableStatus; active?: boolean }
export type Account = { id: number; number: string; waiter: string; total: number; currency: string; decimals: number; status: OrderStatus; own: boolean }
export type Seat = { table: MapTable; occupiedSince?: string; account?: Account; primary: boolean }
export type Plan = { zones: FloorResponse[]; seats: Seat[]; enabled: boolean; alertMinutes: number }

const base = '/table-plan'
export const tablePlanApi = {
  get: () => http.get<Plan>(base).then(r => r.data),
  save: (body: TableRequest, id?: number) => (id ? http.put<MapTable>(base + '/tables/' + id, body)
    : http.post<MapTable>(base + '/tables', body)).then(r => r.data),
  status: (id: number, status: TableStatus) => http.put<MapTable>(base + '/tables/' + id + '/status', { status }).then(r => r.data),
  active: (id: number, active: boolean) => http.put<MapTable>(base + '/tables/' + id + '/active', { active }).then(r => r.data),
  position: (id: number, x: number, y: number) => http.put<MapTable>(base + '/tables/' + id + '/position', { x, y }).then(r => r.data),
  zone: (body: FloorRequest, id?: number) => (id ? http.put<FloorResponse>(base + '/zones/' + id, body)
    : http.post<FloorResponse>(base + '/zones', body)).then(r => r.data),
  removeZone: (id: number) => http.delete(base + '/zones/' + id).then(() => true),
  transfer: (id: number, tableId: number, type: 'move' | 'join') =>
    http.post<OrderResponse>(base + '/orders/' + id + '/' + type, { tableId }).then(r => r.data),
}
