import { useEffect, useState } from 'react'

export type ThemePref = 'system' | 'light' | 'dark'
const KEY = 'tasks.theme'

function readPref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY)
    if (v === 'light' || v === 'dark' || v === 'system') return v
  } catch {
    /* ignore */
  }
  return 'system'
}

const mql = () => window.matchMedia('(prefers-color-scheme: dark)')

function apply(pref: ThemePref) {
  const dark = pref === 'dark' || (pref === 'system' && mql().matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#000000' : '#ffffff')
}

/** Theme preference for this device (index.html applies it before first paint). */
export function useTheme() {
  const [pref, setPref] = useState<ThemePref>(readPref)

  useEffect(() => {
    apply(pref)
    try {
      localStorage.setItem(KEY, pref)
    } catch {
      /* ignore */
    }
    if (pref !== 'system') return
    const m = mql()
    const onChange = () => apply('system')
    m.addEventListener('change', onChange)
    return () => m.removeEventListener('change', onChange)
  }, [pref])

  return [pref, setPref] as const
}

export type BackgroundPref = 'blank' | 'grid' | 'dotted'
const BG_KEY = 'taskie.background'

function readBackground(): BackgroundPref {
  try {
    const v = localStorage.getItem(BG_KEY)
    if (v === 'blank' || v === 'grid' || v === 'dotted') return v
  } catch {
    /* ignore */
  }
  return 'blank'
}

/** Background pattern behind the board, for this device. */
export function useBackground() {
  const [bg, setBg] = useState<BackgroundPref>(readBackground)

  useEffect(() => {
    document.documentElement.dataset.bg = bg
    try {
      localStorage.setItem(BG_KEY, bg)
    } catch {
      /* ignore */
    }
  }, [bg])

  return [bg, setBg] as const
}
