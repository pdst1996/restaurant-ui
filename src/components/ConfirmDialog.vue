<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{
  modelValue: boolean;
  title?: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  confirmType?: 'primary' | 'danger' | 'success' | 'warning';
  loading?: boolean;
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
  <el-dialog v-model="dialogVisible" :title="title || 'Confirmar'" width="500px" :show-close="false"
    :close-on-click-modal="false">
    <span>{{ message }}</span>

    <template #footer>
      <div class="dialog-footer">
        <el-button @click="handleCancel">
          {{ cancelText || 'Cancel' }}
        </el-button>

        <el-button :type="confirmType || 'primary'" :loading="loading" @click="handleConfirm">
          {{ confirmText || 'Confirm' }}
        </el-button>
      </div>
    </template>
  </el-dialog>
</template>
