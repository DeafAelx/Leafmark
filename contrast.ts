/* Чистые функции контраста WCAG 2.x. Без DOM — тестируются в Node. */

export function normalizeHex(input: string): string | null {
  if (typeof input !== 'string') return null
  const m = /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.exec(input.trim())
  return m ? '#' + m[1].toUpperCase() : null
}

export function parseRgba(hex: string): [number, number, number, number] | null {
  const h = normalizeHex(hex)
  if (!h) return null
  const n = parseInt(h.slice(1, 7), 16)
  const a = h.length === 9 ? parseInt(h.slice(7, 9), 16) / 255 : 1
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, a]
}

export function toHex(r: number, g: number, b: number, a = 1): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0').toUpperCase()
  return '#' + c(r) + c(g) + c(b) + (a < 1 ? c(a * 255) : '')
}

/** Наложение полупрозрачного foreground на непрозрачный background. */
export function composite(fg: string, bg: string): string {
  const f = parseRgba(fg), b = parseRgba(bg)
  if (!f || !b) return fg
  if (f[3] >= 1) return toHex(f[0], f[1], f[2])
  return toHex(f[0] * f[3] + b[0] * (1 - f[3]), f[1] * f[3] + b[1] * (1 - f[3]), f[2] * f[3] + b[2] * (1 - f[3]))
}

function luminance(hex: string): number {
  const c = parseRgba(hex)!
  const lin = (v: number) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4) }
  return 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2])
}

/** Коэффициент контраста по WCAG (без округления). */
export function contrast(fg: string, bg: string): number {
  const b = composite(bg, '#FFFFFF')
  const f = composite(fg, b)
  const l1 = luminance(f), l2 = luminance(b)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

export function formatRatio(r: number): string { return r.toFixed(2) + ':1' }

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2
  if (mx === mn) return [0, 0, l]
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn)
  let h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h / 6, s, l]
}
function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) return [l * 255, l * 255, l * 255]
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q
  const f = (t: number) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p }
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255]
}

/**
 * Подбирает цвет с тем же тоном/насыщенностью, меняя только светлоту,
 * пока контраст с фоном не достигнет target. Возвращает исходный цвет,
 * если он уже проходит, или ближайшую по светлоте допустимую границу.
 */
export function fixContrast(fg: string, bg: string, target = 4.5): string {
  const base = normalizeHex(bg) || '#FFFFFF'
  const f = parseRgba(fg)
  if (!f) return fg
  if (contrast(fg, base) >= target) return normalizeHex(fg) || fg
  const [h, s, l0] = rgbToHsl(f[0], f[1], f[2])
  // Идём в сторону от фона: тёмный фон — осветляем, светлый — затемняем.
  const bgLum = luminance(composite(base, '#FFFFFF'))
  const dirs = bgLum > 0.35 ? [-1, 1] : [1, -1]
  for (const dir of dirs) {
    for (let i = 1; i <= 100; i++) {
      const l = l0 + dir * i / 100
      if (l < 0 || l > 1) break
      const c = toHex(...hslToRgb(h, s, l))
      if (contrast(c, base) >= target) return c
    }
    // Насыщенный цвет может не дотянуть до цели — пробуем практически чёрный/белый.
    const edge = dir < 0 ? '#000000' : '#FFFFFF'
    if (contrast(edge, base) >= target) return edge
  }
  return contrast('#000000', base) >= contrast('#FFFFFF', base) ? '#000000' : '#FFFFFF'
}
