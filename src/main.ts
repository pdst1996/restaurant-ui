
import { createApp, watch } from 'vue'
import ElementPlus from 'element-plus'
import 'element-plus/dist/index.css'
import 'element-plus/theme-chalk/dark/css-vars.css'
import './assets/main.css'
import './assets/operations.css'
import './common/theme'
import App from './App.vue'
import router from './router'
import i18n from './locales/index'
import { pinia } from './stores'
import { useAuthStore } from './stores/auth'

const app = createApp(App)

app.use(pinia)

const auth = useAuthStore(pinia)

app.use(router)
app.use(ElementPlus)
app.use(i18n)

watch(
  () => auth.isAuthenticated,
  (isAuthenticated) => {
    if (isAuthenticated) return

    const route = router.currentRoute.value

    if (route.meta.requiresAuth) {
      void router.replace({
        name: 'login',
        query: { redirect: route.fullPath }
      })
    }
  }
)

window.addEventListener('storage', (event) => {
  if (event.key === 'token') {
    auth.syncToken(event.newValue)
  }
})

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    auth.checkSession()
  }
})

app.mount('#app')

void auth.init()
