import { pinia } from "@/stores"
import { useAuthStore } from "@/stores/auth"
import { storeToRefs } from "pinia"

export function useAuth() {
  const auth = useAuthStore(pinia)
  const { isAuthenticated, user } = storeToRefs(auth)

  return { isAuthenticated, user, login: auth.login, logout: auth.logout }
}
