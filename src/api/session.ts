import type { UserResponse } from "./types"

const TOKEN_KEY = 'token'
const USER_KEY = 'user'

export const session = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  getUser: (): UserResponse | null => {
    try {
      const raw = localStorage.getItem(USER_KEY)
      return raw ? (JSON.parse(raw) as UserResponse) : null
    } catch {
      return null // JSON corrupto: lo tratamos como "sin usuario"
    }
  },
  setUser: (u: UserResponse) => localStorage.setItem(USER_KEY, JSON.stringify(u)),

  // Limpia todo junto, para que nunca quede un usuario huérfano sin token
  clear: () => {
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem(USER_KEY)
  },
}

// Lee el "exp" del payload del JWT (en ms). Solo lectura, no valida la firma.
export function getExpiry(token: string): number | null {
  try {
    const parts = token.split('.')

    if (parts.length !== 3 || !parts[1]) return null

    const payload = parts[1]
      .replace(/-/g, '+')
      .replace(/_/g, '/')

    const json = atob(payload.padEnd(
      payload.length + (4 - payload.length % 4) % 4,
      '='
    ))

    const { exp } = JSON.parse(json)

    return typeof exp === 'number' ? exp * 1000 : null
  } catch {
    return null
  }
}

export function isExpired(token: string, skewMs = 5000): boolean {
  const exp = getExpiry(token)
  return exp === null || Date.now() >= exp - skewMs
}
