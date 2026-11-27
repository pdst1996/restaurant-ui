import http from '@/api/http'
import type {
  LoginRequest,
  ApiError,
  LoginResponse,
  OrderResponse,
  FilterOrderRequest,
  TableResponse,
  FilterTableRequest,
  FilterItemRequest,
  ItemResponse,
  FilterCategoryRequest,
  CategoryResponse,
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
