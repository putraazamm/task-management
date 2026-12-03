import { memo } from 'react'
import { useDroppable } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { AnimatePresence, motion } from 'motion/react'
import clsx from 'clsx'
import type { ColumnId, Task } from '../types'
import { SortableTaskCard } from './TaskCard'
import { useBoardCtx } from '../lib/boardContext'
import { isCarriedOver } from '../lib/range'

interface Props {
  id: ColumnId
  title: string
  tasks: Task[]
  /** The dragged card is currently over this column */
  isTarget: boolean
}

export const Column = memo(function Column({ id, title, tasks, isTarget }: Props) {
  const { setNodeRef } = useDroppable({ id, data: { type: 'column' } })
  const { range } = useBoardCtx()

  return (
    <section
      data-column={id}
      aria-label={title}
      className="flex h-full w-[calc(100vw-40px)] shrink-0 snap-center snap-always flex-col md:w-auto md:min-w-[250px] md:flex-1 md:shrink"
    >
      <header className="mb-2.5 flex items-baseline gap-2 px-1">
        <h2 className="text-[17px] font-medium tracking-[-0.01em] text-ink">{title}</h2>
        <span className="text-[13px] text-ink-3 tabular-nums">{tasks.length}</span>
      </header>

      <div
        ref={setNodeRef}
        className={clsx(
          'relative min-h-0 flex-1 rounded-[22px] bg-column transition-[box-shadow,background-color] duration-300',
          isTarget && 'shadow-[inset_0_0_0_1.5px_var(--line)]',
        )}
      >
        <div className="scroll-thin h-full overflow-y-auto overscroll-contain p-2.5 md:p-3">
          <SortableContext items={tasks} strategy={verticalListSortingStrategy}>
            <div className="flex min-h-full flex-col gap-2.5">
              {tasks.map((task, i) => (
                <SortableTaskCard
                  key={task.id}
                  task={task}
                  index={i}
                  carried={isCarriedOver(task, id, range)}
                />
              ))}
            </div>
          </SortableContext>
        </div>

        <AnimatePresence>
          {tasks.length === 0 && (
            <motion.p
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="pointer-events-none absolute inset-x-0 top-10 text-center text-[13px] text-ink-3"
            >
              No tasks here
            </motion.p>
          )}
        </AnimatePresence>
      </div>
    </section>
  )
})
