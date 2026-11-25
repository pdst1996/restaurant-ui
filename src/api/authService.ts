import APICallsProvider from '@/common/APICallsProvider'
import type { LoginRequest } from './types'

export const authService = {
  login: (body: LoginRequest) => APICallsProvider.login(body),
  me: () => APICallsProvider.me(),
}
