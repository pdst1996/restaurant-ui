import http from '@/api/http'
import type { OrderResponse, OrderItemResponse } from './types'
import type { PosLine } from './pos'
import type { Balance } from './operations'

export const ticketStatuses = ['PENDING', 'PREPARING', 'READY', 'DELIVERED', 'CANCELLED'] as const
export type TicketStatus = typeof ticketStatuses[number]
export type StationInput = { code: string; name: Record<string, string>; color: string; active: boolean; displayOrder: number }
export type Station = StationInput & { id: number; label: string }
export type Ticket = {
  id: number; orderId: number; orderNumber: string; folio: string; round: number; station: Station
  table?: string; notes?: string; allergies: string[]; status: TicketStatus
  createdAt: string; updatedAt: string; startedAt?: string; readyAt?: string; deliveredAt?: string; cancelledAt?: string
  createdBy?: number; cancellationReason?: string
  items: { id: number; name: string; quantity: number; size: string; attributes: string[]
    modifiers: string[]; notes?: string; cancellationReason?: string }[]
}
export type KitchenBoard = { tickets: Ticket[]; lateMinutes: number; preparationMinutes: number; sound: boolean; paperMm: number }
export type Cook = { id: number; name: string }

export const kitchenApi = {
  board: ({ stationId, statuses, page }: { stationId?: number; statuses: TicketStatus[]; page: number }) =>
    http.get<KitchenBoard>('/kitchen/board', {
      params: { stationId, status: statuses.join(',') || undefined, page },
    }).then((r) => r.data),
  myStations: () => http.get<Station[]>('/kitchen/my-stations').then((r) => r.data),
  stations: () => http.get<Station[]>('/kitchen/stations').then((r) => r.data),
  cooks: () => http.get<Cook[]>('/kitchen/cooks').then((r) => r.data),
  assignments: (id: number) => http.get<number[]>(`/kitchen/stations/${id}/assignments`).then((r) => r.data),
  assign: (id: number, userIds: number[]) =>
    http.put<number[]>(`/kitchen/stations/${id}/assignments`, { userIds }).then((r) => r.data),
  save: (body: StationInput, id?: number) => (id
    ? http.put<Station>(`/kitchen/stations/${id}`, body) : http.post<Station>('/kitchen/stations', body)).then((r) => r.data),
  deactivate: (id: number) => http.delete(`/kitchen/stations/${id}`).then(() => true),
  tickets: (id: number) => http.get<Ticket[]>(`/kitchen/orders/${id}/tickets`).then((r) => r.data),
  send: (id: number) => http.post<Ticket[]>(`/kitchen/orders/${id}/send`).then((r) => r.data),
  change: (id: number, status: TicketStatus) =>
    http.post<Ticket>(`/kitchen/tickets/${id}/status`, { status }).then((r) => r.data),
  cancelLine: (id: number, reason: string) =>
    http.post<OrderItemResponse>(`/kitchen/items/${id}/cancel`, { reason }).then((r) => r.data),
  add: (id: number, lines: PosLine[], expectedTotal?: number, reopenReason?: string) =>
    http.post<OrderResponse>(`/kitchen/orders/${id}/items`, { lines, expectedTotal, reopenReason }).then((r) => r.data),
  quote: (id: number, lines: PosLine[]) =>
    http.post<Balance>(`/kitchen/orders/${id}/quote`, { lines }).then((r) => r.data),
}
