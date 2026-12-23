/** Shown in Settings → Keyboard shortcuts. Each entry: alternatives, each a key combination. */
export const SHORTCUTS: { label: string; keys: string[][] }[] = [
  { label: 'New task', keys: [['N']] },
  { label: 'Back to today', keys: [['T']] },
  { label: 'Board / Schedule / Notes', keys: [['B'], ['S'], ['E']] },
  { label: 'Day / Week / Month view', keys: [['D'], ['W'], ['M']] },
  { label: 'Previous / next period', keys: [['←'], ['→']] },
  { label: 'Open the focused card', keys: [['Enter']] },
  { label: 'Pick up / drop the focused card', keys: [['Space']] },
  { label: 'Move a picked-up card', keys: [['↑'], ['↓'], ['←'], ['→']] },
  { label: 'Select several cards', keys: [['Shift', 'Click'], ['Mod', 'Click']] },
  { label: 'Move a focused schedule bar a day', keys: [['←'], ['→']] },
  { label: 'Change its end date', keys: [['Shift', '←'], ['Shift', '→']] },
  { label: 'Close a window, clear selection', keys: [['Esc']] },
]

/** True when a single-key shortcut shouldn't fire (typing, or a modifier held). */
export function ignoreShortcut(e: KeyboardEvent) {
  if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return true
  const el = e.target as HTMLElement | null
  if (!el) return false
  return el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)
}
