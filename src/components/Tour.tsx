import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'motion/react'
import clsx from 'clsx'

export interface TourStep {
  id: string
  /** CSS selectors tried in order; the first one on screen is pointed at. None → a centred card. */
  target?: string[]
  title: string
  body: string
  /** Which screen the step is on (e.g. 'settings'); the tour asks for it to be opened first */
  place?: string
}

/** Time for a screen (e.g. the Settings sheet) to slide in before measuring */
const PLACE_SETTLE_MS = 600

interface Box {
  x: number
  y: number
  w: number
  h: number
}

const PAD = 6
const MARGIN = 16
/** Room between the card and what it points at, for the arrow */
const GAP = 64

/** First matching element that is actually on screen. */
function findTarget(selectors: string[] | undefined) {
  if (!selectors) return null
  for (const sel of selectors) {
    for (const el of document.querySelectorAll<HTMLElement>(sel)) {
      const r = el.getBoundingClientRect()
      if (r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight) return el
    }
  }
  return null
}

const boxOf = (el: HTMLElement): Box => {
  const r = el.getBoundingClientRect()
  return { x: r.left - PAD, y: r.top - PAD, w: r.width + PAD * 2, h: r.height + PAD * 2 }
}

type Side = 'below' | 'above' | 'right' | 'left' | 'center'

/**
 * A target too tall to point at from any side (a long list on a phone) is cut down to its top
 * part, so the card and arrow fit underneath instead of covering it.
 */
function fitBox(t: Box | null, cw: number, ch: number): Box | null {
  if (!t) return null
  const vw = innerWidth
  const vh = innerHeight
  const sideways = t.x + t.w + GAP + cw < vw - MARGIN || t.x - GAP - cw > MARGIN
  const vertical = t.y + t.h + GAP + ch < vh - MARGIN || t.y - GAP - ch > MARGIN
  if (sideways || vertical) return t
  const top = Math.max(MARGIN, t.y)
  const h = vh - MARGIN - GAP - ch - top
  return h >= 80 ? { ...t, y: top, h } : t
}

/** Where the card goes, and the arrow from the card's edge to the target. */
function layout(t: Box | null, cw: number, ch: number) {
  const vw = innerWidth
  const vh = innerHeight
  const clampX = (x: number) => Math.max(MARGIN, Math.min(vw - cw - MARGIN, x))
  const clampY = (y: number) => Math.max(MARGIN, Math.min(vh - ch - MARGIN, y))
  const center = { side: 'center' as Side, x: (vw - cw) / 2, y: (vh - ch) / 2, arrow: null }
  if (!t) return center

  const cx = t.x + t.w / 2
  const cy = t.y + t.h / 2
  // Nudge the card toward the middle of the screen so the arrow bends nicely.
  const nudge = cx < vw / 2 ? 56 : -56
  const fits: Record<Exclude<Side, 'center'>, boolean> = {
    below: t.y + t.h + GAP + ch < vh - MARGIN,
    above: t.y - GAP - ch > MARGIN,
    right: t.x + t.w + GAP + cw < vw - MARGIN,
    left: t.x - GAP - cw > MARGIN,
  }
  const side = (['below', 'above', 'right', 'left'] as const).find((s) => fits[s])
  if (!side) {
    // Too big to point at (e.g. a long list on a phone): park the card in the larger free strip.
    const room = Math.max(t.y, vh - t.y - t.h)
    if (room < ch + MARGIN * 2) return center
    return { ...center, y: t.y > vh - t.y - t.h ? MARGIN : vh - ch - MARGIN }
  }

  let x: number, y: number, from: [number, number], to: [number, number]
  if (side === 'below' || side === 'above') {
    x = clampX(cx - cw / 2 + nudge)
    y = side === 'below' ? t.y + t.h + GAP : t.y - GAP - ch
    const sx = Math.max(x + 36, Math.min(x + cw - 36, cx + nudge * 0.4))
    from = [sx, side === 'below' ? y - 8 : y + ch + 8]
    to = [cx, side === 'below' ? t.y + t.h + 4 : t.y - 4]
  } else {
    x = side === 'right' ? t.x + t.w + GAP : t.x - GAP - cw
    y = clampY(Math.min(cy - 40, t.y + 60))
    from = [side === 'right' ? x - 8 : x + cw + 8, y + 34]
    to = [side === 'right' ? t.x + t.w + 4 : t.x - 4, Math.max(t.y + 16, Math.min(t.y + t.h - 16, y + 10))]
  }
  return { side, x, y, arrow: { from, to } }
}

