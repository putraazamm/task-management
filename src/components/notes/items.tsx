import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import clsx from 'clsx'
import { getStroke } from 'perfect-freehand'
import { imageUrl, type CellStyle, type InkColor, type ItemData, type NoteItem, type StickyColor, type TextSize } from '../../lib/notes'

// ---------- palette ----------

export const INK: Record<InkColor, string> = {
  ink: 'var(--ink)',
  blue: '#0a7cff',
  red: '#ff3b30',
  green: '#28b04b',
  orange: '#ff9500',
  purple: '#af52de',
}
export const INK_ORDER: InkColor[] = ['ink', 'blue', 'red', 'green', 'orange', 'purple']

export const STICKY: Record<StickyColor, string> = {
  yellow: '#fff1a6',
  pink: '#ffd3e3',
  green: '#cff3cb',
  blue: '#cfe6ff',
  purple: '#e6d9ff',
  orange: '#ffdcb8',
}
export const STICKY_ORDER: StickyColor[] = ['yellow', 'pink', 'green', 'blue', 'purple', 'orange']

export const TEXT_PX: Record<TextSize, number> = { s: 14, m: 18, l: 28, xl: 44 }

export const inkOf = (d: ItemData) => INK[(d.color as InkColor) ?? 'ink'] ?? INK.ink
const textOf = (d: ItemData, fallback: string) => (d.textColor ? INK[d.textColor] : fallback)

/** A cell range in a table, corners in any order */
export interface CellRange {
  a: [number, number]
  b: [number, number]
}
export const inRange = (r: number, c: number, x?: CellRange | null) =>
  !!x && r >= Math.min(x.a[0], x.b[0]) && r <= Math.max(x.a[0], x.b[0]) && c >= Math.min(x.a[1], x.b[1]) && c <= Math.max(x.a[1], x.b[1])
/** Every "row,col" key in a range */
export function rangeKeys(x: CellRange) {
  const keys: string[] = []
  for (let r = Math.min(x.a[0], x.b[0]); r <= Math.max(x.a[0], x.b[0]); r++)
    for (let c = Math.min(x.a[1], x.b[1]); c <= Math.max(x.a[1], x.b[1]); c++) keys.push(`${r},${c}`)
  return keys
}
export const stickyOf = (d: ItemData) => STICKY[(d.color as StickyColor) ?? 'yellow'] ?? STICKY.yellow

// ---------- pen ----------

/** perfect-freehand outline → SVG path (smooth quadratic curves). */
export function strokePath(points: [number, number, number][], size: number) {
  const hasPressure = points.some((p) => p[2] !== 0.5)
  const outline = getStroke(points, { size, thinning: 0.55, smoothing: 0.5, streamline: 0.45, simulatePressure: !hasPressure, last: true })
  if (!outline.length) return ''
  const d = outline.reduce(
    (acc, [x0, y0], i, arr) => {
      const [x1, y1] = arr[(i + 1) % arr.length]
      acc.push(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2)
      return acc
    },
    ['M', ...outline[0], 'Q'] as (string | number)[],
  )
  d.push('Z')
  return d.map((v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v)).join(' ')
}

// ---------- arrows ----------

export const ARROW_PAD = 14

/** The box an arrow occupies (its x,y is the start point; dx,dy the end). */
export function arrowBox(i: NoteItem) {
  const dx = i.data.dx ?? 0
  const dy = i.data.dy ?? 0
  return { x: i.x + Math.min(0, dx), y: i.y + Math.min(0, dy), w: Math.abs(dx), h: Math.abs(dy) }
}

/** Bounding box of any item in canvas units. */
export function boxOf(i: NoteItem) {
  return i.kind === 'arrow' ? arrowBox(i) : { x: i.x, y: i.y, w: i.w, h: i.h }
}

// ---------- the item itself ----------

export interface ItemViewProps {
  item: NoteItem
  editing: boolean
  readOnly: boolean
  /** Editing a table: which cell */
  cell: [number, number] | null
  /** Cells highlighted for colouring */
  range?: CellRange | null
  onCell: (cell: [number, number] | null) => void
  onText: (text: string) => void
  onRows: (rows: string[][]) => void
  /** Text and tables grow with their content */
  onMeasure: (h: number) => void
  onEndEdit: () => void
}

export function ItemView(p: ItemViewProps) {
  const { item } = p
  switch (item.kind) {
    case 'text':
      return <TextItem {...p} />
    case 'sticky':
      return <StickyItem {...p} />
    case 'image':
      return <ImageItem item={item} />
    case 'pen':
      return <PenItem item={item} />
    case 'shape':
      return <ShapeItem {...p} />
    case 'arrow':
      return <ArrowItem item={item} />
    case 'table':
      return <TableItem {...p} />
  }
}

