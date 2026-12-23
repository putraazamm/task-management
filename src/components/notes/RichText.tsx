import { useEffect, useLayoutEffect, useRef, type CSSProperties, type KeyboardEvent } from 'react'
import clsx from 'clsx'
import { listKey } from '../../lib/lists'
import { fromSegments, remapMarks, segments, type Flag, type Mark, type Seg } from '../../lib/rich'

const segStyle = (s: { b: boolean; i: boolean; u: boolean }): CSSProperties => ({
  fontWeight: s.b ? 'bolder' : undefined,
  fontStyle: s.i ? 'italic' : undefined,
  textDecoration: s.u ? 'underline' : undefined,
})

/** Formatted text for display (React elements only — never HTML from the database). */
export function RichText({ text, marks, className, style, placeholder }: { text: string; marks?: Mark[]; className?: string; style?: CSSProperties; placeholder?: string }) {
  return (
    <p className={clsx('break-words whitespace-pre-wrap', className)} style={style}>
      {text
        ? segments(text, marks).map((s, k) => (s.b || s.i || s.u ? <span key={k} style={segStyle(s)}>{s.text}</span> : s.text))
        : placeholder && <span className="text-ink-3">{placeholder}</span>}
    </p>
  )
}

// ---------- DOM ⇄ text + marks ----------

const TRAIL = 'data-trail'

/** Read the editor's contents back into runs. */
function readSegments(root: Node): Seg[] {
  const out: Seg[] = []
  const walk = (node: Node, f: { b: boolean; i: boolean; u: boolean }, first: { v: boolean }) => {
    node.childNodes.forEach((child) => {
      if (child.nodeType === Node.TEXT_NODE) {
        const t = child.textContent ?? ''
        if (t) out.push({ text: t, ...f })
        first.v = false
        return
      }
      if (!(child instanceof HTMLElement)) return
      if (child.tagName === 'BR') {
        if (!child.hasAttribute(TRAIL)) out.push({ text: '\n', b: false, i: false, u: false })
        return
      }
      const st = child.style
      const next = {
        b: f.b || /^(B|STRONG)$/.test(child.tagName) || st.fontWeight === 'bolder' || st.fontWeight === 'bold' || Number(st.fontWeight) >= 600,
        i: f.i || /^(I|EM)$/.test(child.tagName) || st.fontStyle === 'italic',
        u: f.u || child.tagName === 'U' || st.textDecoration.includes('underline') || st.textDecorationLine?.includes('underline'),
      }
      // A block the browser added (e.g. after dictation) starts a new line.
      if (/^(DIV|P)$/.test(child.tagName) && !first.v) out.push({ text: '\n', b: false, i: false, u: false })
      walk(child, next, first)
    })
  }
  walk(root, { b: false, i: false, u: false }, { v: true })
  return out
}

function textLength(node: Node): number {
  return fromSegments(readSegments(node)).text.length
}

/** Caret / selection as plain-text offsets. */
function getSel(root: HTMLElement): [number, number] | null {
  const sel = getSelection()
  if (!sel || !sel.rangeCount) return null
  const r = sel.getRangeAt(0)
  if (!root.contains(r.startContainer)) return null
  const at = (container: Node, offset: number) => {
    const pre = document.createRange()
    pre.selectNodeContents(root)
    pre.setEnd(container, offset)
    const wrap = document.createElement('div')
    wrap.appendChild(pre.cloneContents())
    return textLength(wrap)
  }
  return [at(r.startContainer, r.startOffset), at(r.endContainer, r.endOffset)]
}

/** Put the caret (or a selection) at plain-text offsets. */
function setSel(root: HTMLElement, start: number, end = start) {
  const find = (target: number): [Node, number] => {
    let count = 0
    let found: [Node, number] | null = null
    const walk = (node: Node): boolean => {
      for (const child of Array.from(node.childNodes)) {
        if (child.nodeType === Node.TEXT_NODE) {
          const len = child.textContent?.length ?? 0
          if (target <= count + len) {
            found = [child, target - count]
            return true
          }
          count += len
        } else if (child instanceof HTMLElement && child.tagName === 'BR') {
          if (child.hasAttribute(TRAIL)) continue
          if (target === count) {
            found = [node, Array.from(node.childNodes).indexOf(child)]
            return true
          }
          count += 1
          if (target === count) {
            found = [node, Array.from(node.childNodes).indexOf(child) + 1]
            return true
          }
        } else if (walk(child)) return true
      }
      return false
    }
    walk(root)
    return found ?? [root, root.childNodes.length - (root.lastChild instanceof HTMLElement && root.lastChild.hasAttribute(TRAIL) ? 1 : 0)]
  }
  const sel = getSelection()
  if (!sel) return
  const r = document.createRange()
  const [sn, so] = find(start)
  const [en, eo] = find(end)
  r.setStart(sn, so)
  r.setEnd(en, eo)
  sel.removeAllRanges()
  sel.addRange(r)
}

