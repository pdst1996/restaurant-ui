<script lang="ts" setup>
import { appLoadingFC } from '@/common/Utils'
</script>

<template>
  <Transition name="loader-fade">
    <div v-if="appLoadingFC" class="fullscreen-loader">
      <div class="loader-container">
        <span class="loader"></span>
        <span class="loader-text">Loading...</span>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.fullscreen-loader {
  position: fixed;
  inset: 0;
  z-index: 99999;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(255, 255, 255, 0.72);
  backdrop-filter: blur(5px);
  -webkit-backdrop-filter: blur(5px);
}

.loader-container {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 18px;
}

.loader {
  --color-1: var(--el-color-primary);
  --color-2: var(--el-color-primary-dark-2);
  --size: 1px;

  width: calc(48 * var(--size));
  height: calc(48 * var(--size));
  border-radius: 50%;
  display: inline-block;
  position: relative;
  border: calc(3 * var(--size)) solid;
  border-color: var(--color-1) var(--color-1) transparent transparent;
  box-sizing: border-box;
  animation: rotation 1s linear infinite;
}

.loader::after,
.loader::before {
  content: '';
  box-sizing: border-box;
  position: absolute;
  inset: 0;
  margin: auto;
  border: calc(3 * var(--size)) solid;
  border-color: transparent transparent var(--color-2) var(--color-2);
  width: calc(40 * var(--size));
  height: calc(40 * var(--size));
  border-radius: 50%;
  animation: rotationBack 0.5s linear infinite;
  transform-origin: center center;
}

.loader::before {
  width: calc(32 * var(--size));
  height: calc(32 * var(--size));
  border-color: var(--color-1) var(--color-1) transparent transparent;
  animation: rotation 1.5s linear infinite;
}

.loader-text {
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 1.5px;
  text-transform: uppercase;
  color: var(--el-text-color-secondary);
  animation: pulse 1.5s ease-in-out infinite;
}

@keyframes rotation {
  0% {
    transform: rotate(0deg);
  }

  100% {
    transform: rotate(360deg);
  }
}

@keyframes rotationBack {
  0% {
    transform: rotate(0deg);
  }

  100% {
    transform: rotate(-360deg);
  }
}

@keyframes pulse {

  0%,
  100% {
    opacity: 0.5;
  }

  50% {
    opacity: 1;
  }
}

.loader-fade-enter-active,
.loader-fade-leave-active {
  transition: opacity 0.25s ease;
}

.loader-fade-enter-from,
.loader-fade-leave-to {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {

  .loader,
  .loader::before,
  .loader::after,
  .loader-text {
    animation: none;
  }

  .loader-fade-enter-active,
  .loader-fade-leave-active {
    transition: none;
  }
}
</style>
