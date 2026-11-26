<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { auditApi, type AuditFilter } from '@/api/audit'
import { useOperations, useQuery } from '@/composables/useOperations'
import OperationState from '@/components/OperationState.vue'

const { t, locale } = useOperations()
const initial: AuditFilter = { page: 0 }
const form = ref<AuditFilter>({ ...initial })
const filters = ref<AuditFilter>({ ...initial })
const actors = useQuery(auditApi.actors)
const entries = useQuery(() => auditApi.events(filters.value))
const chosen = ref<number>()
const detail = useQuery(() => auditApi.detail(chosen.value!))
const actions = ['ORDER_CANCELLED', 'KITCHEN_ITEM_CANCELLED', 'DISCOUNT_SET', 'DISCOUNT_REMOVED', 'PAYMENT_REFUNDED',
  'ADJUST', 'CLOSE', 'MOVE', 'USER_ACCESS_CHANGED', 'CREATE', 'UPDATE', 'PRICE_SET', 'PRICE_CHANGE']
const entities = ['Order', 'OrderItem', 'Payment', 'InventoryStock', 'CashShift', 'Role', 'User', 'StoreSettings', 'Item']
const time = (at: string) => new Intl.DateTimeFormat(locale.value, { dateStyle: 'short', timeStyle: 'short',
  timeZone: entries.value.value?.timeZone }).format(new Date(at))
onMounted(async () => { await Promise.all([actors.load(), entries.load()]) })
function search() {
  filters.value = { ...form.value, page: 0, from: form.value.from || undefined, to: form.value.to || undefined,
    entityId: form.value.entityId || undefined }
  void entries.load()
}
function page(number: number) {
  filters.value = { ...filters.value, page: number - 1 }
  void entries.load()
}
function open(id: number) {
  detail.value.value = undefined
  chosen.value = id
  void detail.load()
}
</script>

<template>
  <section class="ops-page audit">
    <h1>{{ t('audit.title') }}</h1>
    <p>{{ t('audit.recent') }}</p>
    <form class="filters" @submit.prevent="search">
      <label>{{ t('audit.actor') }}<select v-model="form.actorId">
        <option :value="undefined">{{ t('pos.all') }}</option>
        <option v-for="actor in actors.value.value" :key="actor.id" :value="actor.id">{{ actor.name }} (#{{ actor.id }})</option>
      </select></label>
      <label>{{ t('audit.action') }}<select v-model="form.action">
        <option :value="undefined">{{ t('pos.all') }}</option>
        <option v-for="action in actions" :key="action" :value="action">{{ t('audit.actions.' + action) }}</option>
      </select></label>
      <label>{{ t('audit.entity') }}<select v-model="form.entity">
        <option :value="undefined">{{ t('pos.all') }}</option>
        <option v-for="entity in entities" :key="entity" :value="entity">{{ t('audit.entities.' + entity) }}</option>
      </select></label>
      <label>{{ t('audit.entityId') }}<input v-model.trim="form.entityId" maxlength="128" /></label>
      <label>{{ t('shift.from') }}<input v-model="form.from" type="date" /></label>
      <label>{{ t('shift.to') }}<input v-model="form.to" type="date" /></label>
      <button type="submit" class="el-button el-button--primary">{{ t('shift.filter') }}</button>
    </form>
    <OperationState v-if="actors.error.value" :loading="actors.loading.value" :error="actors.error.value" @retry="actors.load" />
    <OperationState :loading="entries.loading.value" :error="entries.error.value" :empty="!entries.value.value?.events.length" @retry="entries.load">
      <div class="scroll" tabindex="0" :aria-label="t('audit.title')">
        <table>
          <thead><tr><th v-for="col in ['date','actor','action','entity','detail']" :key="col" scope="col">{{ t('audit.' + col) }}</th></tr></thead>
          <tbody><tr v-for="row in entries.value.value?.events" :key="row.id">
            <td>{{ time(row.at) }}</td><td>{{ row.actor ?? (row.actorId ? '#' + row.actorId : t('audit.system')) }}</td>
            <td>{{ t('audit.actions.' + row.action, row.action) }}</td>
            <td>{{ t('audit.entities.' + row.entity, row.entity) }} · {{ row.entityId }}</td>
            <td><button class="el-button" type="button" @click="open(row.id)">{{ t('audit.detail') }} #{{ row.id }}</button></td>
          </tr></tbody>
        </table>
      </div>
      <el-pagination :current-page="filters.page + 1" :total="entries.value.value?.total ?? 0" :page-size="25"
        layout="prev, pager, next" @current-change="page" />
    </OperationState>
    <el-dialog :model-value="chosen != null" :title="t('audit.detail') + ' #' + chosen" width="min(94vw, 56rem)"
      @close="chosen = undefined">
      <OperationState :loading="detail.loading.value" :error="detail.error.value" @retry="detail.load">
        <template v-if="detail.value.value">
          <p>{{ time(detail.value.value.event.at) }} · {{ t('audit.actions.' + detail.value.value.event.action, detail.value.value.event.action) }}</p>
          <div class="versions">
            <section v-for="key in ['before','after'] as const" :key="key">
              <h2>{{ t('audit.' + key) }}</h2>
              <pre>{{ JSON.stringify(detail.value.value[key] ?? {}, null, 2) }}</pre>
            </section>
          </div>
        </template>
      </OperationState>
    </el-dialog>
  </section>
</template>

<style scoped>
.filters { display: flex; flex-wrap: wrap; align-items: end; gap: .7rem; margin-block: 1rem; }
.filters label { display: grid; gap: .3rem; }
input, select, button { min-height: 2.75rem; }
input, select { padding-inline: .4rem; }
.scroll { overflow: auto; }
table { width: 100%; }
th, td { text-align: start; padding: .45rem; border-bottom: 1px solid var(--el-border-color); }
.versions { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr)); gap: .75rem; }
pre { white-space: pre-wrap; overflow-wrap: anywhere; padding: .6rem; background: var(--el-fill-color-light); border-radius: .4rem; }
</style>
