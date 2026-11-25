<script setup lang="ts">
import { useI18n } from 'vue-i18n'
const { t } = useI18n()
</script>
<template>
  <el-result icon="warning" :title="t('ops.forbidden')">
    <template #extra><RouterLink to="/">{{ t('menu.home') }}</RouterLink></template>
  </el-result>
</template>
