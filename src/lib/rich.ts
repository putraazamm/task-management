/**
 * Bold / italic / underline for canvas text, stored as data, never as HTML:
 * the plain text stays in `text`, and `marks` say which characters are formatted.
 *   marks: [start, end, flags]  with flags any of "b", "i", "u" (end exclusive)
 * Lists, previews and search keep working on the plain text.
 */

export type Flag = 'b' | 'i' | 'u'
export type Mark = [number, number, string]

export interface Seg {
  text: string
  b: boolean
  i: boolean
  u: boolean
}

const FLAGS: Flag[] = ['b', 'i', 'u']

/** Per-character flags, e.g. ['b', '', 'bi', …] */
function charFlags(len: number, marks: Mark[] | undefined) {
  const out: string[] = Array(len).fill('')
  for (const [s, e, f] of marks ?? []) {
    for (let k = Math.max(0, s); k < Math.min(len, e); k++) {
      for (const flag of f) if (!out[k].includes(flag)) out[k] += flag
    }
  }
  return out.map((f) => FLAGS.filter((x) => f.includes(x)).join(''))
}

function fromCharFlags(flags: string[]): Mark[] {
  const marks: Mark[] = []
  let k = 0
  while (k < flags.length) {
    const f = flags[k]
    let j = k + 1
    while (j < flags.length && flags[j] === f) j++
    if (f) marks.push([k, j, f])
    k = j
  }
  return marks
}

/** The text split into runs that share the same formatting. */
export function segments(text: string, marks: Mark[] | undefined): Seg[] {
  if (!marks?.length) return [{ text, b: false, i: false, u: false }]
  const flags = charFlags(text.length, marks)
  const out: Seg[] = []
  let k = 0
  while (k < text.length) {
    const f = flags[k]
    let j = k + 1
    while (j < text.length && flags[j] === f) j++
    out.push({ text: text.slice(k, j), b: f.includes('b'), i: f.includes('i'), u: f.includes('u') })
    k = j
  }
  return out.length ? out : [{ text: '', b: false, i: false, u: false }]
}

/** Runs back to text + marks. */
export function fromSegments(segs: Seg[]): { text: string; marks: Mark[] } {
  const text = segs.map((s) => s.text).join('')
  const flags: string[] = []
  for (const s of segs) {
    const f = (s.b ? 'b' : '') + (s.i ? 'i' : '') + (s.u ? 'u' : '')
    for (let k = 0; k < s.text.length; k++) flags.push(f)
  }
  return { text, marks: fromCharFlags(flags) }
}

/**
 * Character diff (Myers): for each character of `a`, its index in `b`, or -1 if it was removed.
 * Texts on a canvas are short, so this is cheap.
 */
function keptIndex(a: string, b: string): number[] {
  // The unchanged start and end are matched directly; only the middle is diffed.
  let pre = 0
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++
  let suf = 0
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++
  const mid = diffIndex(a.slice(pre, a.length - suf), b.slice(pre, b.length - suf))
  const map = Array<number>(a.length).fill(-1)
  for (let k = 0; k < pre; k++) map[k] = k
  for (let k = 0; k < mid.length; k++) map[pre + k] = mid[k] >= 0 ? pre + mid[k] : -1
  for (let k = 0; k < suf; k++) map[a.length - 1 - k] = b.length - 1 - k
  return map
}

function diffIndex(a: string, b: string): number[] {
  const n = a.length
  const m = b.length
  const max = n + m
  const v = new Map<number, number>([[1, 0]])
  const trace: Map<number, number>[] = []
  outer: for (let d = 0; d <= max; d++) {
    trace.push(new Map(v))
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && (v.get(k - 1) ?? -1) < (v.get(k + 1) ?? -1)) ? (v.get(k + 1) ?? 0) : (v.get(k - 1) ?? 0) + 1
      let y = x - k
      while (x < n && y < m && a[x] === b[y]) {
        x++
        y++
      }
      v.set(k, x)
      if (x >= n && y >= m) break outer
    }
  }
  // Walk back through the trace to find which characters were kept.
  const map = Array<number>(n).fill(-1)
  let x = n
  let y = m
  for (let d = trace.length - 1; d >= 0 && (x > 0 || y > 0); d--) {
    const vv = trace[d]
    const k = x - y
    const prevK = k === -d || (k !== d && (vv.get(k - 1) ?? -1) < (vv.get(k + 1) ?? -1)) ? k + 1 : k - 1
    const prevX = vv.get(prevK) ?? 0
    const prevY = prevX - prevK
    while (x > prevX && y > prevY) {
      x--
      y--
      map[x] = y
    }
    if (d > 0) {
      x = prevX
      y = prevY
    }
  }
  return map
}

