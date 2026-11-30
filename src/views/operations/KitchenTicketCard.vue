<script setup lang="ts">
import { Printer } from '@element-plus/icons-vue'
import { computed, nextTick, onBeforeUnmount, ref } from 'vue'
import type { Ticket } from '@/api/kitchen'
import { useOperations } from '@/composables/useOperations'

const props = defineProps<{ ticket: Ticket; paperMm: number; elapsed?: number; late?: boolean }>()
const { t, date } = useOperations()
const printing = ref(false)
const width = computed(() => props.paperMm === 58 ? '52mm' : '72mm')
let timeout: number | undefined
function cleanup() {
  printing.value = false
  window.clearTimeout(timeout)
  window.removeEventListener('afterprint', cleanup)
}
async function print() {
  printing.value = true
  await nextTick()
  window.addEventListener('afterprint', cleanup, { once: true })
  timeout = window.setTimeout(cleanup, 60_000)
  window.print()
}
onBeforeUnmount(cleanup)
</script>

<template>
  <article class="kitchen-ticket" :class="{ late }" :style="{ '--station-color': ticket.station.color }">
    <header>
      <h3>{{ ticket.orderNumber }} · {{ ticket.table || t('ops.noTable') }}</h3>
      <p>{{ ticket.station.label }} · {{ t(ticket.round === 1 ? 'kitchen.round' : 'kitchen.additional', {
        n:
          ticket.round
      }) }}</p>
      <p class="kitchen-meta">
        <strong>{{ t('kitchen.status.' + ticket.status) }}</strong> · {{ date(ticket.createdAt) }}
        <span v-if="elapsed != null"> · {{ t('kitchen.elapsed', { n: elapsed }) }}</span>
        <strong v-if="late"> · {{ t('kitchen.late') }}</strong>
      </p>
    </header>
    <p v-if="ticket.allergies.length" class="ticket-warning">{{ t('ops.allergies') }}: {{ ticket.allergies.join(', ') }}
    </p>
    <p v-if="ticket.notes">{{ ticket.notes }}</p>
    <p v-if="ticket.cancellationReason" class="ticket-warning">{{ t('kitchen.cancelledLine', {
      reason:
        ticket.cancellationReason
    }) }}</p>
    <ul>
      <li v-for="line in ticket.items" :key="line.id">
        <strong :class="{ struck: line.cancellationReason }">{{ line.quantity }} × {{ line.name }}</strong>
        <span v-if="line.size"> · {{ line.size }}</span>
        <div v-if="line.attributes.length || line.modifiers.length">
          {{ [...line.attributes, ...line.modifiers].join('·') }}</div>
        <div v-if="line.notes">{{ line.notes }}</div>
        <p v-if="line.cancellationReason" class="ticket-warning">{{ t('kitchen.cancelledLine', {
          reason:
            line.cancellationReason
        }) }}</p>
        <slot name="line" :line="line" />
      </li>
    </ul>
    <footer>
      <slot />
      <el-button @click="print" :icon="Printer" round plain>{{ t('kitchen.print') }}</el-button>
    </footer>
    <Teleport to="body">
      <article v-if="printing" class="thermal-kitchen-print" :style="{ width }" :data-station="ticket.station.code">
        <h1>{{ ticket.folio }}</h1>
        <p>{{ ticket.station.label }} · {{ ticket.station.code }}</p>
        <p>{{ ticket.table || t('ops.noTable') }} · {{ date(ticket.createdAt) }}</p>
        <p>{{ t('kitchen.status.' + ticket.status) }}</p>
        <p v-if="ticket.allergies.length"><strong>{{ t('ops.allergies') }}: {{ ticket.allergies.join(', ') }}</strong>
        </p>
        <p v-if="ticket.notes">{{ ticket.notes }}</p>
        <p v-if="ticket.cancellationReason">{{ t('kitchen.cancelledLine', { reason: ticket.cancellationReason }) }}</p>
        <hr />
        <p v-for="line in ticket.items" :key="line.id">
          <strong>{{ line.quantity }} × {{ line.name }} {{ line.size }}</strong><br />
          {{ [...line.attributes, ...line.modifiers].join(' · ') }} {{ line.notes }}
          <strong v-if="line.cancellationReason">{{ t('kitchen.cancelledLine', { reason: line.cancellationReason })
          }}</strong>
        </p>
      </article>
    </Teleport>
  </article>
</template>

<style scoped>
.kitchen-ticket {
  min-width: 0;
  padding: 1rem;
  border: 1px solid var(--el-border-color);
  border-inline-start: 6px solid var(--station-color);
  border-radius: .65rem;
  overflow-wrap: anywhere;
}

.kitchen-ticket.late {
  border-color: var(--el-color-danger);
  background: var(--el-color-danger-light-9);
}

h3,
p {
  margin: 0 0 .45rem;
}

.kitchen-meta {
  font-size: .9rem;
}

ul {
  padding-inline-start: 1.2rem;
}

li {
  margin-bottom: .7rem;
}

footer {
  display: flex;
  flex-wrap: wrap;
  gap: .5rem;
}



.ticket-warning {
  color: var(--el-color-danger);
  font-weight: 700;
}

.struck {
  text-decoration: line-through;
}
</style>
<style>
.thermal-kitchen-print {
  display: none;
}

@page kitchen-ticket {
  margin: 2mm;
}

@media print {
  body:has(> .thermal-kitchen-print)> :not(.thermal-kitchen-print) {
    display: none !important;
  }

  body:has(> .thermal-kitchen-print) {
    margin: 0;
    background: white;
  }

  .thermal-kitchen-print {
    display: block;
    page: kitchen-ticket;
    color: black;
    font: 10pt/1.25 monospace;
    overflow-wrap: anywhere;
    break-inside: avoid;
  }

  .thermal-kitchen-print h1 {
    font-size: 13pt;
  }
}
</style>
