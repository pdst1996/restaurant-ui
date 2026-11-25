import type { components } from './api'

// Common
export type LoginRequest = components['schemas']['LoginRequest']
export type LoginResponse = components['schemas']['LoginResponse']
export type UserResponse = components['schemas']['UserResponse']
export type ApiResponseUserResponse = components['schemas']['ApiResponseUserResponse']
export type ApiError = components['schemas']['ApiError']
export type ApiResponseStr = components['schemas']['ApiResponseString']

// Order
export type OrderResponse = components['schemas']['OrderResponse']
export type OrderRequest = components['schemas']['OrderRequest']
export type FilterOrderRequest = components['schemas']['FilterOrderRequest']

// Table
export type TableResponse = components['schemas']['TableResponse']
export type TableRequest = components['schemas']['TableRequest']
export type FilterTableRequest = components['schemas']['FilterTableRequest']

// Allergies
export type AllergyResponse = components['schemas']['AllergyResponse']
export type AllergyRequest = components['schemas']['AllergyRequest']
export type FilterAllergyRequest = components['schemas']['FilterAllergyRequest']

// Items
export type ItemResponse = components['schemas']['ItemResponse']
export type ItemRequest = components['schemas']['ItemRequest']
export type FilterItemRequest = components['schemas']['FilterItemRequest']

// Categories
export type CategoryResponse = components['schemas']['CategoryResponse']
export type CategoryRequest = components['schemas']['CategoryRequest']
export type FilterCategoryRequest = components['schemas']['FilterCategoryRequest']

// OrderItems
export type OrderItemResponse = components['schemas']['OrderItemResponse']
export type OrderItemRequest = components['schemas']['OrderItemRequest']
export type FilterOrderItemRequest = components['schemas']['FilterOrderItemRequest']

// ItemAttributes
export type ItemAttributeResponse = components['schemas']['ItemAttributeResponse']
export type ItemAttributeRequest = components['schemas']['ItemAttributeRequest']
export type ItemAttributeItemRequest = components['schemas']['FilterItemAttributeRequest']

// ItemSize
export type ItemSizeResponse = components['schemas']['ItemSizeResponse']
export type ItemSizeRequest = components['schemas']['ItemSizeRequest']
export type ItemSizeItemRequest = components['schemas']['FilterItemSizeRequest']

// Floor
export type FloorResponse = components['schemas']['FloorResponse']
export type FloorRequest = components['schemas']['FloorRequest']
