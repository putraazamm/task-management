import { useCallback, useEffect, useState } from 'react'

export type ThemePref = 'system' | 'light' | 'dark'
export type BackgroundPref = 'blank' | 'grid' | 'dotted'
export interface Appearance {
  theme: ThemePref
  background: BackgroundPref
}

// Same keys index.html reads before first paint (no flash of the wrong theme).
const KEY = 'tasks.theme'
const BG_KEY = 'taskie.background'

const isTheme = (v: unknown): v is ThemePref => v === 'light' || v === 'dark' || v === 'system'
const isBackground = (v: unknown): v is BackgroundPref => v === 'blank' || v === 'grid' || v === 'dotted'

/** Accepts anything (e.g. account metadata) and returns a valid Appearance or null. */
export function parseAppearance(v: unknown): Appearance | null {
  if (!v || typeof v !== 'object') return null
  const { theme, background } = v as Record<string, unknown>
  return isTheme(theme) && isBackground(background) ? { theme, background } : null
}

/** The last saved appearance on this device. */
export function savedAppearance(): Appearance {
  let theme: ThemePref = 'system'
  let background: BackgroundPref = 'blank'
  try {
    const t = localStorage.getItem(KEY)
    const b = localStorage.getItem(BG_KEY)
    if (isTheme(t)) theme = t
    if (isBackground(b)) background = b
  } catch {
    /* storage unavailable */
  }
  return { theme, background }
}

const mql = () => window.matchMedia('(prefers-color-scheme: dark)')

/** Paint an appearance (used for live preview in Settings too). */
export function applyAppearance({ theme, background }: Appearance) {
  const dark = theme === 'dark' || (theme === 'system' && mql().matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  document.documentElement.dataset.bg = background
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#000000' : '#ffffff')
}

/**
 * The saved appearance. Saving keeps it on this device (it stays after signing out)
 * and the caller also stores it on the account so it follows the person to other devices.
 */
export function useAppearance() {
  const [appearance, setState] = useState<Appearance>(savedAppearance)

  const save = useCallback((next: Appearance) => {
    try {
      localStorage.setItem(KEY, next.theme)
      localStorage.setItem(BG_KEY, next.background)
    } catch {
      /* storage unavailable */
    }
    setState((prev) => (prev.theme === next.theme && prev.background === next.background ? prev : next))
  }, [])

  useEffect(() => {
    applyAppearance(appearance)
    if (appearance.theme !== 'system') return
    const m = mql()
    const onChange = () => applyAppearance(savedAppearance())
    m.addEventListener('change', onChange)
    return () => m.removeEventListener('change', onChange)
  }, [appearance])

  return [appearance, save] as const
}
