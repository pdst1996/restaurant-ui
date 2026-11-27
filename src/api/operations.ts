import http from '@/api/http'
import type { components } from '@/api/api'
import type { OrderType } from './pos'
import type { CategoryRequest, CategoryResponse, ItemRequest, ItemResponse, ItemSizeRequest, ItemSizeResponse, OrderResponse, UserResponse } from '@/api/types'

type Schemas = components['schemas']
export type Role = Schemas['RoleResponse']
export type UserUpdate = Schemas['UserUpdateRequest']
export type RoleInput = Schemas['RoleRequest']
export type Payment = Schemas['PaymentResponse']
export type PaymentInput = Schemas['PaymentRequest']
export type Balance = Schemas['OrderBalanceResponse']
export type HistoryEntry = Schemas['OrderStatusChange']
export type OrderStatus = NonNullable<OrderResponse['status']>
export type Query = Record<string, string | number | boolean | undefined>

export const orderPath = '/order/orders'
export const userPath = '/user/users'
export const rolePath = '/role/roles'
export const itemPath = '/item/items'

export const operations = {
  list: <T>(path: string, params: Query = {}) => http.get<T[]>(path, { params }).then((res) => res.data),
  count: (path: string, params: Query = {}) => http.get<number>(path + '/count', { params }).then((res) => res.data),
  order: (id: number) => http.get<OrderResponse[]>(orderPath, { params: { id } }).then((res) => res.data[0]),
  updateOrder: (id: number, body: {
    waiterId: number; type: OrderType; tableId?: number; customer?: string; notes?: string
    allergyIds: number[]; otherAllergies?: string
  }) => http.put<OrderResponse>(orderPath + '/' + id, body).then((res) => res.data),
  history: (id: number) => http.get<HistoryEntry[]>(orderPath + '/' + id + '/history').then((res) => res.data),
  change: (id: number, status: OrderStatus) => http.post<OrderResponse>(orderPath + '/' + id + '/status', { status }).then((res) => res.data),
  cancel: (id: number, reason: string) => http.post<OrderResponse>(orderPath + '/' + id + '/cancel', { reason }).then((res) => res.data),
  complete: (id: number) => http.post<OrderResponse>(orderPath + '/' + id + '/complete').then((res) => res.data),
  balance: (id: number) => http.get<Balance>(orderPath + '/' + id + '/balance').then((res) => res.data),
  pay: (body: PaymentInput, key: string) => http.post<Payment>('/payment/payments', body, { headers: { 'Idempotency-Key': key } }).then((res) => res.data),
  refund: (id: number, reason: string) => http.post<Payment>('/payment/payments/' + id + '/refund', { reason }).then((res) => res.data),
  saveUser: (body: UserUpdate, id?: number) => id
    ? http.put<UserResponse>(userPath + '/' + id, body).then((res) => res.data)
    : http.post<UserResponse>(userPath, body).then((res) => res.data),
  saveRole: (body: RoleInput, id?: number) => id
    ? http.put<Role>(rolePath + '/' + id, body).then((res) => res.data)
    : http.post<Role>(rolePath, body).then((res) => res.data),
  permissions: () => http.get<string[]>(rolePath + '/permissions').then((res) => res.data),
  saveItem: (body: ItemRequest, id?: number) => id
    ? http.put<ItemResponse>(itemPath + '/' + id, body).then((res) => res.data)
    : http.post<ItemResponse>(itemPath, body).then((res) => res.data),
  createCategory: (body: CategoryRequest) => http.post<CategoryResponse>('/category/categories', body).then((res) => res.data),
  createSize: (body: ItemSizeRequest) => http.post<ItemSizeResponse>('/item-size/item-sizes', body).then((res) => res.data),
}
