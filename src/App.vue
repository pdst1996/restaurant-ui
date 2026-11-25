<script setup lang="ts">

import { onMounted, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import LoaderFullScreen from './components/LoaderFullScreen.vue'
import { setAppLoading, setAppLoadingFC } from './common/Utils.ts'

const { locale } = useI18n()

onMounted(() => {
  setAppLoading(false)
  setAppLoadingFC(false)
})

watch(locale, (newLocale) => {
  console.log('idioma cambiado a:', newLocale)
})

</script>

<template>
  <RouterView />
  <LoaderFullScreen />
</template>

<style scoped></style>
