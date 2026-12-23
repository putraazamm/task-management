import { supabase } from './supabase'
import type { FontKind, Mark } from './rich'

/** Who else sees a canvas: nobody, the owner's department (view), or the department (edit together). */
export type Sharing = 'private' | 'view' | 'edit'

export interface Note {
  id: string
  title: string
  ownerId: string
  departmentId?: string
  sharing: Sharing
  createdAt: string
  updatedAt: string
}

export type ItemKind = 'text' | 'sticky' | 'image' | 'pen' | 'shape' | 'arrow' | 'table'

export type InkColor = 'ink' | 'blue' | 'red' | 'green' | 'orange' | 'purple'
export type StickyColor = 'yellow' | 'pink' | 'green' | 'blue' | 'purple' | 'orange'
export type TextSize = 's' | 'm' | 'l' | 'xl'
export type ShapeKind = 'rect' | 'ellipse' | 'diamond'
/** What a colour applies to */
export type ColorTarget = 'text' | 'fill' | 'border'

/** Colours of one table cell */
export interface CellStyle {
  fill?: StickyColor
  text?: InkColor
  border?: InkColor
}

export interface ItemData {
  text?: string
  /** text: its colour · sticky: paper colour · shape / pen / arrow: line colour */
  color?: InkColor | StickyColor
  /** sticky and shape: colour of the words */
  textColor?: InkColor
  /** shape: background ('none', or a pastel); unset → a light tint of the line colour when `fill` */
  fillColor?: StickyColor | 'none'
  size?: TextSize
  /** image: storage path and width / height */
  path?: string
  ratio?: number
  /** pen: [x, y, pressure] relative to the item's top-left */
  points?: [number, number, number][]
  stroke?: number
  /** shape */
  shape?: ShapeKind
  fill?: boolean
  /** arrow: end point relative to (x, y), which is the start */
  dx?: number
  dy?: number
  /** table */
  rows?: string[][]
  /** table: per-cell colours, keyed "row,col" */
  cells?: Record<string, CellStyle>
  /** text / sticky / shape: bold, italic, underline ranges over `text` (see lib/rich.ts) */
  marks?: Mark[]
  /** text / sticky / shape / table: typeface */
  font?: FontKind
}

/** One thing on a canvas, in canvas units (1 = 1px at 100% zoom). */
export interface NoteItem {
  id: string
  kind: ItemKind
  x: number
  y: number
  w: number
  h: number
  z: number
  data: ItemData
  updatedBy?: string
}

interface NoteRow {
  id: string
  title: string
  owner_id: string
  department_id: string | null
  sharing: Sharing
  created_at: string
  updated_at: string
}

export interface ItemRow {
  id: string
  note_id: string
  kind: ItemKind
  x: number
  y: number
  w: number
  h: number
  z: number
  data: ItemData
  updated_by?: string | null
}

const toNote = (r: NoteRow): Note => ({
  id: r.id,
  title: r.title,
  ownerId: r.owner_id,
  departmentId: r.department_id ?? undefined,
  sharing: r.sharing,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
})

export const toItem = (r: ItemRow): NoteItem => ({
  id: r.id,
  kind: r.kind,
  x: r.x,
  y: r.y,
  w: r.w,
  h: r.h,
  z: r.z,
  data: r.data ?? {},
  updatedBy: r.updated_by ?? undefined,
})

const toRow = (noteId: string, i: NoteItem): ItemRow => ({
  id: i.id,
  note_id: noteId,
  kind: i.kind,
  x: i.x,
  y: i.y,
  w: i.w,
  h: i.h,
  z: i.z,
  data: i.data,
})

// ---------- canvases ----------

export async function listNotes(): Promise<Note[]> {
  const { data, error } = await supabase.from('notes').select('*').order('updated_at', { ascending: false })
  if (error) throw error
  return (data as NoteRow[]).map(toNote)
}

export async function getNote(id: string): Promise<Note | null> {
  const { data, error } = await supabase.from('notes').select('*').eq('id', id).maybeSingle()
  if (error) throw error
  return data ? toNote(data as NoteRow) : null
}

export async function createNote(title = 'Untitled'): Promise<Note> {
  const { data, error } = await supabase.from('notes').insert({ title }).select('*').single()
  if (error) throw error
  return toNote(data as NoteRow)
}

