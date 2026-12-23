/**
 * Lists while typing, like Apple Notes:
 *  "* " → "• "   "- " stays a dash list   "1. " starts numbering
 *  Return continues the list; Return on an empty item, or Backspace right after a marker, ends it.
 *  Tab / Shift+Tab indent and outdent list lines.
 * Works on plain text (textareas), so lists are just characters and survive anywhere.
 */

export interface Edit {
  value: string
  /** Caret position afterwards */
  caret: number
}

const MARKER = /^(\s*)(•|-|(\d+)\.) /
const INDENT = '    '

function lineAt(value: string, pos: number) {
  const start = value.lastIndexOf('\n', pos - 1) + 1
  const endIdx = value.indexOf('\n', pos)
  const end = endIdx === -1 ? value.length : endIdx
  return { start, end, text: value.slice(start, end) }
}

/** Renumber the run of numbered lines (same indent) that contains `pos`, starting from its first number. */
function renumber(value: string, pos: number): string {
  const lines = value.split('\n')
  let idx = value.slice(0, pos).split('\n').length - 1
  const m = MARKER.exec(lines[idx] ?? '')
  if (!m || !m[3]) return value
  const indent = m[1]
  const same = (l: string) => {
    const x = MARKER.exec(l)
    return !!x && !!x[3] && x[1] === indent
  }
  while (idx > 0 && same(lines[idx - 1])) idx--
  let n = Number(MARKER.exec(lines[idx])![3])
  for (let i = idx; i < lines.length && same(lines[i]); i++) {
    lines[i] = lines[i].replace(MARKER, `${indent}${n++}. `)
  }
  return lines.join('\n')
}

/**
 * Handle a key in a text box. Returns the new text and caret, or null to let the key do its normal thing.
 * Only acts when nothing is selected (a plain caret).
 */
export function listKey(key: string, shift: boolean, value: string, selStart: number, selEnd: number): Edit | null {
  if (selStart !== selEnd) return null
  const pos = selStart
  const line = lineAt(value, pos)
  const before = value.slice(line.start, pos)
  const m = MARKER.exec(line.text)

  // "* " → "• "
  if (key === ' ' && /^\s*\*$/.test(before)) {
    const indent = before.slice(0, -1)
    const v = value.slice(0, line.start) + indent + '• ' + value.slice(pos)
    return { value: v, caret: line.start + indent.length + 2 }
  }

  if (!m) return null
  const markerEnd = line.start + m[0].length

  if (key === 'Enter' && !shift) {
    // Caret inside the marker itself: leave it alone.
    if (pos < markerEnd) return null
    // Empty item: end the list (remove the marker, keep the line).
    if (line.text.slice(m[0].length).trim() === '' && pos === line.end) {
      const v = value.slice(0, line.start) + value.slice(markerEnd)
      return { value: v, caret: line.start }
    }
    const next = m[3] ? `${Number(m[3]) + 1}. ` : `${m[2]} `
    const insert = '\n' + m[1] + next
    let v = value.slice(0, pos) + insert + value.slice(pos)
    const caret = pos + insert.length
    if (m[3]) v = renumber(v, caret)
    return { value: v, caret }
  }

  if (key === 'Backspace' && pos === markerEnd) {
    // Right after the marker: remove it (outdent first if indented).
    if (m[1].length) {
      const cut = Math.min(INDENT.length, m[1].length)
      const v = value.slice(0, line.start) + value.slice(line.start + cut)
      return { value: m[3] ? renumber(v, pos - cut) : v, caret: pos - cut }
    }
    const v = value.slice(0, line.start) + value.slice(markerEnd)
    return { value: m[3] ? renumberBelow(v, line.start) : v, caret: line.start }
  }

  if (key === 'Tab') {
    if (shift) {
      if (!m[1].length) return null
      const cut = Math.min(INDENT.length, m[1].length)
      const v = value.slice(0, line.start) + value.slice(line.start + cut)
      return { value: v, caret: Math.max(line.start, pos - cut) }
    }
    // Indented numbered items start again at 1.
    let rest = value.slice(line.start)
    if (m[3]) rest = rest.replace(MARKER, `${m[1]}1. `)
    const v = value.slice(0, line.start) + INDENT + rest
    const shiftBy = INDENT.length + (m[3] ? `1. `.length - `${m[3]}. `.length : 0)
    return { value: v, caret: pos + shiftBy }
  }

  return null
}

/** After removing a numbered line's marker, renumber the items that followed it. */
function renumberBelow(value: string, lineStart: number) {
  const nextLine = value.indexOf('\n', lineStart)
  if (nextLine === -1) return value
  const after = nextLine + 1
  const m = MARKER.exec(value.slice(after, value.indexOf('\n', after) === -1 ? undefined : value.indexOf('\n', after)))
  if (!m || !m[3]) return value
  // The run below starts again from 1.
  const restart = value.slice(0, after) + value.slice(after).replace(MARKER, `${m[1]}1. `)
  return renumber(restart, after)
}

export type ListStyle = 'bullet' | 'number' | 'dash' | 'none'

/** Which list style every non-empty line already has ('none' if mixed or plain). */
export function listStyleOf(text: string): ListStyle {
  const lines = text.split('\n').filter((l) => l.trim())
  if (!lines.length) return 'none'
  if (lines.every((l) => /^\s*• /.test(l))) return 'bullet'
  if (lines.every((l) => /^\s*\d+\. /.test(l))) return 'number'
  if (lines.every((l) => /^\s*- /.test(l))) return 'dash'
  return 'none'
}

/** Turn every non-empty line into a list item of this style, or remove list markers ('none'). */
export function setListStyle(text: string, style: ListStyle): string {
  let n = 1
  return text
    .split('\n')
    .map((l) => {
      const m = MARKER.exec(l)
      const indent = m ? m[1] : (/^\s*/.exec(l)?.[0] ?? '')
      const body = m ? l.slice(m[0].length) : l.slice(indent.length)
      if (!l.trim() || style === 'none') return m ? indent + body : l
      const marker = style === 'bullet' ? '• ' : style === 'dash' ? '- ' : `${n++}. `
      return indent + marker + body
    })
    .join('\n')
}