/** Move formatting along when the text changes (typing, list markers, renumbering…). */
export function remapMarks(oldText: string, newText: string, marks: Mark[] | undefined): Mark[] {
  if (!marks?.length || oldText === newText) return marks ?? []
  const map = keptIndex(oldText, newText)
  const oldFlags = charFlags(oldText.length, marks)
  const newFlags: string[] = Array(newText.length).fill('')
  const kept: boolean[] = Array(newText.length).fill(false)
  for (let k = 0; k < oldText.length; k++) {
    if (map[k] >= 0) {
      newFlags[map[k]] = oldFlags[k]
      kept[map[k]] = true
    }
  }
  // Characters typed in the middle of formatted text take on the formatting around them
  // (typing inside a bold word stays bold); list markers and new lines stay plain.
  for (let k = 0; k < newText.length; k++) {
    if (kept[k] || newText[k] === '\n') continue
    const prev = k > 0 && newText[k - 1] !== '\n' ? newFlags[k - 1] : ''
    let next = ''
    for (let j = k + 1; j < newText.length && newText[j] !== '\n'; j++) {
      if (kept[j]) {
        next = newFlags[j]
        break
      }
    }
    newFlags[k] = FLAGS.filter((f) => prev.includes(f) && next.includes(f)).join('')
  }
  return fromCharFlags(newFlags)
}

/** Does every (non-space) character have this flag? */
export function allHave(text: string, marks: Mark[] | undefined, flag: Flag) {
  const flags = charFlags(text.length, marks)
  let any = false
  for (let k = 0; k < text.length; k++) {
    if (/\s/.test(text[k])) continue
    any = true
    if (!flags[k].includes(flag)) return false
  }
  return any
}

/** Bold / italic / underline the whole text, or remove it if it's already all that way. */
export function toggleAll(text: string, marks: Mark[] | undefined, flag: Flag): Mark[] {
  const on = !allHave(text, marks, flag)
  const flags = charFlags(text.length, marks).map((f) => {
    const set = new Set(f)
    if (on) set.add(flag)
    else set.delete(flag)
    return FLAGS.filter((x) => set.has(x)).join('')
  })
  return fromCharFlags(flags)
}

// ---------- fonts ----------

export type FontKind = 'sans' | 'serif' | 'mono'

export const FONT_STACK: Record<FontKind, string> = {
  sans: 'var(--font-sans)',
  serif: '"New York", ui-serif, Georgia, "Times New Roman", serif',
  // Fira Code draws programming ligatures: -> => != == <= >= … as single symbols.
  // The characters stay as typed (copy, search and code all see "->").
  mono: '"Fira Code", ui-monospace, "SF Mono", Menlo, Consolas, monospace',
}

let monoRequested = false
/** Fetch Fira Code the first time something uses the Mono font (nobody else downloads it). */
function loadMono() {
  if (monoRequested || typeof document === 'undefined') return
  monoRequested = true
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = 'https://fonts.googleapis.com/css2?family=Fira+Code:wght@300..700&display=swap'
  document.head.appendChild(link)
}

/** Font CSS for an item (with ligatures turned on for Mono). */
export function fontCss(kind: FontKind | undefined): { fontFamily?: string; fontVariantLigatures?: string; fontFeatureSettings?: string } {
  if (!kind) return {}
  if (kind === 'mono') {
    loadMono()
    return { fontFamily: FONT_STACK.mono, fontVariantLigatures: 'contextual common-ligatures', fontFeatureSettings: '"calt" 1, "liga" 1' }
  }
  return { fontFamily: FONT_STACK[kind] }
}
