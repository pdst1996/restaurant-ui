import { computed, onScopeDispose, ref } from 'vue'
import { defineStore } from 'pinia'
import { getExpiry, isExpired, session } from '@/api/session'
import { authService } from '@/api/authService'
import type { UserResponse } from '@/api/types'
import { MAX_TIMEOUT, type Language } from '@/common/Constants'

export const useAuthStore = defineStore('auth', () => {
  const token = ref<string | null>(session.get())
  const user = ref<UserResponse | null>(session.getUser())
  let timer: number | undefined
  let profileRequest: Promise<void> | undefined
  let profileVersion = 0
  const languageSaving = ref(false)

  const isAuthenticated = computed(() => !!token.value)
  const can = (permission: string) => user.value?.role?.permissions?.includes(permission) === true

  function login(newToken: string, newUser: UserResponse) {
    token.value = newToken
    user.value = newUser
    session.set(newToken)
    session.setUser(newUser)
    if (checkSession()) scheduleExpiry()
  }

  function logout() {
    clearTimeout(timer)
    token.value = null
    user.value = null
    session.clear()
  }

  function checkSession(): boolean {
    if (token.value && isExpired(token.value)) logout()
    return !!token.value
  }

  function scheduleExpiry() {
    clearTimeout(timer)
    if (!token.value) return
    const exp = getExpiry(token.value)
    if (exp === null) return
    const delay = Math.min(Math.max(exp - Date.now(), 0), MAX_TIMEOUT)
    timer = window.setTimeout(() => {
      if (checkSession()) scheduleExpiry()
    }, delay)
  }

  async function init() {
    if (!checkSession()) return
    scheduleExpiry()
    if (profileRequest) return profileRequest
    const current = token.value
    const version = profileVersion
    profileRequest = (async () => {
      try {
        const response = await authService.me()
        if (token.value === current && profileVersion === version && response?.success && response.data) {
          user.value = response.data
          session.setUser(response.data)
        }
      } catch (error) {
        console.error('[AUTH INIT] Error refreshing user:', error)
      } finally {
        profileRequest = undefined
      }
    })()
    await profileRequest
  }

  async function updateLanguage(language: Language) {
    if (!token.value || languageSaving.value) return
    const current = token.value
    languageSaving.value = true
    profileVersion++
    try {
      const response = await authService.language(language)
      if (token.value === current && response?.success && response.data) {
        user.value = response.data
        session.setUser(response.data)
      }
    } finally {
      languageSaving.value = false
    }
  }

  function syncToken(newToken: string | null) {
    token.value = newToken
    user.value = newToken ? session.getUser() : null
    if (checkSession()) scheduleExpiry()
    else clearTimeout(timer)
  }

  onScopeDispose(() => clearTimeout(timer))

  return { token, user, isAuthenticated, can, login, logout, checkSession, init, syncToken, updateLanguage, languageSaving }
})