/** Grows a textarea / block with its content and reports the height. */
function useMeasure(onMeasure: (h: number) => void, deps: unknown[]) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => onMeasure(el.offsetHeight))
    ro.observe(el)
    return () => ro.disconnect()
    // eslint-free: re-observe when what's measured changes
  }, deps)
  return ref
}

function EditArea({
  value,
  onChange,
  onEnd,
  className,
  style,
}: {
  value: string
  onChange: (v: string) => void
  onEnd: () => void
  className?: string
  style?: React.CSSProperties
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.focus({ preventScroll: true })
    el.setSelectionRange(el.value.length, el.value.length)
  }, [])
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = '0px'
    el.style.height = `${el.scrollHeight}px`
  }, [value])
  return (
    <textarea
      ref={ref}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onEnd}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape') {
          e.preventDefault()
          ref.current?.blur()
        }
      }}
      onPointerDown={(e) => e.stopPropagation()}
      spellCheck
      className={clsx('block w-full resize-none overflow-hidden bg-transparent outline-none', className)}
      style={style}
    />
  )
}

function TextItem({ item, editing, onText, onMeasure, onEndEdit }: ItemViewProps) {
  const size = TEXT_PX[item.data.size ?? 'm']
  const style = { fontSize: size, lineHeight: 1.3, color: inkOf(item.data), fontWeight: size >= 28 ? 650 : 450, letterSpacing: size >= 28 ? '-0.02em' : undefined }
  const ref = useMeasure(onMeasure, [item.data.text, item.data.size, item.w, editing])
  return (
    <div ref={ref} className="px-1 py-0.5">
      {editing ? (
        <EditArea value={item.data.text ?? ''} onChange={onText} onEnd={onEndEdit} style={style} className="placeholder:text-ink-3" />
      ) : (
        <p className="break-words whitespace-pre-wrap" style={style}>
          {item.data.text || <span className="text-ink-3">Text</span>}
        </p>
      )}
    </div>
  )
}

function StickyItem({ item, editing, onText, onEndEdit }: ItemViewProps) {
  const style = { fontSize: 17, lineHeight: 1.35, color: textOf(item.data, '#1d1d1f') }
  return (
    <div
      className="size-full overflow-hidden rounded-[6px] p-4 shadow-[0_1px_2px_rgba(0,0,0,0.12),0_6px_16px_rgba(0,0,0,0.10)]"
      style={{ background: stickyOf(item.data) }}
    >
      {editing ? (
        <EditArea value={item.data.text ?? ''} onChange={onText} onEnd={onEndEdit} style={style} />
      ) : (
        <p className="break-words whitespace-pre-wrap" style={style}>
          {item.data.text}
        </p>
      )}
    </div>
  )
}

function ImageItem({ item }: { item: NoteItem }) {
  const [src, setSrc] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!item.data.path) return
    let alive = true
    imageUrl(item.data.path).then(
      (u) => alive && setSrc(u),
      () => alive && setFailed(true),
    )
    return () => {
      alive = false
    }
  }, [item.data.path])
  return (
    <div className="size-full overflow-hidden rounded-[10px] bg-control shadow-[0_0_0_0.5px_var(--line),0_4px_14px_rgba(0,0,0,0.10)]">
      {src ? (
        <img src={src} alt="" draggable={false} className="size-full object-cover select-none" />
      ) : (
        <div className={clsx('grid size-full place-items-center text-[13px] text-ink-3', !failed && 'animate-pulse')}>{failed ? 'Image unavailable' : ''}</div>
      )}
    </div>
  )
}

function PenItem({ item }: { item: NoteItem }) {
  const d = strokePath(item.data.points ?? [], item.data.stroke ?? 4)
  return (
    <svg className="pointer-events-none absolute inset-0 overflow-visible" width={item.w} height={item.h} aria-hidden>
      <path d={d} fill={inkOf(item.data)} />
    </svg>
  )
}

