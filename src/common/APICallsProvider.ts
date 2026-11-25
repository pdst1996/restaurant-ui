import http from '@/api/http'
import type {
  LoginRequest,
  ApiError,
  LoginResponse,
  OrderResponse,
  FilterOrderRequest,
  TableResponse,
  FilterTableRequest,
  AllergyResponse,
  FilterAllergyRequest,
  FilterItemRequest,
  ItemResponse,
  FilterCategoryRequest,
  CategoryResponse,
  OrderRequest,
  OrderItemRequest,
  OrderItemResponse,
  ApiResponseStr,
  ApiResponseUserResponse
} from '../api/types'
import { isAxiosError } from 'axios'
import i18n from '@/locales'
import Utils, { setAppLoading } from './Utils'

type RequestOptions = {
  showLoading?: boolean
}

export default class APICallsProvider {


  public static async login(params: LoginRequest): Promise<LoginResponse | null> {
    try {
      const response = await http.post<LoginResponse>('/auth/login', params)
      return response.data
    } catch (error: unknown) {
      const errorResponse = isAxiosError<ApiError>(error) ? error.response?.data : undefined
      Utils.showNotification(
        'error',
        i18n.global.t('login.loginError'),
        errorResponse,
        i18n.global.t('login.title'),
      )
      return null
    }
  }

  public static async me(): Promise<ApiResponseUserResponse | null> {
    try {
      const response = await http.get<ApiResponseUserResponse>('/me').then(r => r.data!);
      return response;
    } catch (error: unknown) {
      console.log(error);
      const errorResponse = isAxiosError<ApiError>(error) ? error.response?.data : undefined
      Utils.showMessage(
        'error',
        i18n.global.t('errors.apiError'),
        errorResponse,
      )
      return null
    }
  }

  /**
   * Order APIS
  **/

  public static async getOrders(
    params: FilterOrderRequest,
    { showLoading = true }: RequestOptions = {},
  ): Promise<Array<OrderResponse> | null> {
    try {
      if (showLoading) setAppLoading(true);
      const response = await http.get<Array<OrderResponse>>('/order/orders', {
        params: params
      });
      return response.data
    } catch (error: unknown) {
      const errorResponse = isAxiosError<ApiError>(error) ? error.response?.data : undefined
      Utils.showMessage(
        'error',
        i18n.global.t('errors.apiError'),
        errorResponse
      )
      return null
    } finally {
      if (showLoading) setAppLoading(false);
    }
  }

  public static async saveOrder(params: OrderRequest): Promise<OrderResponse | null> {
    try {
      setAppLoading(true);
      const response = await http.post<OrderResponse>('/order/orders', params);
      return response.data
    } catch (error: unknown) {
      const errorResponse = isAxiosError<ApiError>(error) ? error.response?.data : undefined
      Utils.showMessage(
        'error',
        i18n.global.t('errors.apiError'),
        errorResponse
      )
      return null
    } finally {
      setAppLoading(false);
    }
  }

  public static async updateOrder(order: OrderResponse): Promise<OrderResponse | null> {
    try {
      setAppLoading(true);
      const orderToUpdate: OrderRequest = {
        orderNumber: order?.orderNumber || '',
        waiterId: order?.user?.id || 0,
        customer: order?.customer,
        tableId: order?.table?.id,
        allergyIds: order?.allergies?.map(allergy => allergy.id).filter((id): id is number => id !== undefined),
        status: order?.status,
        togo: order?.togo,
        total: order?.total,
        otherAllergies: order?.otherAllergies,
        notes: order?.notes
      }
      const response = await http.put<OrderResponse>('/order/orders/' + order.id, orderToUpdate);
      return response.data
    } catch (error: unknown) {
      const errorResponse = isAxiosError<ApiError>(error) ? error.response?.data : undefined
      Utils.showMessage(
        'error',
        i18n.global.t('errors.apiError'),
        errorResponse
      )
      return null
    } finally {
      setAppLoading(false);
    }
  }

