<script setup lang="ts">
import { HomeFilled } from '@element-plus/icons-vue'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()
</script>

<template>
  <el-result icon="warning" :title="`404 · ${t('errors.notFound')}`">
    <template #extra>
      <el-button tag="router-link" to="/" :icon="HomeFilled" round plain>{{ t('menu.home') }}</el-button>
    </template>
  </el-result>
</template>
