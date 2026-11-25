<script setup lang="ts">
defineOptions({ name: 'AnimatedCheck' })

withDefaults(
  defineProps<{
    size?: number | string
    label?: string
  }>(),
  {
    size: 64,
    label: 'Completado',
  },
)
</script>

<template>
  <svg
    class="check"
    :width="size"
    :height="size"
    viewBox="0 0 64 64"
    fill="none"
    role="img"
    :aria-label="label"
    focusable="false"
  >
    <path
      class="check__stroke"
      d="M 13 33 L 26 46 L 51 19"
      stroke="currentColor"
      stroke-width="7"
      stroke-linecap="round"
      stroke-linejoin="round"
      pathLength="100"
    />
  </svg>
</template>

<style scoped>
.check {
  display: inline-block;
  flex-shrink: 0;
  vertical-align: middle;
  color: var(--check-color, var(--el-color-success, #22c55e));
  animation: check-pop 650ms ease-out both;
}

.check__stroke {
  stroke-dasharray: 100;
  stroke-dashoffset: 0;
  animation: check-draw 550ms cubic-bezier(0.4, 0, 0.2, 1) both;
}

@keyframes check-draw {
  from {
    stroke-dashoffset: 100;
  }

  to {
    stroke-dashoffset: 0;
  }
}

@keyframes check-pop {
  0% {
    transform: scale(0.9);
  }

  75% {
    transform: scale(1.06);
  }

  100% {
    transform: scale(1);
  }
}

@media (prefers-reduced-motion: reduce) {
  .check,
  .check__stroke {
    animation: none;
  }
}
</style>
