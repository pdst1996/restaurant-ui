<script setup lang="ts">
import { Close, EditPen, Refresh, Search, Select } from '@element-plus/icons-vue'
import { computed, onMounted, ref, watch } from 'vue'
import { adjustmentKinds, inventoryApi, type AdjustKind, type Stock } from '@/api/inventory'
import { operations } from '@/api/operations'
import type { ItemResponse } from '@/api/types'
import { useAuth } from '@/composables/useAuth'
import { useMutation, useOperations, useQuery } from '@/composables/useOperations'
import OperationState from '@/components/OperationState.vue'

const { t, text, date, locale } = useOperations()
const { can } = useAuth()
const { run, failure, saving } = useMutation()
const low = ref(false)
const page = ref(0)
const ledgerPage = ref(0)
const sku = ref('')
const chosen = ref<Stock>()
const list = useQuery(() => inventoryApi.list(low.value, page.value))
const ledger = useQuery(() => inventoryApi.movements(chosen.value!.itemId, ledgerPage.value))
const search = useQuery(() => operations.list<ItemResponse>('/item/items', { sku: sku.value.trim() || undefined, size: 15 }))
const format = computed(() => new Intl.NumberFormat(locale.value, { maximumFractionDigits: 4 }))
const form = ref<{ itemId: number; name: string; locked: boolean; unit: string; unitsPerSale: number; lowAt: number }>()
const adjustment = ref<{ kind: AdjustKind; quantity?: number; reason: string }>()

onMounted(list.load)
watch([low, page], () => { void list.load() })
watch(ledgerPage, () => { if (chosen.value) void ledger.load() })
function choose(row: Stock) {
  chosen.value = row
  ledger.value.value = undefined
  ledgerPage.value = 0
  failure.value = ''
  adjustment.value = undefined
  void ledger.load()
}
function configure(itemId: number, name: string, row?: Stock) {
  failure.value = ''
  form.value = { itemId, name, unit: row?.unit ?? '', unitsPerSale: row?.unitsPerSale ?? 1, lowAt: row?.lowAt ?? 0, locked: !!row }
}
async function track() {
  const current = form.value
  if (!current || typeof current.unitsPerSale !== 'number' || typeof current.lowAt !== 'number') return
  const saved = await run(() => inventoryApi.track(current.itemId, { unit: current.unit, unitsPerSale: current.unitsPerSale, lowAt: current.lowAt }))
  if (saved) { form.value = undefined; choose(saved); await list.load() }
}
function movement() {
  failure.value = ''
  adjustment.value = { kind: 'IN', reason: '' }
}
async function adjust() {
  const row = chosen.value
  const input = adjustment.value
  if (!row || !input || typeof input.quantity !== 'number') return
  const result = await run(() => inventoryApi.adjust(row.itemId, { kind: input.kind, quantity: input.quantity!, reason: input.reason }))
  if (result) { choose(result); await list.load() }
}
</script>

