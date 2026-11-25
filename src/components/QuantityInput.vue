<script setup lang="ts">
import { Plus, Minus } from '@element-plus/icons-vue';

interface Props {
  min?: number;
  max?: number;
  disabled?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  min: 0,
  max: Infinity,
  disabled: false
});

const model = defineModel<number>({ required: true });

const emit = defineEmits<{
  add: [];
  remove: [];
}>();

const decrease = () => {
  if (model.value > props.min) {
    model.value--;
    emit('remove');
  }
};

const increase = () => {
  if (model.value < props.max) {
    model.value++;
    emit('add');
  }
};
</script>

<template>
  <div class="quantity-control">
    <el-button circle class="quantity-btn decrease" :disabled="disabled || model <= min" @click="decrease">
      <el-icon>
        <Minus />
      </el-icon>
    </el-button>

    <span class="quantity-value">
      {{ model }}
    </span>

    <el-button circle class="quantity-btn increase" :disabled="disabled || model >= max" @click="increase">
      <el-icon>
        <Plus />
      </el-icon>
    </el-button>
  </div>
</template>

<style scoped>
.quantity-control {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
}

.quantity-btn {
  width: 30px !important;
  height: 30px !important;
  border-radius: 50% !important;
  padding: 0 !important;
  border: none !important;
  transition: all 0.2s ease;
}

.quantity-btn.decrease {
  background: #fce9dc !important;
  color: #c9683f !important;
}

.quantity-btn.increase {
  background: #d9794c !important;
  color: #ffffff !important;
}

.quantity-btn.decrease:hover:not(:disabled) {
  background: #f5d5c2 !important;
  transform: scale(1.06);
}

.quantity-btn.increase:hover:not(:disabled) {
  background: #c9683f !important;
  transform: scale(1.06);
}

.quantity-btn:active:not(:disabled) {
  transform: scale(0.94);
}

.quantity-value {
  min-width: 36px;
  text-align: center;
  font-size: 18px;
  font-weight: 700;
  color: #45291f;
  font-variant-numeric: tabular-nums;
}
</style>
