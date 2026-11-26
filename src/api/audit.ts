import http from './http'

export type AuditFilter = { actorId?: number; action?: string; entity?: string; entityId?: string; from?: string; to?: string; page: number }
type Entry = { id: number; actorId?: number; actor?: string; at: string; action: string; entity: string; entityId: string }
type Detail = { event: Entry; before?: Record<string, unknown>; after?: Record<string, unknown> }
export const auditApi = {
  events: (params: AuditFilter) => http.get<{ events: Entry[]; total: number; timeZone: string }>('/audit/events', { params }).then(r => r.data),
  detail: (id: number) => http.get<Detail>('/audit/events/' + id).then(r => r.data),
  actors: () => http.get<{ id: number; name: string }[]>('/audit/actors').then(r => r.data),
}
