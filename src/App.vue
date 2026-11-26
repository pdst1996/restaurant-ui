<script setup lang="ts">

import { onMounted, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import LoaderFullScreen from './components/LoaderFullScreen.vue'
import { setAppLoading, setAppLoadingFC } from './common/Utils.ts'
import { browserLanguage, setLocale } from '@/locales'
import { isLanguage } from '@/common/Constants'
import { useStoreSettings } from '@/composables/useStoreSettings'
import { useAuthStore } from '@/stores/auth'
import { pinia } from '@/stores'

const { locale } = useI18n()
const auth = useAuthStore(pinia)
const store = useStoreSettings()

onMounted(() => {
  setAppLoading(false)
  setAppLoadingFC(false)
})

watch([() => auth.isAuthenticated, () => auth.user?.language, () => store.format?.regional.language],
  ([authenticated, language, storeDefault]) => {
    if (!authenticated) setLocale(browserLanguage(), false)
    else if (isLanguage(language)) setLocale(language, false)
    else if (isLanguage(storeDefault)) setLocale(storeDefault, false)
  }, { immediate: true })
watch(locale, (language) => { document.documentElement.lang = language }, { immediate: true })

</script>

<template>
  <RouterView />
  <LoaderFullScreen />
</template>

<style scoped></style>
