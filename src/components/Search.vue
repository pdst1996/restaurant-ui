<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { Close, Search } from '@element-plus/icons-vue';
import type { InputInstance } from 'element-plus';

defineOptions({ name: 'RestaurantSearch' })

const { t } = useI18n();

const props = withDefaults(defineProps<{
  placeholder?: string;
  modelValue?: string;
  breakpoint?: number;
}>(), {
  placeholder: undefined,
  modelValue: '',
  breakpoint: 768
});

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void;
  (e: 'search', value: string): void;
}>();

const placeholderText = computed(() => props.placeholder ?? t('search.placeholder'));

const search = computed({
  get: () => props.modelValue,
  set: (value: string) => emit('update:modelValue', value ?? '')
});

const inputRef = ref<InputInstance>();
const expanded = ref(false);
const isMobile = ref(false);

let mql: MediaQueryList | null = null;

function onMediaChange(e: MediaQueryListEvent | MediaQueryList) {
  isMobile.value = e.matches;
  if (!e.matches) expanded.value = false;
}

onMounted(() => {
  mql = window.matchMedia(`(max-width: ${props.breakpoint}px)`);
  onMediaChange(mql);
  mql.addEventListener('change', onMediaChange);
});

onBeforeUnmount(() => {
  mql?.removeEventListener('change', onMediaChange);
});

async function openSearch() {
  expanded.value = true;
  await nextTick();
  inputRef.value?.focus();
}

function closeSearch() {
  expanded.value = false;
  if (search.value) {
    search.value = '';
    emit('search', '');
  }
}

function onSearch() {
  emit('search', search.value);
}

function onClear() {
  emit('search', '');
}

const showInput = computed(() => !isMobile.value || expanded.value);
</script>

<template>
  <div class="restaurant-search" :class="{ 'is-mobile': isMobile, expanded }">

    <el-input v-if="showInput" ref="inputRef" v-model="search" class="search-input"
      :class="{ 'is-mobile-input': isMobile }" :placeholder="placeholderText" clearable @keyup.enter="onSearch"
      @keyup.esc="isMobile && closeSearch()" @clear="onClear">
      <template #prefix>
        <el-icon class="search-icon">
          <Search />
        </el-icon>
      </template>

      <template v-if="isMobile" #append>
        <el-button :icon="Close" :aria-label="t('search.close')" @click="closeSearch" />
      </template>
    </el-input>

    <el-button v-else class="search-mobile-button" type="primary" plain circle :icon="Search"
      :aria-label="t('search.open')" @click="openSearch" />

  </div>
</template>

<style scoped>
.restaurant-search {
  width: 100%;
  display: flex;
}

.restaurant-search.is-mobile:not(.expanded) {
  justify-content: flex-end;
}

.search-input {
  width: 100%;
}

.search-input :deep(.el-input__wrapper) {
  min-height: 44px;
  padding: 0 16px;
  border-radius: var(--el-border-radius-round);
}

.search-input :deep(.el-input__inner) {
  font-size: 14px;
}

.search-icon {
  color: var(--el-color-primary);
  font-size: 19px;
}

.is-mobile-input :deep(.el-input__wrapper) {
  border-radius: var(--el-border-radius-round) 0 0 var(--el-border-radius-round);
}

.is-mobile-input :deep(.el-input-group__append) {
  border-radius: 0 var(--el-border-radius-round) var(--el-border-radius-round) 0;
}

.is-mobile-input :deep(.el-input-group__append .el-button) {
  color: var(--el-color-primary);
}

.search-mobile-button {
  width: 46px;
  height: 46px;
  font-size: 20px;
}
</style>
