import type { Board } from '../types'

export const CURRENT_USER = 'Putra'
export const TEAM = ['Putra', 'Admin', 'Aisyah', 'Daniel', 'Mei Ling']

const at = (day: number, h: number, m = 0) =>
  new Date(2026, 11, day, h, m).toISOString()

export const sampleBoard: Board = {
  backlog: [
    {
      id: 't1',
      title: 'Connect to Supabase database.',
      description: 'Try to connect to Supabase today then update the team.',
      assignee: 'Putra',
      assigner: 'Admin',
      dueAt: at(4, 11, 59),
      priority: 'high',
      tags: [
        { label: 'KDH Project', color: 'yellow' },
        { label: 'IT', color: 'cyan' },
      ],
    },
    {
      id: 't2',
      title: 'Draft Q1 sponsorship deck',
      assignee: 'Aisyah',
      assigner: 'Putra',
      dueAt: at(10, 17),
      priority: 'low',
      tags: [{ label: 'Marketing', color: 'pink' }],
    },
  ],
  todo: [
    {
      id: 't3',
      title: 'Get the domain ready',
      assignee: 'Putra',
      assigner: 'Admin',
      dueAt: at(5, 12),
      priority: 'medium',
      tags: [{ label: 'IT', color: 'cyan' }],
    },
    {
      id: 't4',
      title: 'Book venue for team offsite',
      assignee: 'Mei Ling',
      assigner: 'Admin',
      dueAt: at(8, 9, 30),
      priority: 'medium',
      tags: [{ label: 'Ops', color: 'green' }],
    },
  ],
  in_progress: [
    {
      id: 't5',
      title: 'Design Kanban board UI',
      assignee: 'Daniel',
      assigner: 'Putra',
      dueAt: at(3, 18),
      priority: 'high',
      tags: [
        { label: 'KDH Project', color: 'yellow' },
        { label: 'Design', color: 'purple' },
      ],
    },
  ],
  review: [
    {
      id: 't6',
      title: 'Review tournament schedule',
      assignee: 'Aisyah',
      assigner: 'Admin',
      dueAt: at(2, 15),
      priority: 'medium',
      tags: [{ label: 'Events', color: 'orange' }],
    },
  ],
  done: [
    {
      id: 't7',
      title: 'Set up GitHub repository',
      assignee: 'Putra',
      assigner: 'Admin',
      dueAt: at(1, 10),
      priority: 'low',
      tags: [{ label: 'IT', color: 'cyan' }],
    },
    {
      id: 't8',
      title: 'Collect wireframes from team',
      assignee: 'Daniel',
      assigner: 'Putra',
      dueAt: at(2, 16, 30),
      priority: 'low',
      tags: [{ label: 'Design', color: 'purple' }],
    },
  ],
}