<template>
  <section class="ops-page stock">
    <h1>{{ t('inventory.title') }}</h1>
    <p v-if="list.value.value?.enabled === false" role="status">{{ t('inventory.disabled') }}</p>
    <div class="ops-toolbar">
      <el-checkbox v-model="low" @change="page = 0">{{ t('inventory.low') }}</el-checkbox>
      <el-button @click="list.load" :icon="Refresh" round plain>{{ t('ops.refresh') }}</el-button>
    </div>
    <p v-if="failure" role="alert">{{ failure }}</p>
    <OperationState :loading="list.loading.value" :error="list.error.value" :empty="!list.value.value?.items.length" @retry="list.load">
      <ul class="stock-list">
        <li v-for="row in list.value.value?.items" :key="row.itemId">
          <el-button @click="choose(row)" :aria-pressed="chosen?.itemId === row.itemId" round plain>{{ text(row.name, row.sku) }}</el-button>
          <span>{{ format.format(row.onHand) }} {{ row.unit }}</span>
          <el-tag v-if="row.soldOut" type="danger">{{ t('pos.soldOut') }}</el-tag>
          <el-tag v-else-if="row.low" type="warning">{{ t('inventory.low') }}</el-tag>
        </li>
      </ul>
      <el-pagination :current-page="page + 1" :page-size="30" :total="list.value.value?.total ?? 0" layout="prev, pager, next" @current-change="page = $event - 1" />
    </OperationState>
    <article v-if="chosen">
      <h2>{{ text(chosen.name, chosen.sku) }}</h2>
      <p>{{ t('inventory.onHand') }}: {{ format.format(chosen.onHand) }} {{ chosen.unit }} · {{ t('inventory.lowAt') }}: {{ format.format(chosen.lowAt) }} {{ chosen.unit }}</p>
      <div v-if="can('inventory:manage')" class="ops-toolbar">
        <el-button @click="configure(chosen.itemId, text(chosen.name, chosen.sku), chosen)" :icon="EditPen" round plain>{{ t('ops.edit') }}</el-button>
        <el-button @click="movement" :icon="EditPen" round plain>{{ t('inventory.adjust') }}</el-button>
      </div>
      <form v-if="adjustment" @submit.prevent="adjust">
        <label>{{ t('inventory.adjust') }}<el-select v-model="adjustment.kind">
          <el-option v-for="kind in adjustmentKinds" :key="kind" :value="kind" :label="t('inventory.kind.' + kind)" />
        </el-select></label>
        <label>{{ t('inventory.quantity') }}<el-input v-model.number="adjustment.quantity" required type="number" min="0.0001" step="0.0001" /></label>
        <label>{{ t('ops.reason') }}<el-input v-model.trim="adjustment.reason" required maxlength="500" /></label>
        <el-button native-type="submit" :disabled="saving" type="primary" :icon="Select" round>{{ t('ops.confirm') }}</el-button>
        <el-button @click="adjustment = undefined" :icon="Close" round plain>{{ t('common.cancel') }}</el-button>
      </form>
      <h3>{{ t('inventory.movements') }}</h3>
      <OperationState :loading="ledger.loading.value" :error="ledger.error.value" :empty="!ledger.value.value?.movements.length" @retry="ledger.load">
        <ul><li v-for="row in ledger.value.value?.movements" :key="row.id">
          {{ date(row.at) }} · {{ t('inventory.kind.' + row.kind) }} · {{ format.format(row.delta) }} {{ row.unit }}
          · {{ t('inventory.onHand') }}: {{ format.format(row.balance) }}
          <template v-if="row.reason"> · {{ row.reason }}</template>
        </li></ul>
        <el-pagination :current-page="ledgerPage + 1" :page-size="25" :total="ledger.value.value?.total ?? 0" layout="prev, pager, next" @current-change="ledgerPage = $event - 1" />
      </OperationState>
    </article>
    <article v-if="can('inventory:manage') && can('items:view')">
      <h2>{{ t('inventory.track') }}</h2>
      <form @submit.prevent="search.load">
        <label>{{ t('inventory.sku') }}<el-input v-model.trim="sku" required maxlength="255" /></label>
        <el-button native-type="submit" :icon="Search" round plain>{{ t('pos.search') }}</el-button>
      </form>
      <OperationState v-if="search.loading.value || search.error.value || search.value.value" :loading="search.loading.value"
        :error="search.error.value" :empty="!search.value.value?.length" @retry="search.load">
        <el-button v-for="item in search.value.value" :key="item.id"
          @click="item.id && configure(item.id, text(item.displayName, item.sku), list.value.value?.items.find(row => row.itemId === item.id))" round plain>
          {{ text(item.displayName, item.sku) }}
        </el-button>
      </OperationState>
    </article>
    <article v-if="form">
      <h2>{{ form.name }}</h2>
      <form @submit.prevent="track">
        <label>{{ t('inventory.unit') }}<el-input v-model.trim="form.unit" required maxlength="20" :readonly="form.locked" /></label>
        <label>{{ t('inventory.unitsPerSale') }}<el-input v-model.number="form.unitsPerSale" required type="number" min="0.0001" step="0.0001" /></label>
        <label>{{ t('inventory.lowAt') }}<el-input v-model.number="form.lowAt" required type="number" min="0" step="0.0001" /></label>
        <el-button native-type="submit" :disabled="saving" type="primary" :icon="Select" round>{{ t('ops.confirm') }}</el-button>
        <el-button @click="form = undefined" :icon="Close" round plain>{{ t('common.cancel') }}</el-button>
      </form>
    </article>
  </section>
</template>

<style scoped>
article { margin-block: 1rem; padding: 1rem; border: 1px solid var(--el-border-color); border-radius: .6rem; }
form { display: flex; flex-wrap: wrap; align-items: end; gap: .75rem; margin-block: .75rem; }
form label { display: grid; gap: .25rem; max-width: 100%; }
.stock-list { padding: 0; }
.stock-list li { display: flex; flex-wrap: wrap; align-items: center; gap: .6rem; padding-block: .3rem; }
</style>
