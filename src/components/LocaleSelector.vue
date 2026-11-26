<script lang="ts" setup>
import { useI18n } from 'vue-i18n'
import { setLocale } from '@/locales'
import { isLanguage, LOCALES } from '@/common/Constants'
import LanguageSolidIcon from '@iconify-vue/clarity/language-solid';
import { ElMessage } from 'element-plus'
import { useAuthStore } from '@/stores/auth'
import { pinia } from '@/stores'

const { locale, t } = useI18n()
const auth = useAuthStore(pinia)

async function handleLocaleChange(value: unknown) {
    if (!isLanguage(value) || auth.languageSaving) return
    const previous = locale.value
    const token = auth.token
    setLocale(value, !auth.isAuthenticated)
    if (!token) return
    try {
        await auth.updateLanguage(value)
    } catch {
        if (auth.token === token && isLanguage(previous)) setLocale(previous, false)
        ElMessage.error(t('nls.languageFailed'))
    }
}

</script>

<template>
    <el-dropdown trigger="click" @command="handleLocaleChange">
        <button type="button" class="locale-select" :aria-label="t('nls.language')" :disabled="auth.languageSaving">
            <LanguageSolidIcon height="1em" aria-hidden="true" />
        </button>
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
    min-width: 44px;
    min-height: 44px;
    border: 0;
    background: transparent;
    color: inherit;
    font-size: x-large;
    cursor: pointer;
}
</style>