/** A curved, slightly bowed path plus an arrowhead, like a quick pencil stroke. */
function arrowPaths(from: [number, number], to: [number, number]) {
  const [x1, y1] = from
  const [x2, y2] = to
  const dx = x2 - x1
  const dy = y2 - y1
  const len = Math.hypot(dx, dy) || 1
  // Bow sideways by a fifth of the length
  const bend = Math.min(60, len * 0.22)
  const qx = (x1 + x2) / 2 - (dy / len) * bend
  const qy = (y1 + y2) / 2 + (dx / len) * bend
  const shaft = `M ${x1} ${y1} Q ${qx} ${qy} ${x2} ${y2}`
  const angle = Math.atan2(y2 - qy, x2 - qx)
  const head = (spread: number) => {
    const a = angle + Math.PI - spread
    return `${x2 + Math.cos(a) * 14} ${y2 + Math.sin(a) * 14}`
  }
  return { shaft, head: `M ${head(0.5)} L ${x2} ${y2} L ${head(-0.5)}` }
}

/** Hand-drawn loop around the target: a rounded box that overshoots where it started. */
function loopPath(box: Box) {
  // Drawn just outside the spotlight so it reads as a pencil mark, not its edge.
  const x = box.x - 5
  const y = box.y - 5
  const w = box.w + 10
  const h = box.h + 10
  const r = Math.min(16, h / 2, w / 2)
  const o = 3 // wobble
  return [
    `M ${x + r + 10} ${y - 1}`,
    `L ${x + w - r} ${y + 1}`,
    `Q ${x + w + 1} ${y - 1} ${x + w + 1} ${y + r}`,
    `L ${x + w - 1} ${y + h - r}`,
    `Q ${x + w} ${y + h + 1} ${x + w - r} ${y + h + 1}`,
    `L ${x + r} ${y + h - 1}`,
    `Q ${x - 1} ${y + h} ${x - 1} ${y + h - r}`,
    `L ${x + 1} ${y + r}`,
    `Q ${x - o} ${y - o} ${x + r + 24} ${y - o}`,
  ].join(' ')
}

