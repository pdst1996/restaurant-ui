<script lang="ts" setup>
import { useI18n } from 'vue-i18n'
import { setLocale } from '@/locales'
import { LOCALES } from '@/common/Constants'
import LanguageSolidIcon from '@iconify-vue/clarity/language-solid';

const { locale } = useI18n()

function handleLocaleChange(value: unknown) {
    if (value === 'es' || value === 'en') setLocale(value)
}

</script>

<template>
    <el-dropdown trigger="click" @command="handleLocaleChange">
        <el-icon class="locale-select">
            <LanguageSolidIcon height="1em" />

            <!-- opcional: mostrar el locale actual -->
            <!-- <span>{{ currentLocaleLabel }}</span> -->
        </el-icon>
        <template #dropdown>
            <el-dropdown-menu>
                <el-dropdown-item v-for="option in LOCALES" :key="option.key" :command="option.key"
                    :class="{ 'is-active': option.key === locale }">
                    {{ option.label }}
                </el-dropdown-item>
            </el-dropdown-menu>
        </template>
    </el-dropdown>
</template>

<style scoped>
.locale-select {
    font-size: x-large;
    cursor: pointer;
    font-style: bold;
}
</style>
