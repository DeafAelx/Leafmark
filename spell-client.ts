/* Клиент воркера орфографии: Blob-Worker из встроенного кода, очередь запросов,
 * отмена устаревших ответов по ревизии документа, кэш подсказок. */
import { SPELL_WORKER_CODE } from './spell-worker.generated'
import type { Issue, Lang } from './spell-core'

export interface WorkerRequest { id: number; type: string; [k: string]: unknown }

export interface SpellStatus { loaded: Record<string, 'idle' | 'loading' | 'ready' | 'error' | 'unavailable'>; state: 'disabled' | 'loading' | 'ready' | 'scanning' | 'unavailable' | 'partial'; message?: string }

type Pending = { resolve: (v: any) => void; reject: (e: Error) => void; key?: number }

export class SpellClient {
  private worker: Worker | null = null
  private seq = 0
  private pending = new Map<number, Pending>()
  private loaded = false
  private loadPromise: Promise<Record<string, string>> | null = null
  private onIssues: ((r: { key: number; issues: Issue[] }) => void) | null = null
  private latestScanKey = 0
  private suggestionsCache = new Map<string, string[]>()
  readonly status: Record<string, 'idle' | 'loading' | 'ready' | 'error' | 'unavailable'> = { 'ru-RU': 'idle', 'en-US': 'idle' }
  lastError: string | null = null

  /** Проверка доступности Worker (в некоторых окружениях file:// воркеры из Blob запрещены). */
  static available(): boolean { try { return typeof Worker !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' } catch { return false } }

  private ensure(): Worker {
    if (this.worker) return this.worker
    if (!SpellClient.available()) throw new Error('Web Worker недоступен в этом окружении')
    const blob = new Blob([SPELL_WORKER_CODE], { type: 'text/javascript' })
    const url = URL.createObjectURL(blob)
    let w: Worker
    try { w = new Worker(url) } catch (e) { URL.revokeObjectURL(url); throw e }
    // URL освобождается после запуска воркера; сам воркер уже загрузил код.
    setTimeout(() => { try { URL.revokeObjectURL(url) } catch { /* ignore */ } }, 10000)
    w.onmessage = (ev: MessageEvent) => {
      const m = ev.data
      if (!m || typeof m !== 'object') return
      const p = this.pending.get(m.id)
      if (!p) return
      this.pending.delete(m.id)
      if (Array.isArray(m.issues)) {
        // Устаревший результат (ключ меньше последнего запрошенного) — отбрасываем (§10.8, AT-X-06).
        if (p.key != null && p.key !== this.latestScanKey) { p.resolve({ stale: true, issues: [] }); return }
      }
      if (m.ok === false) p.reject(new Error(String(m.error || 'worker-error'))); else p.resolve(m)
    }
    w.onerror = (e: ErrorEvent) => {
      this.lastError = e.message || 'Ошибка воркера орфографии'
      for (const [, p] of this.pending) p.reject(new Error(this.lastError))
      this.pending.clear()
      this.worker = null; this.loaded = false; this.loadPromise = null
    }
    this.worker = w
    return w
  }

  private call<T>(msg: Record<string, unknown>, key?: number): Promise<T> {
    let w: Worker
    try { w = this.ensure() } catch (e) { return Promise.reject(e as Error) }
    const id = ++this.seq
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve, reject, key })
      try { w.postMessage({ ...msg, id }) } catch (e) { this.pending.delete(id); reject(e as Error) }
    })
  }

  /** Загрузить словари (один раз; повторный вызов возвращает ту же попытку, после ошибки можно повторить). */
  load(languages: Lang[] = ['ru-RU', 'en-US']): Promise<Record<string, string>> {
    if (this.loadPromise) return this.loadPromise
    for (const l of languages) this.status[l] = 'loading'
    this.loadPromise = this.call<{ status: Record<string, string> }>({ type: 'load', languages }).then(r => {
      for (const [l, s] of Object.entries(r.status || {})) this.status[l] = s === 'ready' ? 'ready' : 'error'
      this.loaded = true
      return this.status as Record<string, string>
    }).catch(e => { this.loadPromise = null; for (const l of languages) this.status[l] = 'error'; this.lastError = String((e as Error)?.message || e); throw e })
    return this.loadPromise
  }

  get isLoaded() { return this.loaded }

  /**
   * Проверка кусков документа. key — монотонный номер запроса: ответы с меньшим key
   * (или для старой ревизии) никогда не применяются.
   */
  async check(req: { key: number; revision: number; chunks: { base: number; text: string }[]; languages: Lang[]; yoAware: boolean; accepted: string[]; ignored: { from: number; to: number }[] }): Promise<{ stale: boolean; issues: Issue[] }> {
    if (req.key > this.latestScanKey) this.latestScanKey = req.key
    const r = await this.call<{ issues: Issue[]; key: number }>({ type: 'check', ...req }, req.key)
    if ((r as any).stale || r.key !== this.latestScanKey) return { stale: true, issues: [] }
    return { stale: false, issues: r.issues || [] }
  }

  async suggest(word: string, lang: Lang): Promise<string[]> {
    const ck = lang + ':' + word.toLowerCase()
    const hit = this.suggestionsCache.get(ck); if (hit) return hit
    try {
      const r = await this.call<{ suggestions: string[] }>({ type: 'suggest', word, lang })
      const s = (r.suggestions || []).slice(0, 5)
      if (this.suggestionsCache.size > 5000) this.suggestionsCache.clear()
      this.suggestionsCache.set(ck, s); return s
    } catch { return [] }
  }

  clearSuggestions() { this.suggestionsCache.clear() }

  /** Разрешить повторную загрузку словарей после ошибки. */
  resetLoad() { this.loadPromise = null; this.loaded = false }

  /** Новый запрос сканирования отменяет приём предыдущих ответов. */
  invalidate() { this.latestScanKey++ }

  dispose() { try { this.worker?.terminate() } catch { /* ignore */ } this.worker = null; this.loaded = false; this.loadPromise = null; this.pending.clear() }
}
