import APICallsProvider from '@/common/APICallsProvider'
import type { ApiResponseUserResponse, LoginRequest } from './types'
import type { Language } from '@/common/Constants'
import http from './http'

export const authService = {
  login: (body: LoginRequest) => APICallsProvider.login(body),
  me: () => APICallsProvider.me(),
  language: (language: Language) =>
    http.put<ApiResponseUserResponse>('/me/language', { language }).then((response) => response.data),
}
