import type { Edits, IdeaGraph } from './types'
import { EMPTY_EDITS, SCHEMA_VERSION } from './types'

export type SavedSession = {
  schemaVersion: number
  transcript: string
  graph: IdeaGraph
  edits: Edits
  askedQuestions: string[]
  restoredSpans: string[]
  savedAt: number
}

const DB_NAME = 'thought-builder'
const DB_VERSION = 1
const STORE = 'session'
const KEY = 'current'
const LS_KEY = 'thought-builder:session'

function openDB(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null)
      return
    }
    let request: IDBOpenDBRequest
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION)
    } catch {
      resolve(null)
      return
    }
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => resolve(null)
    request.onblocked = () => resolve(null)
  })
}

function readFallback(): SavedSession | null {
  try {
    const raw = localStorage.getItem(LS_KEY)
    return raw ? (JSON.parse(raw) as SavedSession) : null
  } catch {
    return null
  }
}

function writeFallback(session: SavedSession) {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(session))
  } catch {
    /* storage is best-effort */
  }
}

export async function saveSession(session: SavedSession): Promise<void> {
  writeFallback(session)
  const db = await openDB()
  if (!db) return
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put(session, KEY)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
      tx.onabort = () => resolve()
    } catch {
      resolve()
    }
  })
  db.close()
}

export async function loadSession(): Promise<SavedSession | null> {
  const db = await openDB()
  if (!db) return readFallback()
  const value = await new Promise<SavedSession | null>((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readonly')
      const request = tx.objectStore(STORE).get(KEY)
      request.onsuccess = () => resolve((request.result as SavedSession | undefined) ?? null)
      request.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
  db.close()
  const session = value ?? readFallback()
  if (!session) return null
  if (session.schemaVersion !== SCHEMA_VERSION) {
    // Older drafts still hold a usable transcript; keep the text, drop the stale graph.
    return {
      schemaVersion: SCHEMA_VERSION,
      transcript: session.transcript ?? '',
      graph: { schemaVersion: SCHEMA_VERSION, nodes: [], edges: [] },
      edits: session.edits ?? EMPTY_EDITS,
      askedQuestions: [],
      restoredSpans: [],
      savedAt: session.savedAt ?? Date.now(),
    }
  }
  return session
}

export async function clearSession(): Promise<void> {
  try {
    localStorage.removeItem(LS_KEY)
  } catch {
    /* ignore */
  }
  const db = await openDB()
  if (!db) return
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).delete(KEY)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
      tx.onabort = () => resolve()
    } catch {
      resolve()
    }
  })
  db.close()
}
