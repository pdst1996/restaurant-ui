<script setup lang="ts">
import { Close, Select } from '@element-plus/icons-vue'
import { computed } from 'vue';

const props = defineProps<{
  modelValue: boolean;
  title?: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  confirmType?: 'primary' | 'danger' | 'success' | 'warning';
  loading?: boolean;
  confirmDisabled?: boolean;
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void;
  (e: 'confirm'): void;
  (e: 'cancel'): void;
}>();

const dialogVisible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value)
});

function handleCancel() {
  dialogVisible.value = false;
  emit('cancel');
}

function handleConfirm() {
  emit('confirm');
}
</script>

<template>
  <el-dialog v-model="dialogVisible" :title="title || 'Confirmar'" width="min(95vw, 500px)" :show-close="false"
    :close-on-click-modal="false">
    <span>{{ message }}</span>
    <slot />

    <template #footer>
      <div class="dialog-footer">
        <el-button :icon="Close" round plain @click="handleCancel">
          {{ cancelText || 'Cancel' }}
        </el-button>

        <el-button :type="confirmType || 'primary'" :icon="Select" round :loading="loading" :disabled="confirmDisabled" @click="handleConfirm">
          {{ confirmText || 'Confirm' }}
        </el-button>
      </div>
    </template>
  </el-dialog>
</template>
