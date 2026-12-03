import clsx from 'clsx'
import type { Member } from '../types'

/** Round profile photo, or the first letter of the name when there's no photo. */
export function Avatar({ member, size = 36, className }: { member?: Member; size?: number; className?: string }) {
  return (
    <span
      className={clsx(
        'grid shrink-0 place-items-center overflow-hidden rounded-full bg-control font-semibold text-ink-2 shadow-[0_0_0_0.5px_var(--line)]',
        className,
      )}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}
      aria-hidden
    >
      {member?.avatar ? (
        <img src={member.avatar} alt="" className="size-full object-cover" draggable={false} />
      ) : (
        (member?.name.trim().charAt(0).toUpperCase() ?? '?')
      )}
    </span>
  )
}
