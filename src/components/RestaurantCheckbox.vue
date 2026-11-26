<script setup lang="ts">
import { computed, useId } from 'vue';
import { formatMoney, useStoreSettings } from '@/composables/useStoreSettings'
import { getLocale } from '@/locales'

const store = useStoreSettings()

type Val = string | number;

const props = withDefaults(defineProps<{
  label: string;
  value?: Val;
  extraPrice?: number;
  disabled?: boolean;
  variant?: 'default' | 'danger';
}>(), {
  value: undefined,
  extraPrice: 0,
  disabled: false,
  variant: 'default'
});

// boolean (checkbox suelto) o array de valores (grupo)
const model = defineModel<boolean | Val[] | undefined>({ default: false });
const id = useId();

const isChecked = computed(() =>
  Array.isArray(model.value)
    ? model.value.includes(props.value as Val)
    : !!model.value
);
</script>

<template>
  <label class="rc" :class="[`rc--${variant}`, { 'is-checked': isChecked, 'is-disabled': disabled }]" :for="id">
    <input :id="id" v-model="model" class="rc-input" type="checkbox" :value="value" :disabled="disabled" />

    <span class="rc-box" aria-hidden="true">
      <svg viewBox="0 0 24 24" class="rc-check">
        <path d="M5 12.5l4.5 4.5L19 7.5" />
      </svg>
    </span>

    <span class="rc-label">{{ label }}</span>

    <span v-if="extraPrice > 0" class="rc-price">+{{ formatMoney(extraPrice, getLocale(), store.format?.regional) }}</span>
  </label>
</template>

<style scoped>
.rc {
  --rc-accent: #f58245;
  --rc-accent-soft: #fff1e6;
  --rc-accent-border: #f5b48f;
  --rc-accent-shadow: rgba(245, 130, 69, .10);

  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  cursor: pointer;
  user-select: none;
  transition: border-color .2s ease, background .2s ease, box-shadow .2s ease;
}

.rc--danger {
  --rc-accent: #f58245;
  --rc-accent-soft: #fff0f0;
  --rc-accent-border: #f2a5a8;
  --rc-accent-shadow: rgba(229, 72, 77, .12);
}

.rc:hover:not(.is-disabled) {
  border-color: var(--rc-accent-border);
}

.rc-input {
  position: absolute;
  opacity: 0;
  width: 0;
  height: 0;
}

.rc:has(.rc-input:focus-visible) {
  outline: 3px solid rgba(57, 121, 214, .35);
  outline-offset: 2px;
}

.rc-box {
  flex-shrink: 0;
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border: 2px solid #d9c9ba;
  border-radius: 8px;
  background: #fff;
  transition: background .2s ease, border-color .2s ease, transform .15s ease;
}

.rc.is-checked .rc-box {
  background: var(--rc-accent);
  border-color: var(--rc-accent);
}

.rc:active:not(.is-disabled) .rc-box {
  transform: scale(.88);
}

.rc-check {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: #fff;
  stroke-width: 3;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-dasharray: 24;
  stroke-dashoffset: 24;
  transition: stroke-dashoffset .25s ease .05s;
}

.rc.is-checked .rc-check {
  stroke-dashoffset: 0;
}

.rc-label {
  flex: 1;
  min-width: 0;
  color: #292929;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.3;
}

.rc-price {
  flex-shrink: 0;
  color: var(--rc-accent);
  font-size: 13px;
  font-weight: 700;
}

.rc.is-disabled {
  opacity: .5;
  cursor: not-allowed;
}

@media (prefers-reduced-motion: reduce) {

  .rc,
  .rc-box,
  .rc-check {
    transition-duration: .01ms !important;
  }
}
</style>
