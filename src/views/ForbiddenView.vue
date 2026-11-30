<script setup lang="ts">
import { HomeFilled } from '@element-plus/icons-vue'
import { useI18n } from 'vue-i18n'
const { t } = useI18n()
</script>
<template>
  <el-result icon="warning" :title="t('ops.forbidden')">
    <template #extra><el-button to="/" tag="router-link" :icon="HomeFilled" round plain>{{ t('menu.home') }}</el-button></template>
  </el-result>
</template>