/** Draw text + marks into the editor (plain DOM; text set via textContent, so nothing is ever parsed as HTML). */
function paint(root: HTMLElement, text: string, marks: Mark[] | undefined) {
  root.replaceChildren()
  for (const s of segments(text, marks)) {
    if (!s.text) continue
    if (s.b || s.i || s.u) {
      const span = document.createElement('span')
      Object.assign(span.style, segStyle(s))
      span.textContent = s.text
      root.appendChild(span)
    } else root.appendChild(document.createTextNode(s.text))
  }
  // An empty last line needs something to hold the caret.
  if (!text || text.endsWith('\n')) {
    const br = document.createElement('br')
    br.setAttribute(TRAIL, '')
    root.appendChild(br)
  }
}

const FLAG_KEY: Record<string, Flag> = { b: 'b', i: 'i', u: 'u' }

/**
 * Editable formatted text (canvas text boxes, sticky notes, shape labels).
 * ⌘B / ⌘I / ⌘U format the selection (or what you type next); lists work as in lib/lists.ts.
 */
export function RichEdit({
  text,
  marks,
  onChange,
  onEnd,
  className,
  style,
}: {
  text: string
  marks?: Mark[]
  onChange: (text: string, marks: Mark[]) => void
  onEnd: () => void
  className?: string
  style?: CSSProperties
}) {
  const ref = useRef<HTMLDivElement>(null)
  const model = useRef({ text, marks: marks ?? [] })
  /** ⌘B with nothing selected: the formatting for what's typed next */
  const pending = useRef<string | null>(null)

  useLayoutEffect(() => {
    const el = ref.current!
    paint(el, text, marks)
    el.focus({ preventScroll: true })
    setSel(el, text.length)
    // only when editing starts; while typing the DOM is the source of truth
  }, [])

  const commit = (t: string, m: Mark[], caret?: [number, number]) => {
    model.current = { text: t, marks: m }
    const el = ref.current!
    paint(el, t, m)
    if (caret) setSel(el, caret[0], caret[1])
    onChange(t, m)
  }

  /** Replace [s, e) with `insert` carrying `flags`. */
  const splice = (s: number, e: number, insert: string, flags = '') => {
    const { text: t, marks: m } = model.current
    const next = t.slice(0, s) + insert + t.slice(e)
    let nm = remapMarks(t, next, m).filter(([a, b]) => b > a)
    // the inserted text gets exactly these flags
    const fl = flags
    const cleared = nm.flatMap(([a, b, f]): Mark[] => {
      const end = s + insert.length
      if (b <= s || a >= end) return [[a, b, f]]
      const parts: Mark[] = []
      if (a < s) parts.push([a, s, f])
      if (b > end) parts.push([end, b, f])
      return parts
    })
    nm = fl && insert ? [...cleared, [s, s + insert.length, fl]] : cleared
    commit(next, normalize(next, nm), [s + insert.length, s + insert.length])
  }

  // Typing right after ⌘B/I/U with nothing selected: use the chosen formatting.
  useEffect(() => {
    const el = ref.current!
    const before = (e: InputEvent) => {
      if (e.inputType !== 'insertText' || pending.current === null || !e.data) return
      const sel = getSel(el)
      if (!sel) return
      e.preventDefault()
      const flags = pending.current
      splice(sel[0], sel[1], e.data, flags)
    }
    el.addEventListener('beforeinput', before)
    return () => el.removeEventListener('beforeinput', before)
  }, [])

  const onInput = () => {
    const el = ref.current!
    const { text: t, marks: m } = fromSegments(readSegments(el))
    model.current = { text: t, marks: m }
    if (t.endsWith('\n') && !(el.lastChild instanceof HTMLElement && el.lastChild.hasAttribute(TRAIL))) {
      const sel = getSel(el)
      paint(el, t, m)
      if (sel) setSel(el, sel[0], sel[1])
    }
    onChange(t, m)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    e.stopPropagation()
    const el = ref.current!
    const mod = e.metaKey || e.ctrlKey
    if (e.key === 'Escape') {
      e.preventDefault()
      el.blur()
      return
    }
    const sel = getSel(el)
    if (!sel) return
    const [s, end] = sel
    const { text: t, marks: m } = model.current

    const flag = mod && !e.altKey && !e.shiftKey ? FLAG_KEY[e.key.toLowerCase()] : undefined
    if (flag) {
      e.preventDefault()
      if (s === end) {
        // Nothing selected: format what's typed next (from the current formatting at the caret).
        const cur = pending.current ?? flagsAt(t, m, s)
        pending.current = cur.includes(flag) ? cur.replace(flag, '') : cur + flag
        return
      }
      const all = hasAll(t, m, s, end, flag)
      const nm = setFlag(t, m, s, end, flag, !all)
      commit(t, nm, [s, end])
      return
    }
    if (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End') pending.current = null

    if (e.nativeEvent.isComposing || mod || e.altKey) return
    if (e.key === ' ' || e.key === 'Enter' || e.key === 'Backspace' || e.key === 'Tab') {
      const edit = listKey(e.key, e.shiftKey, t, s, end)
      if (edit) {
        e.preventDefault()
        commit(edit.value, normalize(edit.value, remapMarks(t, edit.value, m)), [edit.caret, edit.caret])
        return
      }
      if (e.key === 'Enter') {
        // New lines are plain "\n" characters (no browser-made blocks).
        e.preventDefault()
        splice(s, end, '\n')
        return
      }
      if (e.key === 'Tab') e.preventDefault()
    }
  }

  return (
    <div
      ref={ref}
      role="textbox"
      aria-multiline="true"
      contentEditable
      suppressContentEditableWarning
      spellCheck
      onInput={onInput}
      onKeyDown={onKeyDown}
      onBlur={onEnd}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseUp={() => (pending.current = null)}
      onPaste={(e) => {
        // Paste as plain text; formatting from other apps isn't carried over.
        e.preventDefault()
        const sel = getSel(ref.current!)
        if (!sel) return
        splice(sel[0], sel[1], e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n'))
      }}
      className={clsx('block w-full cursor-text break-words whitespace-pre-wrap outline-none', className)}
      style={style}
    />
  )
}

// ---------- mark helpers ----------

function flagsAt(text: string, marks: Mark[], pos: number) {
  // The formatting of the character just before the caret (what typing would continue).
  const k = pos - 1
  if (k < 0 || text[k] === '\n') return ''
  return marks.filter(([a, b]) => k >= a && k < b).map(([, , f]) => f).join('')
}

function hasAll(text: string, marks: Mark[], s: number, e: number, flag: Flag) {
  for (let k = s; k < e; k++) {
    if (/\s/.test(text[k])) continue
    if (!marks.some(([a, b, f]) => k >= a && k < b && f.includes(flag))) return false
  }
  return true
}

function setFlag(text: string, marks: Mark[], s: number, e: number, flag: Flag, on: boolean): Mark[] {
  const per: string[] = Array(text.length).fill('')
  for (const [a, b, f] of marks) for (let k = Math.max(0, a); k < Math.min(text.length, b); k++) per[k] += f
  for (let k = s; k < e; k++) {
    const set = new Set(per[k])
    if (on) set.add(flag)
    else set.delete(flag)
    per[k] = [...set].join('')
  }
  return normalize(text, per.map((f, k) => [k, k + 1, f] as Mark))
}

/** Merge into the fewest non-overlapping marks. */
function normalize(text: string, marks: Mark[]): Mark[] {
  const per: string[] = Array(text.length).fill('')
  for (const [a, b, f] of marks) for (let k = Math.max(0, a); k < Math.min(text.length, b); k++) for (const c of f) if (!per[k].includes(c)) per[k] += c
  const order = (f: string) => ['b', 'i', 'u'].filter((x) => f.includes(x)).join('')
  const out: Mark[] = []
  let k = 0
  while (k < per.length) {
    const f = order(per[k])
    let j = k + 1
    while (j < per.length && order(per[j]) === f) j++
    if (f) out.push([k, j, f])
    k = j
  }
  return out
}
