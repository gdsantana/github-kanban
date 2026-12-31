import type { Data } from './data'

/** Bump when the stored shape changes; older snapshots are then ignored. */
const version = 1
export interface Snapshot { version: number; savedAt: number; data: Data }

function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  return new Promise(resolve => {
    // The cache only saves time: without it, everything comes from GitHub.
    const fail = () => resolve(undefined)
    try {
      const open = indexedDB.open('github-kanban', 1)
      open.onupgradeneeded = () => { open.result.createObjectStore('snapshots') }
      open.onerror = fail
      open.onsuccess = () => {
        const db = open.result
        try {
          const transaction = db.transaction('snapshots', mode)
          const request = action(transaction.objectStore('snapshots'))
          transaction.oncomplete = () => { db.close(); resolve(request.result) }
          transaction.onerror = transaction.onabort = () => { db.close(); fail() }
        } catch { db.close(); fail() }
      }
    } catch { fail() }
  })
}

export async function readSnapshot(accountId: number): Promise<Snapshot | undefined> {
  const snapshot = await run<Snapshot | undefined>('readonly', store => store.get(accountId))
  return snapshot?.version === version ? snapshot : undefined
}
export const writeSnapshot = (accountId: number, data: Data) => run('readwrite', store => store.put({ version, savedAt: Date.now(), data } satisfies Snapshot, accountId))
export const clearSnapshots = () => run('readwrite', store => store.clear())