function ShapeItem({ item, editing, onText, onEndEdit }: ItemViewProps) {
  const color = inkOf(item.data)
  const fc = item.data.fillColor
  const fill = fc === 'none' ? 'transparent' : fc ? STICKY[fc] : item.data.fill ? `color-mix(in srgb, ${color} 14%, transparent)` : 'transparent'
  const sw = 2.5
  const w = Math.max(item.w, 1)
  const h = Math.max(item.h, 1)
  // On a pastel fill, default to dark words so they stay readable in dark mode too.
  const style = { fontSize: 16, lineHeight: 1.3, color: textOf(item.data, fc && fc !== 'none' ? '#1d1d1f' : 'var(--ink)') }
  return (
    <div className="relative size-full">
      <svg className="absolute inset-0 overflow-visible" width={w} height={h} aria-hidden>
        {item.data.shape === 'ellipse' ? (
          <ellipse cx={w / 2} cy={h / 2} rx={w / 2 - sw / 2} ry={h / 2 - sw / 2} fill={fill} stroke={color} strokeWidth={sw} />
        ) : item.data.shape === 'diamond' ? (
          <polygon points={`${w / 2},${sw} ${w - sw},${h / 2} ${w / 2},${h - sw} ${sw},${h / 2}`} fill={fill} stroke={color} strokeWidth={sw} strokeLinejoin="round" />
        ) : (
          <rect x={sw / 2} y={sw / 2} width={w - sw} height={h - sw} rx={12} fill={fill} stroke={color} strokeWidth={sw} />
        )}
      </svg>
      <div className="absolute inset-0 grid place-items-center p-3 text-center">
        {editing ? (
          <EditArea value={item.data.text ?? ''} onChange={onText} onEnd={onEndEdit} style={style} className="text-center" />
        ) : (
          <p className="break-words whitespace-pre-wrap" style={style}>
            {item.data.text}
          </p>
        )}
      </div>
    </div>
  )
}

function ArrowItem({ item }: { item: NoteItem }) {
  const dx = item.data.dx ?? 0
  const dy = item.data.dy ?? 0
  const ox = -Math.min(0, dx) + ARROW_PAD
  const oy = -Math.min(0, dy) + ARROW_PAD
  const x1 = ox
  const y1 = oy
  const x2 = ox + dx
  const y2 = oy + dy
  const color = inkOf(item.data)
  const angle = Math.atan2(y2 - y1, x2 - x1)
  const head = (a: number) => `${x2 - Math.cos(angle + a) * 14},${y2 - Math.sin(angle + a) * 14}`
  return (
    <svg className="pointer-events-none absolute overflow-visible" style={{ left: -ARROW_PAD, top: -ARROW_PAD }} width={Math.abs(dx) + ARROW_PAD * 2} height={Math.abs(dy) + ARROW_PAD * 2} aria-hidden>
      {/* wide invisible line: easy to grab */}
      <line data-item-id={item.id} x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth={18} strokeLinecap="round" style={{ pointerEvents: 'stroke' }} />
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={2.5} strokeLinecap="round" />
      <polyline points={`${head(0.45)} ${x2},${y2} ${head(-0.45)}`} fill="none" stroke={color} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function cellLook(st: CellStyle | undefined, header: boolean): React.CSSProperties {
  const out: React.CSSProperties = {}
  if (st?.fill) {
    out.background = STICKY[st.fill]
    out.color = '#1d1d1f'
  } else if (header) out.background = 'color-mix(in srgb, var(--ink) 4%, transparent)'
  if (st?.text) out.color = INK[st.text]
  if (st?.border) out.boxShadow = `inset 0 0 0 1.5px ${INK[st.border]}`
  return out
}

function TableItem({ item, editing, readOnly, cell, range, onCell, onRows, onMeasure }: ItemViewProps) {
  const rows = item.data.rows ?? [['']]
  const cols = rows[0]?.length ?? 1
  const styles = item.data.cells ?? {}
  const ref = useMeasure(onMeasure, [JSON.stringify(rows), item.w, cell?.join()])

  const setCell = (r: number, c: number, v: string) => onRows(rows.map((row, ri) => (ri === r ? row.map((x, ci) => (ci === c ? v : x)) : row)))

  const move = (e: KeyboardEvent, r: number, c: number) => {
    e.stopPropagation()
    if (e.key === 'Tab') {
      e.preventDefault()
      let i = r * cols + c + (e.shiftKey ? -1 : 1)
      i = Math.max(0, Math.min(rows.length * cols - 1, i))
      onCell([Math.floor(i / cols), i % cols])
    } else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      if (r + 1 < rows.length) onCell([r + 1, c])
      else onCell(null)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      onCell(null)
    }
  }

  return (
    <div ref={ref} className="overflow-hidden rounded-[10px] bg-[var(--card)] shadow-[0_0_0_1px_var(--line),0_4px_14px_rgba(0,0,0,0.06)]">
      <div className="grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {rows.map((row, r) =>
          row.map((v, c) => {
            const active = editing && cell?.[0] === r && cell?.[1] === c
            const picked = !active && inRange(r, c, range)
            const look = cellLook(styles[`${r},${c}`], r === 0)
            return (
              <div
                key={`${r}-${c}`}
                data-cell={`${r},${c}`}
                onDoubleClick={(e) => {
                  if (readOnly) return
                  e.stopPropagation()
                  onCell([r, c])
                }}
                onPointerDown={(e) => {
                  // Already editing this table: a single click moves to that cell.
                  if (!editing || readOnly || active) return
                  e.stopPropagation()
                  // Keep the browser from moving focus to the page; the new cell's box takes it.
                  e.preventDefault()
                  onCell([r, c])
                }}
                className={clsx(
                  'relative min-h-9 border-[var(--line)] px-2.5 py-2 text-[14px] leading-snug',
                  c > 0 && 'border-l',
                  r > 0 && 'border-t',
                  r === 0 && 'font-semibold',
                )}
                style={active ? { ...look, boxShadow: 'inset 0 0 0 2px var(--accent)' } : look}
              >
                {picked && <span aria-hidden className="pointer-events-none absolute inset-0 bg-accent/15 shadow-[inset_0_0_0_1.5px_var(--accent)]" />}
                {active ? (
                  <textarea
                    autoFocus
                    rows={1}
                    value={v}
                    onChange={(e) => setCell(r, c, e.target.value)}
                    onKeyDown={(e) => move(e, r, c)}
                    onPointerDown={(e) => e.stopPropagation()}
                    onInput={(e) => {
                      const el = e.currentTarget
                      el.style.height = '0px'
                      el.style.height = `${el.scrollHeight}px`
                    }}
                    className="block w-full resize-none overflow-hidden bg-transparent outline-none"
                  />
                ) : (
                  <span className="block break-words whitespace-pre-wrap">{v || ' '}</span>
                )}
              </div>
            )
          }),
        )}
      </div>
    </div>
  )
}

