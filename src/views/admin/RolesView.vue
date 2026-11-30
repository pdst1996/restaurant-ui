<script setup lang="ts">
import { Close, EditPen, Plus, Select } from '@element-plus/icons-vue'
import { ref } from 'vue'
import { operations, rolePath, type Role, type RoleInput } from '@/api/operations'
import { useOperations, useMutation, useQuery } from '@/composables/useOperations'
import OperationState from '@/components/OperationState.vue'

const { t, confirm } = useOperations()
const { value, loading, error, load } = useQuery(async () => {
  const [roles, permissions] = await Promise.all([operations.list<Role>(rolePath), operations.permissions()])
  return { roles, permissions }
})
void load()
const { saving, failure, run } = useMutation()
const editing = ref<Role>()
const form = ref<RoleInput>({ name: '', active: true, permissions: [] })
const dialog = ref(false)
const validation = ref('')
const fixedNames = new Set(['gerente', 'mesero', 'cocina', 'cajero', 'manager', 'waiter', 'cocker', 'cleaner'])

function open(role?: Role) {
  editing.value = role
  form.value = { name: role?.name ?? '', active: role?.active ?? true, permissions: [...(role?.permissions ?? [])] }
  validation.value = ''
  failure.value = ''
  dialog.value = true
}

async function save() {
  const name = form.value.name.trim()
  if (!name) {
    validation.value = t('ops.nameRequired')
    return
  }
  validation.value = ''
  if (editing.value?.active && !form.value.active && !await confirm(t('ops.confirmRoleDeactivate'))) return
  const updated = await run(() => operations.saveRole({ ...form.value, name }, editing.value?.id))
  if (updated) {
    dialog.value = false
    await load()
  }
}
</script>

<template>
  <section class="ops-page">
    <h1>{{ t('ops.roles') }}</h1>
    <div class="ops-toolbar"><el-button type="primary" :disabled="loading || !!error" @click="open()" :icon="Plus" round>{{ t('ops.newRole') }}</el-button></div>
    <OperationState :loading="loading" :error="error" :empty="!value?.roles.length" @retry="load">
      <el-table :data="value?.roles" row-key="id">
        <el-table-column prop="name" :label="t('ops.role')" min-width="135" />
        <el-table-column :label="t('ops.accountState')" min-width="100">
          <template #default="{ row }"><el-tag :type="row.active ? 'success' : 'info'">{{ t(row.active ? 'ops.active' : 'ops.inactive') }}</el-tag></template>
        </el-table-column>
        <el-table-column :label="t('ops.permissions')" min-width="155">
          <template #default="{ row }">{{ row.permissions?.length ?? 0 }}</template>
        </el-table-column>
        <el-table-column :label="t('ops.actions')" min-width="130">
          <template #default="{ row }"><el-button text @click="open(row)" :icon="EditPen">{{ t(row.name === 'admin' ? 'ops.details' : 'ops.edit') }}</el-button></template>
        </el-table-column>
      </el-table>
    </OperationState>

    <el-dialog v-model="dialog" :title="t(editing ? 'ops.roleDetails' : 'ops.newRole')" width="min(95vw, 42rem)" :close-on-click-modal="false">
      <el-alert v-if="validation || failure" class="ops-error" :title="validation || failure" type="error" :closable="false" />
      <el-form label-position="top" :disabled="saving || editing?.name === 'admin'" @submit.prevent="save">
        <div class="ops-form-grid">
          <el-form-item :label="t('ops.role')" required>
            <el-input v-model="form.name" maxlength="255" :disabled="fixedNames.has(editing?.name ?? '')" />
          </el-form-item>
          <el-form-item :label="t('ops.active')"><el-switch v-model="form.active" /></el-form-item>
        </div>
        <el-form-item :label="t('ops.permissions')">
          <el-checkbox-group v-model="form.permissions" class="ops-form-grid permissions">
            <el-checkbox v-for="permission in value?.permissions" :key="permission" :value="permission">{{ permission }}</el-checkbox>
          </el-checkbox-group>
        </el-form-item>
        <div v-if="editing?.name !== 'admin'" class="ops-actions">
          <el-button @click="dialog = false" :icon="Close" round plain>{{ t('common.cancel') }}</el-button>
          <el-button type="primary" native-type="submit" :loading="saving" :icon="Select" round>{{ t('ops.save') }}</el-button>
        </div>
      </el-form>
    </el-dialog>
  </section>
</template>

<style scoped>.permissions { width: 100%; }</style>
