import { onMounted, onScopeDispose } from 'vue'
import { BASE_URL } from '@/common/Constants'
import { session } from '@/api/session'

/** SSE carries invalidations only; authenticated REST remains the source of truth. */
export function useKitchenUpdates(refresh: () => void, enabled = () => true, endpoint = '/kitchen/events') {
  const abort = new AbortController()
  let connected = false
  let retry: number | undefined
  let fallback: number | undefined
  let queued: number | undefined
  const schedule = () => {
    window.clearTimeout(queued)
    queued = window.setTimeout(() => { if (enabled()) refresh() }, 100)
  }
  async function connect() {
    const token = session.get()
    if (!token || abort.signal.aborted || !enabled()) return
    try {
      const response = await fetch(BASE_URL + endpoint, {
        signal: abort.signal, headers: { Authorization: 'Bearer ' + token, Accept: 'text/event-stream' },
        cache: 'no-store',
      })
      if (response.status === 401 || response.status === 403) {
        window.clearInterval(fallback)
        return
      }
      if (!response.ok || !response.body) throw new Error('SSE unavailable')
      connected = true
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let pending = ''
      try {
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          pending = (pending + decoder.decode(value, { stream: true })).replace(/\r\n/g, '\n')
          const events = pending.split('\n\n')
          pending = events.pop() ?? ''
          if (events.some((event) => event.includes('event:refresh') || event.includes('event: refresh'))) schedule()
        }
      } finally { reader.releaseLock() }
    } catch { /* A brief polling fallback covers proxies and reconnects. */ }
    finally { connected = false }
    if (!abort.signal.aborted) retry = window.setTimeout(() => { void connect() }, 4_000)
  }
  onMounted(() => {
    if (!enabled()) return
    void connect()
    fallback = window.setInterval(() => { if (!connected && enabled() && session.get()) schedule() }, 10_000)
  })
  onScopeDispose(() => {
    abort.abort()
    window.clearTimeout(retry)
    window.clearTimeout(queued)
    window.clearInterval(fallback)
  })
}