// ---------- thumbnails ----------

/** A small drawing of a canvas for the Notes page. */
export function NotePreview({ items }: { items: NoteItem[] }) {
  if (!items.length) return null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const i of items) {
    const b = boxOf(i)
    minX = Math.min(minX, b.x)
    minY = Math.min(minY, b.y)
    maxX = Math.max(maxX, b.x + Math.max(b.w, 1))
    maxY = Math.max(maxY, b.y + Math.max(b.h, 1))
  }
  const pad = 24
  const vb = `${minX - pad} ${minY - pad} ${maxX - minX + pad * 2} ${maxY - minY + pad * 2}`
  return (
    <svg viewBox={vb} preserveAspectRatio="xMidYMid meet" className="size-full" aria-hidden>
      {items.map((i) => {
        switch (i.kind) {
          case 'sticky':
            return <rect key={i.id} x={i.x} y={i.y} width={i.w} height={i.h} rx={6} fill={stickyOf(i.data)} />
          case 'text': {
            const size = TEXT_PX[i.data.size ?? 'm']
            const lines = Math.max(1, Math.min(4, Math.round(i.h / (size * 1.3))))
            return (
              <g key={i.id}>
                {Array.from({ length: lines }, (_, k) => (
                  <rect key={k} x={i.x} y={i.y + k * size * 1.3 + size * 0.2} width={i.w * (k === lines - 1 && lines > 1 ? 0.6 : 0.9)} height={size * 0.7} rx={size * 0.3} fill={inkOf(i.data)} opacity={0.35} />
                ))}
              </g>
            )
          }
          case 'image':
            return <rect key={i.id} x={i.x} y={i.y} width={i.w} height={i.h} rx={10} fill="var(--ink-3)" opacity={0.35} />
          case 'pen':
            return <path key={i.id} transform={`translate(${i.x} ${i.y})`} d={strokePath(i.data.points ?? [], i.data.stroke ?? 4)} fill={inkOf(i.data)} />
          case 'shape':
            return i.data.shape === 'ellipse' ? (
              <ellipse key={i.id} cx={i.x + i.w / 2} cy={i.y + i.h / 2} rx={i.w / 2} ry={i.h / 2} fill="none" stroke={inkOf(i.data)} strokeWidth={3} />
            ) : (
              <rect key={i.id} x={i.x} y={i.y} width={i.w} height={i.h} rx={12} fill="none" stroke={inkOf(i.data)} strokeWidth={3} />
            )
          case 'arrow':
            return <line key={i.id} x1={i.x} y1={i.y} x2={i.x + (i.data.dx ?? 0)} y2={i.y + (i.data.dy ?? 0)} stroke={inkOf(i.data)} strokeWidth={3} strokeLinecap="round" />
          case 'table':
            return <rect key={i.id} x={i.x} y={i.y} width={i.w} height={i.h} rx={10} fill="var(--card)" stroke="var(--ink-3)" strokeWidth={2} />
        }
      })}
    </svg>
  )
}
