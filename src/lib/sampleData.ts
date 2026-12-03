import type { Board, Member, Org } from '../types'

export const sampleMembers: Member[] = [
  { id: 'u_putra', name: 'Putra', role: 'admin' },
  { id: 'u_admin', name: 'Admin', role: 'admin' },
  { id: 'u_aisyah', name: 'Aisyah', role: 'member' },
  { id: 'u_daniel', name: 'Daniel', role: 'member' },
  { id: 'u_meiling', name: 'Mei Ling', role: 'member' },
]
export const SIGNED_IN_ID = 'u_putra'

export const sampleOrg: Org = {
  company: 'KDH Global Sports Group',
  department: 'IT Department Team',
}

const at = (day: number, h: number, m = 0, month = 11) =>
  new Date(2026, month, day, h, m).toISOString()

export const sampleBoard: Board = {
  backlog: [
    {
      id: 't1',
      title: 'Connect to Supabase database.',
      description: 'Try to connect to Supabase today then update the team.',
      assigneeId: 'u_putra',
      assignerId: 'u_admin',
      dueAt: at(4, 11, 59),
      priority: 'high',
      parentId: 't3',
      tags: [
        { label: 'KDH Project', color: 'yellow' },
        { label: 'IT', color: 'cyan' },
      ],
    },
    {
      id: 't2',
      title: 'Draft Q1 sponsorship deck',
      assigneeId: 'u_aisyah',
      assignerId: 'u_putra',
      dueAt: at(10, 17),
      priority: 'low',
      tags: [{ label: 'Marketing', color: 'pink' }],
    },
  ],
  todo: [
    {
      id: 't3',
      title: 'Get the domain ready',
      assigneeId: 'u_putra',
      assignerId: 'u_admin',
      dueAt: at(5, 12),
      priority: 'medium',
      tags: [{ label: 'IT', color: 'cyan' }],
    },
    {
      id: 't4',
      title: 'Book venue for team offsite',
      description: 'Shortlist three venues near KL and get quotes.',
      assigneeId: 'u_meiling',
      assignerId: 'u_admin',
      dueAt: at(8, 9, 30),
      priority: 'medium',
      tags: [{ label: 'Ops', color: 'green' }],
    },
    {
      id: 't9',
      title: 'Update sponsor contact list',
      assigneeId: 'u_meiling',
      assignerId: 'u_admin',
      dueAt: at(26, 17, 0, 10),
      priority: 'medium',
      tags: [{ label: 'Marketing', color: 'pink' }],
    },
  ],
  in_progress: [
    {
      id: 't5',
      title: 'Design Kanban board UI',
      assigneeId: 'u_daniel',
      assignerId: 'u_putra',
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
      assigneeId: 'u_aisyah',
      assignerId: 'u_admin',
      dueAt: at(2, 15),
      priority: 'medium',
      tags: [{ label: 'Events', color: 'orange' }],
    },
  ],
  done: [
    {
      id: 't7',
      title: 'Set up GitHub repository',
      assigneeId: 'u_putra',
      assignerId: 'u_admin',
      dueAt: at(1, 10),
      completedAt: at(1, 9, 40),
      priority: 'low',
      tags: [{ label: 'IT', color: 'cyan' }],
    },
    {
      id: 't8',
      title: 'Collect wireframes from team',
      assigneeId: 'u_daniel',
      assignerId: 'u_putra',
      dueAt: at(2, 16, 30),
      completedAt: at(2, 15),
      priority: 'low',
      tags: [{ label: 'Design', color: 'purple' }],
    },
  ],
}
