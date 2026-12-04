// Attachment files live in the private `attachments` bucket in Supabase Storage.
// Only signed-in teammates can read or upload them (see the storage policies).
import { supabase } from './supabase'

const BUCKET = 'attachments'

/** Files are stored per task, so storage rules can check who may see the task. */
export const attachmentPath = (taskId: string, fileId: string) => `${taskId}/${fileId}`

export async function putFile(path: string, file: Blob) {
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, {
    contentType: file.type || 'application/octet-stream',
    upsert: false,
  })
  if (error) throw error
}

export async function getFile(path: string): Promise<Blob | undefined> {
  const { data, error } = await supabase.storage.from(BUCKET).download(path)
  if (error) return undefined
  return data
}

export async function deleteFile(path: string) {
  await supabase.storage.from(BUCKET).remove([path])
}

export function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  if (bytes < 1024 ** 3) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  const gb = bytes / 1024 ** 3
  return `${Number.isInteger(gb) ? gb : gb.toFixed(2)} GB`
}
