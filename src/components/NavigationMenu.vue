<script lang="ts">
import type { Component } from 'vue'

export type MenuLink = { path: string; label: string }
export type MenuGroup = { index: string; label: string; icon: Component; children: MenuLink[] }
export type MenuEntry = (MenuLink & { icon: Component }) | MenuGroup
</script>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'

defineProps<{
  entries: MenuEntry[]
  activeIndex: string
  mode: 'horizontal' | 'vertical'
}>()

const emit = defineEmits<{ select: [path: string] }>()
const { t } = useI18n()
</script>

<template>
  <el-menu :default-active="activeIndex" :mode="mode" :ellipsis="false" menu-trigger="click" close-on-click-outside
    :aria-label="t('menu.navigation')" @select="emit('select', $event)">
    <template v-for="entry in entries" :key="'children' in entry ? entry.index : entry.path">
      <el-sub-menu v-if="'children' in entry" :index="entry.index">
        <template #title>
          <el-icon><component :is="entry.icon" /></el-icon>
          <span>{{ t(entry.label) }}</span>
        </template>
        <el-menu-item v-for="link in entry.children" :key="link.path" :index="link.path">
          {{ t(link.label) }}
        </el-menu-item>
      </el-sub-menu>
      <el-menu-item v-else :index="entry.path">
        <el-icon><component :is="entry.icon" /></el-icon>
        <span>{{ t(entry.label) }}</span>
      </el-menu-item>
    </template>
  </el-menu>
</template>
