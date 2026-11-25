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
        <el-button :aria-label="t('search.close')" @click="closeSearch">
          <el-icon>
            <Close />
          </el-icon>
        </el-button>
      </template>
    </el-input>

    <el-button v-else class="search-mobile-button" circle :aria-label="t('search.open')" @click="openSearch">
      <el-icon>
        <Search />
      </el-icon>
    </el-button>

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
  border-radius: 14px;
  background: #fffaf5;
  box-shadow: 0 0 0 1px #eadfd4 inset;
  transition: box-shadow .25s ease;
}

.search-input :deep(.el-input__wrapper:hover) {
  box-shadow: 0 0 0 1px #b9cce8 inset;
}

.search-input :deep(.el-input__wrapper.is-focus) {
  box-shadow: 0 0 0 2px #3979d6 inset,
    0 4px 14px rgba(57, 121, 214, .10);
}

.search-input :deep(.el-input__inner) {
  font-size: 14px;
}

.search-icon {
  color: #3979d6;
  font-size: 19px;
}

.is-mobile-input :deep(.el-input__wrapper) {
  border-radius: 14px 0 0 14px;
}

.is-mobile-input :deep(.el-input-group__append) {
  padding: 0 14px;
  border-radius: 0 14px 14px 0;
  background: #fffaf5;
  box-shadow: 0 0 0 1px #eadfd4 inset;
}

.is-mobile-input :deep(.el-input-group__append .el-button) {
  color: #3979d6;
}

.search-mobile-button {
  width: 46px;
  height: 46px;
  border: 1px solid #eadfd4;
  background: #fffaf5;
  color: #3979d6;
  font-size: 20px;
  box-shadow: 0 3px 10px rgba(0, 0, 0, .04);
}

.search-mobile-button:hover,
.search-mobile-button:focus-visible {
  background: #3979d6;
  color: #fff;
  border-color: #3979d6;
}
</style>
