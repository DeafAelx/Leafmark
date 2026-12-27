// Код воркера орфографии. Собирается esbuild в spell-worker.generated.ts.
// Воркер не имеет доступа к DOM и файловой системе; получает только текст.
import nspell from 'nspell'
import { scanText, suggestions as suggestFor, type Engine, type Lang } from './spell-core'
import { RU_AFF, RU_DIC, EN_AFF, EN_DIC } from './dict-data.generated'

type Langs = Partial<Record<Lang, Engine>>
let engines: Langs = {}
const status: Record<string, string> = { 'ru-RU': 'idle', 'en-US': 'idle' }
const cache: Record<string, Map<string, boolean>> = { 'ru-RU': new Map(), 'en-US': new Map() }
const CACHE_LIMIT = 20000

function loadLang(lang: Lang): string {
  if (status[lang] === 'ready') return 'ready'
  try {
    const aff = lang === 'ru-RU' ? RU_AFF : EN_AFF, dic = lang === 'ru-RU' ? RU_DIC : EN_DIC
    if (!aff || !dic || dic.length < 100) throw new Error('данные словаря отсутствуют')
    const s = nspell(aff, dic)
    const wrap: Engine = {
      correct(w: string): boolean {
        const c = cache[lang]
        const hit = c.get(w); if (hit !== undefined) return hit
        let v = false
        try { v = s.correct(w) } catch { v = false }
        if (c.size >= CACHE_LIMIT) c.clear()
        c.set(w, v)
        return v
      },
      suggest(w: string): string[] {
        try { return (s.suggest(w) || []).filter((x: string) => typeof x === 'string').slice(0, 20) } catch { return [] }
      },
    }
    engines = { ...engines, [lang]: wrap }
    status[lang] = 'ready'
    return 'ready'
  } catch (e) {
    status[lang] = 'error'
    return 'error:' + String((e as Error)?.message || e)
  }
}

const ctx: any = self as any
if (typeof ctx.addEventListener === 'function') {
  ctx.addEventListener('message', (ev: MessageEvent) => {
    const msg = ev.data
    if (!msg || typeof msg !== 'object') return
    const id = msg.id
    try {
      if (msg.type === 'ping') { ctx.postMessage({ id, ok: true, pong: true }); return }
      if (msg.type === 'load') {
        const st: Record<string, string> = {}
        for (const lang of (msg.languages || []) as Lang[]) st[lang] = loadLang(lang)
        ctx.postMessage({ id, ok: true, status: st }); return
      }
      if (msg.type === 'check') {
        const langs: Lang[] = (msg.languages || []).filter((l: Lang) => engines[l])
        if (!langs.length) { ctx.postMessage({ id, ok: false, error: 'unavailable', status }); return }
        // Проверяем кусками; принимаем только запросы, разрешённые к обработке (отмена — по ключу).
        const accepted = new Set<string>(msg.accepted || [])
        const ignored: { from: number; to: number }[] = msg.ignored || []
        const all = []
        for (const ch of msg.chunks || []) {
          const r = scanText(ch.text, engines, { languages: langs, yoAware: !!msg.yoAware, accepted, ignored, revision: msg.revision })
          for (const it of r.issues) all.push({ from: it.from + (ch.base || 0), to: it.to + (ch.base || 0), word: it.word, lang: it.lang, id: it.id })
        }
        ctx.postMessage({ id, ok: true, key: msg.key, issues: all, status }); return
      }
      if (msg.type === 'suggest') {
        const lang = msg.lang as Lang
        const eng = engines[lang]
        if (!eng) { ctx.postMessage({ id, ok: false, error: 'unavailable', suggestions: [] }); return }
        const s = suggestFor(eng, String(msg.word || ''), lang, 5)
        ctx.postMessage({ id, ok: true, suggestions: s, lang }); return
      }
      ctx.postMessage({ id, ok: false, error: 'unknown-request' })
    } catch (e) {
      ctx.postMessage({ id, ok: false, error: String((e as Error)?.message || e) })
    }
  })
}