  public static async cancelOrder(id: number, reason: string): Promise<OrderResponse | null> {
    try {
      return (await http.post<OrderResponse>('/order/orders/' + id + '/cancel', { reason })).data
    } catch (error) {
      const response = isAxiosError<ApiError>(error) ? error.response?.data : undefined
      Utils.showMessage('error', i18n.global.t('errors.apiError'), response)
      return null
    }
  }

  /**
   * OrderItem APIS
  **/

  public static async saveOrderItem(
    params: OrderItemRequest,
    { showLoading = true }: RequestOptions = {},
  ): Promise<OrderItemResponse | null> {
    try {
      if (showLoading) setAppLoading(true);
      const response = await http.post<OrderItemResponse>('/order-item/order-items', params);
      return response.data
    } catch (error: unknown) {
      const errorResponse = isAxiosError<ApiError>(error) ? error.response?.data : undefined
      Utils.showMessage(
        'error',
        i18n.global.t('errors.apiError'),
        errorResponse
      )
      return null
    } finally {
      if (showLoading) setAppLoading(false);
    }
  }

  public static async deleteOrderItem(
    orderItemId: number,
    { showLoading = true }: RequestOptions = {},
  ): Promise<ApiResponseStr | null> {
    try {
      if (showLoading) setAppLoading(true);
      const response = await http.delete<ApiResponseStr>('/order-item/order-items/' + orderItemId);
      return response.data
    } catch (error: unknown) {
      const errorResponse = isAxiosError<ApiError>(error) ? error.response?.data : undefined
      Utils.showMessage(
        'error',
        i18n.global.t('errors.apiError'),
        errorResponse
      )
      return null
    } finally {
      if (showLoading) setAppLoading(false);
    }
  }

  /**
   * Table APIS
  **/

  public static async getTables(params: FilterTableRequest): Promise<Array<TableResponse> | null> {
    try {
      const response = await http.get<Array<TableResponse>>('/table/tables', {
        params: params
      });
      return response.data
    } catch (error: unknown) {
      const errorResponse = isAxiosError<ApiError>(error) ? error.response?.data : undefined
      Utils.showMessage(
        'error',
        i18n.global.t('errors.apiError'),
        errorResponse
      )
      return null
    } finally {
    }
  }

  public static async getAllergies(params: FilterAllergyRequest): Promise<Array<AllergyResponse> | null> {
    try {
      setAppLoading(true);
      const response = await http.get<Array<AllergyResponse>>('/allergy/allergies', {
        params: params
      });
      return response.data
    } catch (error: unknown) {
      const errorResponse = isAxiosError<ApiError>(error) ? error.response?.data : undefined
      Utils.showMessage(
        'error',
        i18n.global.t('errors.apiError'),
        errorResponse
      )
      return null
    } finally {
      setAppLoading(false);
    }
  }

  public static async getItems(params: FilterItemRequest): Promise<Array<ItemResponse> | null> {
    try {
      setAppLoading(true);
      const response = await http.get<Array<ItemResponse>>('/item/items', {
        params: params
      });
      return response.data
    } catch (error: unknown) {
      const errorResponse = isAxiosError<ApiError>(error) ? error.response?.data : undefined
      Utils.showMessage(
        'error',
        i18n.global.t('errors.apiError'),
        errorResponse
      )
      return null
    } finally {
      setAppLoading(false);
    }
  }

  public static async getCategories(params: FilterCategoryRequest): Promise<Array<CategoryResponse> | null> {
    try {
      setAppLoading(true);
      const response = await http.get<Array<CategoryResponse>>('/category/categories', {
        params: params
      });
      return response.data
    } catch (error: unknown) {
      const errorResponse = isAxiosError<ApiError>(error) ? error.response?.data : undefined
      Utils.showMessage(
        'error',
        i18n.global.t('errors.apiError'),
        errorResponse
      )
      return null
    } finally {
      setAppLoading(false);
    }
  }
}
