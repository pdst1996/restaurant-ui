<script setup lang="ts">
import { Refresh } from '@element-plus/icons-vue'
import { useOperations } from '@/composables/useOperations'
defineProps<{ loading: boolean; error?: unknown; empty?: boolean }>()
defineEmits<{ retry: [] }>()
const { t, errorText } = useOperations()
</script>

<template>
  <el-skeleton v-if="loading" :rows="3" animated />
  <div v-else-if="error" role="alert">
    <el-alert :title="errorText(error)" type="error" :closable="false" show-icon />
    <el-button class="retry" :icon="Refresh" round plain @click="$emit('retry')">{{ t('common.retry') }}</el-button>
  </div>
  <el-empty v-else-if="empty" :description="t('ops.empty')" :image-size="70" />
  <slot v-else />
</template>

<style scoped>
.retry {
  margin-top: .75rem;
}
</style>
