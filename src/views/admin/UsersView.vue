<script setup lang="ts">
import { Close, EditPen, Plus, Search, Select } from '@element-plus/icons-vue'
import { ref } from 'vue'
import type { UserResponse } from '@/api/types'
import { operations, rolePath, userPath, type Role, type UserUpdate } from '@/api/operations'
import { useOperations, useMutation, usePaged, useQuery } from '@/composables/useOperations'
import OperationState from '@/components/OperationState.vue'
import { useAuthStore } from '@/stores/auth'
import { pinia } from '@/stores'

const auth = useAuthStore(pinia)
const { t, confirm } = useOperations()
const searchText = ref('')
const search = ref('')
const active = ref<boolean>()
const roleId = ref<number>()
const { rows, page, size, total, loading, error, load } = usePaged<UserResponse>(userPath,
  () => ({ search: search.value || undefined, active: active.value, roleId: roleId.value }))
const { value: roles, error: rolesError, loading: rolesLoading, load: loadRoles } = useQuery(() => operations.list<Role>(rolePath))
void loadRoles()

const { saving, failure, run } = useMutation()
const editing = ref<number>()
const dialog = ref(false)
const initialActive = ref(true)
type Form = Omit<UserUpdate, 'role'> & { roleId?: number }
const blank = (): Form => ({ fullName: '', user: '', email: '', password: '', active: true })
const form = ref<Form>(blank())
const validation = ref('')

function open(row?: UserResponse) {
  editing.value = row?.id
  initialActive.value = row?.active ?? true
  form.value = row ? {
    fullName: row.fullName ?? '', user: row.user ?? '', email: row.email ?? '',
    password: '', roleId: row.role?.id, active: initialActive.value,
  } : blank()
  failure.value = ''
  validation.value = ''
  dialog.value = true
}

async function submit() {
  const { fullName, user, email, password, roleId, active } = form.value
  validation.value = ''
  if (!fullName.trim() || !user.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
      !roleId || (!editing.value && !password?.trim()) ||
      (password && (!password.trim() || new TextEncoder().encode(password).length > 72))) {
    validation.value = t('ops.invalidUser')
    return
  }
  if (initialActive.value && !active && !await confirm(t('ops.confirmDeactivate'))) return
  const saved = await run(() => operations.saveUser({
    fullName: fullName.trim(), user: user.trim(), email: email.trim(), password: password || undefined,
    role: { id: roleId }, active,
  }, editing.value))
  if (saved) {
    dialog.value = false
    await load()
    if (saved.id === auth.user?.id) await auth.init()
  }
}

const listRoles = () => (roles.value ?? []).filter((r) => r.active || r.id === form.value.roleId)
</script>

<template>
  <section class="ops-page">
    <h1>{{ t('ops.users') }}</h1>
    <form class="ops-toolbar" @submit.prevent="search = searchText.trim()">
      <el-input v-model="searchText" :placeholder="t('ops.searchUsers')" :aria-label="t('ops.searchUsers')" clearable @clear="search = ''" />
      <el-button native-type="submit" :icon="Search" round plain>{{ t('ops.search') }}</el-button>
      <el-select v-model="active" :placeholder="t('ops.accountState')" :aria-label="t('ops.accountState')" clearable>
        <el-option :label="t('ops.active')" :value="true" /><el-option :label="t('ops.inactive')" :value="false" />
      </el-select>
      <el-select v-model="roleId" :placeholder="t('ops.role')" :aria-label="t('ops.role')" clearable :loading="rolesLoading">
        <el-option v-for="role in roles" :key="role.id" :label="role.name" :value="role.id!" />
      </el-select>
      <el-button type="primary" :disabled="rolesLoading || !!rolesError" @click="open()" :icon="Plus" round>{{ t('ops.newUser') }}</el-button>
    </form>
    <OperationState v-if="rolesError" :loading="rolesLoading" :error="rolesError" @retry="loadRoles" />
    <OperationState :loading="loading" :error="error" :empty="!rows.length" @retry="load">
      <el-table :data="rows" row-key="id" table-layout="auto">
        <el-table-column prop="fullName" :label="t('ops.fullName')" min-width="155" />
        <el-table-column prop="user" :label="t('ops.username')" min-width="120" />
        <el-table-column prop="email" :label="t('ops.email')" min-width="190" />
        <el-table-column prop="role.name" :label="t('ops.role')" min-width="95" />
        <el-table-column :label="t('ops.accountState')" min-width="105">
          <template #default="{ row }"><el-tag :type="row.active ? 'success' : 'info'">{{ t(row.active ? 'ops.active' : 'ops.inactive') }}</el-tag></template>
        </el-table-column>
        <el-table-column :label="t('ops.actions')" min-width="100">
          <template #default="{ row }"><el-button text :disabled="rolesLoading || !!rolesError" @click="open(row)" :icon="EditPen">{{ t('ops.edit') }}</el-button></template>
        </el-table-column>
      </el-table>
    </OperationState>
    <el-pagination v-if="total > size" v-model:current-page="page" class="ops-pagination" :page-size="size" :total="total" layout="prev, pager, next" :pager-count="5" />

    <el-dialog v-model="dialog" :title="t(editing ? 'ops.editUser' : 'ops.newUser')" width="min(95vw, 40rem)" :close-on-click-modal="false">
      <el-alert v-if="validation || failure" class="ops-error" :title="validation || failure" type="error" :closable="false" />
      <el-form label-position="top" :disabled="saving" @submit.prevent="submit">
        <div class="ops-form-grid">
          <el-form-item :label="t('ops.fullName')" required><el-input v-model="form.fullName" maxlength="255" /></el-form-item>
          <el-form-item :label="t('ops.username')" required><el-input v-model="form.user" maxlength="255" autocomplete="off" /></el-form-item>
          <el-form-item :label="t('ops.email')" required><el-input v-model="form.email" type="email" maxlength="255" /></el-form-item>
          <el-form-item :label="t('ops.role')" required>
            <el-select v-model="form.roleId"><el-option v-for="role in listRoles()" :key="role.id" :label="role.name" :value="role.id!" /></el-select>
          </el-form-item>
          <el-form-item :label="t(editing ? 'ops.newPassword' : 'ops.password')" :required="!editing">
            <el-input v-model="form.password" type="password" maxlength="72" show-password autocomplete="new-password" />
          </el-form-item>
          <el-form-item v-if="editing" :label="t('ops.active')"><el-switch v-model="form.active" /></el-form-item>
        </div>
        <div class="ops-actions">
          <el-button @click="dialog = false" :icon="Close" round plain>{{ t('common.cancel') }}</el-button>
          <el-button type="primary" native-type="submit" :loading="saving" :icon="Select" round>{{ t('ops.save') }}</el-button>
        </div>
      </el-form>
    </el-dialog>
  </section>
</template>