export function Tour({
  steps,
  onFinish,
  onPlace,
}: {
  steps: TourStep[]
  /** `visited`: every place the tour reached, so only those are marked as seen */
  onFinish: (completed: boolean, visited: string[]) => void
  /** Open the screen a step is on */
  onPlace?: (place: string) => void
}) {
  const [index, setIndex] = useState(0)
  const [dir, setDir] = useState(1)
  const [target, setTarget] = useState<Box | null>(null)
  const [cardSize, setCardSize] = useState({ w: 320, h: 180 })
  const cardRef = useRef<HTMLDivElement>(null)
  const nextRef = useRef<HTMLButtonElement>(null)
  const filterId = useId().replace(/:/g, '')
  const maskId = `${filterId}-mask`
  const step = steps[index]
  const last = index === steps.length - 1
  const placeRef = useRef(steps[0]?.place)
  const visited = useRef(new Set<string>())
  /** The step whose screen is ready to be measured */
  const [arrived, setArrived] = useState(-1)
  // Long scrolling panels (Settings) read best with the target in the middle.
  const scrollBlock: ScrollLogicalPosition = step.place && step.place !== 'board' ? 'center' : 'nearest'
  const finish = (completed: boolean) => onFinish(completed, [...visited.current])

  // Switch screens first when this step lives somewhere else.
  useLayoutEffect(() => {
    if (step.place) visited.current.add(step.place)
    if (!step.place || step.place === placeRef.current || !onPlace) return setArrived(index)
    placeRef.current = step.place
    onPlace(step.place)
    setTarget(null)
    const t = setTimeout(() => setArrived(index), PLACE_SETTLE_MS)
    return () => clearTimeout(t)
  }, [index])

  // Find (and if needed, scroll to) this step's target; skip steps with nothing on screen.
  const measure = useCallback(() => {
    if (!step.target) return setTarget(null)
    const el = findTarget(step.target)
    setTarget(el ? boxOf(el) : null)
  }, [step])

  useLayoutEffect(() => {
    if (arrived !== index) return
    if (!step.target) {
      setTarget(null)
      return
    }
    let el = findTarget(step.target)
    if (!el) {
      // Maybe it's just scrolled out of view (e.g. a column on a phone).
      const any = step.target.map((s) => document.querySelector<HTMLElement>(s)).find(Boolean)
      if (any) {
        any.scrollIntoView({ block: scrollBlock, inline: 'nearest', behavior: 'smooth' })
        const t = setTimeout(() => {
          el = findTarget(step.target)
          if (el) setTarget(boxOf(el))
          else go(dir) // genuinely not here (e.g. no cards yet) → skip
        }, 450)
        return () => clearTimeout(t)
      }
      go(dir)
      return
    }
    el.scrollIntoView({ block: scrollBlock, inline: 'nearest' })
    setTarget(boxOf(el))
    // Re-measure once any layout animation has settled.
    const t = setTimeout(measure, 350)
    return () => clearTimeout(t)
  }, [arrived])

  useEffect(() => {
    addEventListener('resize', measure)
    return () => removeEventListener('resize', measure)
  }, [measure])

  // Let CSS reveal things that normally only show on hover (e.g. the tick box).
  useEffect(() => {
    document.documentElement.dataset.tourStep = step.id
    return () => {
      delete document.documentElement.dataset.tourStep
    }
  }, [step.id])

  useLayoutEffect(() => {
    const el = cardRef.current
    if (!el) return
    const w = el.offsetWidth
    const h = el.offsetHeight
    if (w !== cardSize.w || h !== cardSize.h) setCardSize({ w, h })
  })

  useEffect(() => {
    nextRef.current?.focus({ preventScroll: true })
  }, [index])

  function go(d: number) {
    const next = index + d
    if (next >= steps.length) return finish(true)
    if (next < 0) return
    setDir(d)
    setIndex(next)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finish(false)
      else if (e.key === 'ArrowRight') go(1)
      else if (e.key === 'ArrowLeft') go(-1)
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    addEventListener('keydown', onKey, true)
    return () => removeEventListener('keydown', onKey, true)
  })

  const cw = Math.min(320, innerWidth - MARGIN * 2)
  const shown = fitBox(target, cw, cardSize.h)
  const pos = layout(shown, cw, cardSize.h)
  const paths = pos.arrow ? arrowPaths(pos.arrow.from, pos.arrow.to) : null
  const spring = { type: 'spring' as const, stiffness: 300, damping: 32 }

  return createPortal(
    <motion.div
      className="fixed inset-0 z-[90]"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.25 } }}
    >
      <svg className="absolute inset-0 size-full" aria-hidden>
        <defs>
          {/* Grainy, slightly wobbly edge, like graphite on paper */}
          <filter id={filterId} x="-10%" y="-10%" width="120%" height="120%">
            <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3" />
            <feDisplacementMap in="SourceGraphic" scale="2.2" />
          </filter>
          <mask id={maskId}>
            <rect width="100%" height="100%" fill="white" />
            {shown && (
              <motion.rect
                initial={false}
                animate={{ x: shown.x, y: shown.y, width: shown.w, height: shown.h }}
                transition={spring}
                rx={14}
                fill="black"
              />
            )}
          </mask>
        </defs>
        <rect width="100%" height="100%" fill="rgba(0,0,0,0.55)" mask={`url(#${maskId})`} />

        <g filter={`url(#${filterId})`} fill="none" stroke="#fff" strokeLinecap="round" strokeLinejoin="round">
          {shown && (
            <motion.path
              key={`loop-${index}`}
              d={loopPath(shown)}
              strokeWidth={2.2}
              strokeOpacity={0.95}
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 0.55, ease: [0.4, 0, 0.2, 1], delay: 0.15 }}
            />
          )}
          {paths && (
            <>
              <motion.path
                key={`shaft-${index}`}
                d={paths.shaft}
                strokeWidth={2.6}
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 0.45, ease: [0.4, 0, 0.2, 1], delay: 0.35 }}
              />
              {/* a second, lighter pass makes it read as pencil */}
              <motion.path
                key={`shaft2-${index}`}
                d={paths.shaft}
                strokeWidth={1.2}
                strokeOpacity={0.45}
                transform="translate(1.2 -0.8)"
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 0.45, ease: [0.4, 0, 0.2, 1], delay: 0.4 }}
              />
              <motion.path
                key={`head-${index}`}
                d={paths.head}
                strokeWidth={2.6}
                initial={{ pathLength: 0, opacity: 0 }}
                animate={{ pathLength: 1, opacity: 1 }}
                transition={{ duration: 0.2, delay: 0.8 }}
              />
            </>
          )}
        </g>
      </svg>

      <motion.div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-body"
        initial={false}
        animate={{ left: pos.x, top: pos.y }}
        transition={spring}
        style={{ width: cw }}
        className="absolute rounded-[20px] bg-[var(--sheet)] p-5 shadow-[var(--shadow-lift)] backdrop-blur-2xl"
      >
        <AnimatePresence mode="wait" initial={false} custom={dir}>
          <motion.div
            key={index}
            custom={dir}
            variants={{
              enter: (d: number) => ({ opacity: 0, x: d * 16 }),
              center: { opacity: 1, x: 0 },
              exit: (d: number) => ({ opacity: 0, x: d * -16 }),
            }}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ duration: 0.18 }}
          >
            <h2 id="tour-title" className="font-hand text-[28px] leading-none font-semibold text-accent">
              {step.title}
            </h2>
            <p id="tour-body" className="mt-2 text-[14px] leading-relaxed text-ink-2">
              {step.body}
            </p>
          </motion.div>
        </AnimatePresence>

        <div className="mt-4 flex items-center gap-1" aria-label={`Step ${index + 1} of ${steps.length}`}>
          {steps.map((s, i) => (
            <span
              key={s.id}
              className={clsx('h-1.5 rounded-full transition-all duration-300', i === index ? 'w-4 bg-accent' : 'w-1.5 bg-[var(--line)]')}
            />
          ))}
        </div>
        <div className="mt-3 flex items-center justify-end gap-2">
          {!last && (
            <button type="button" onClick={() => finish(false)} className="mr-auto h-9 rounded-full px-1 text-[13px] text-ink-2 hover:text-ink">
              Skip
            </button>
          )}
          {index > 0 && (
            <button type="button" onClick={() => go(-1)} className="h-9 rounded-full bg-control px-3.5 text-[13px] text-ink hover:bg-control-hover">
              Back
            </button>
          )}
          <button
            ref={nextRef}
            type="button"
            onClick={() => go(1)}
            className="h-9 rounded-full bg-accent px-4 text-[13px] font-medium text-white outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--sheet)]"
          >
            {last ? 'Let’s go!' : index === 0 ? 'Show me' : 'Next'}
          </button>
        </div>
      </motion.div>
    </motion.div>,
    document.body,
  )
}
