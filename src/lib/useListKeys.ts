import { useLayoutEffect, useRef, type KeyboardEvent, type RefObject } from 'react'
import { listKey } from './lists'

/**
 * Bullet and numbered lists while typing in a textarea (see lib/lists.ts).
 * Returns a keydown handler; call it first in your own onKeyDown. It returns true when it handled the key.
 */
export function useListKeys(ref: RefObject<HTMLTextAreaElement | null>, value: string, onChange: (v: string) => void) {
  const caret = useRef<number | null>(null)

  // Put the caret where the edit left it, once React has rendered the new text.
  useLayoutEffect(() => {
    const el = ref.current
    if (el && caret.current !== null) {
      el.setSelectionRange(caret.current, caret.current)
      caret.current = null
    }
  }, [value, ref])

  return (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.altKey || e.metaKey || e.ctrlKey) return false
    if (e.key !== ' ' && e.key !== 'Enter' && e.key !== 'Backspace' && e.key !== 'Tab') return false
    const el = e.currentTarget
    const edit = listKey(e.key, e.shiftKey, el.value, el.selectionStart, el.selectionEnd)
    if (!edit) return false
    e.preventDefault()
    caret.current = edit.caret
    onChange(edit.value)
    return true
  }
}
