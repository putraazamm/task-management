// Attachment files live in the private `attachments` bucket in Supabase Storage.
// Only signed-in teammates can read or upload them (see the storage policies).
import { supabase } from './supabase'

const BUCKET = 'attachments'

export async function putFile(id: string, file: Blob) {
  const { error } = await supabase.storage.from(BUCKET).upload(id, file, {
    contentType: file.type || 'application/octet-stream',
    upsert: false,
  })
  if (error) throw error
}

export async function getFile(id: string): Promise<Blob | undefined> {
  const { data, error } = await supabase.storage.from(BUCKET).download(id)
  if (error) return undefined
  return data
}

export async function deleteFile(id: string) {
  await supabase.storage.from(BUCKET).remove([id])
}

export function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}