export async function updateNote(id: string, patch: { title?: string; sharing?: Sharing }) {
  const { error } = await supabase.from('notes').update(patch).eq('id', id)
  if (error) throw error
}

export async function deleteNote(id: string) {
  // Images first (the canvas row's rules decide who may remove them).
  const { data: files } = await supabase.storage.from('note-images').list(id, { limit: 1000 })
  if (files?.length) await supabase.storage.from('note-images').remove(files.map((f) => `${id}/${f.name}`))
  const { error } = await supabase.from('notes').delete().eq('id', id)
  if (error) throw error
}

// ---------- items ----------

export async function fetchItems(noteId: string): Promise<NoteItem[]> {
  const { data, error } = await supabase.from('note_items').select('*').eq('note_id', noteId).order('z')
  if (error) throw error
  return (data as ItemRow[]).map(toItem)
}

/** Light versions of every item on these canvases, for the thumbnails on the Notes page. */
export async function fetchPreviews(noteIds: string[]): Promise<Map<string, NoteItem[]>> {
  const out = new Map<string, NoteItem[]>()
  if (!noteIds.length) return out
  const { data, error } = await supabase.from('note_items').select('id, note_id, kind, x, y, w, h, z, data').in('note_id', noteIds).order('z')
  if (error) throw error
  for (const r of data as ItemRow[]) {
    const list = out.get(r.note_id) ?? []
    list.push(toItem(r))
    out.set(r.note_id, list)
  }
  return out
}

export async function saveItems(noteId: string, items: NoteItem[], deletedIds: string[]) {
  if (items.length) {
    const { error } = await supabase.from('note_items').upsert(items.map((i) => toRow(noteId, i)))
    if (error) throw error
  }
  if (deletedIds.length) {
    const { error } = await supabase.from('note_items').delete().in('id', deletedIds)
    if (error) throw error
  }
}

// ---------- images ----------

const urlCache = new Map<string, Promise<string>>()

/** A short-lived link to a private canvas image (cached for this session). */
export function imageUrl(path: string) {
  let p = urlCache.get(path)
  if (!p) {
    p = supabase.storage
      .from('note-images')
      .createSignedUrl(path, 60 * 60 * 6)
      .then(({ data, error }) => {
        if (error || !data) {
          urlCache.delete(path)
          throw error ?? new Error('No image')
        }
        return data.signedUrl
      })
    urlCache.set(path, p)
  }
  return p
}

/** Shrink big photos (longest side 2000px) and store them under the canvas. */
export async function uploadImage(noteId: string, itemId: string, file: Blob): Promise<{ path: string; ratio: number; width: number }> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height))
  const w = Math.round(bitmap.width * scale)
  const h = Math.round(bitmap.height * scale)
  let blob: Blob = file
  let ext = (file.type.split('/')[1] || 'png').replace('jpeg', 'jpg')
  if (scale < 1 || !/png|jpeg|webp|gif/.test(file.type)) {
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, w, h)
    blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Couldn’t read the image'))), 'image/webp', 0.88))
    ext = 'webp'
  }
  bitmap.close()
  const path = `${noteId}/${itemId}.${ext}`
  const { error } = await supabase.storage.from('note-images').upload(path, blob, { upsert: true, contentType: blob.type || `image/${ext}` })
  if (error) throw error
  // Show it straight away from memory instead of downloading it again.
  urlCache.set(path, Promise.resolve(URL.createObjectURL(blob)))
  return { path, ratio: w / h, width: w }
}

// ---------- live updates ----------

export function subscribeNote(
  noteId: string,
  on: { item: (row: ItemRow) => void; remove: (id: string) => void; note: (n: Note) => void; gone: () => void },
) {
  const channel = supabase
    .channel(`note:${noteId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'note_items', filter: `note_id=eq.${noteId}` }, (p) => {
      if (p.eventType === 'DELETE') on.remove((p.old as { id: string }).id)
      else on.item(p.new as ItemRow)
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'notes', filter: `id=eq.${noteId}` }, (p) => {
      if (p.eventType === 'DELETE') on.gone()
      else on.note(toNote(p.new as NoteRow))
    })
    .subscribe()
  return () => {
    void supabase.removeChannel(channel)
  }
}

export function subscribeNotes(onChange: () => void) {
  const channel = supabase
    .channel('notes-list')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'notes' }, onChange)
    .subscribe()
  return () => {
    void supabase.removeChannel(channel)
  }
}
