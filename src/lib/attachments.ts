// Attachment files live in IndexedDB for now (localStorage is too small for files).
// In step 3 this module is swapped for Supabase Storage with the same API.
const DB_NAME = 'tasks-attachments'
const STORE = 'files'

let dbPromise: Promise<IDBDatabase> | null = null

function db() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  return dbPromise
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) {
  const d = await db()
  return new Promise<T>((resolve, reject) => {
    const req = fn(d.transaction(STORE, mode).objectStore(STORE))
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export const putFile = (id: string, file: Blob) => run('readwrite', (s) => s.put(file, id))
export const getFile = (id: string) => run<Blob | undefined>('readonly', (s) => s.get(id))
export const deleteFile = (id: string) => run('readwrite', (s) => s.delete(id)).catch(() => {})

export function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}
