import type { Platform } from '../types';

// The browser's own database. It takes large pieces, and writes while the app goes on.
const room = 'files';
let database: Promise<IDBDatabase> | null = null;

const connect = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('field-book', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(room);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

async function once<Result>(
  mode: IDBTransactionMode,
  act: (files: IDBObjectStore) => IDBRequest<Result> | void,
): Promise<Result | undefined> {
  const connection = await (database ??= connect());
  return new Promise((resolve, reject) => {
    const transaction = connection.transaction(room, mode);
    let request: IDBRequest<Result> | void;
    // Not when the request succeeds: only a completed transaction is really stored.
    transaction.oncomplete = () => resolve(request?.result);
    transaction.onabort = () => reject(transaction.error);
    try {
      request = act(transaction.objectStore(room));
    } catch (error) {
      transaction.abort(); // or what came before the mistake would still be stored
      reject(error);
    }
  });
}

/** iOS can cut the connection while the app is away. Then connect again and try once more. */
async function run<Result>(...work: Parameters<typeof once<Result>>): Promise<Result | undefined> {
  try {
    return await once(...work);
  } catch {
    database = null;
    return once(...work);
  }
}

export const files: Platform['files'] = {
  async write(changes) {
    await run('readwrite', (store) => {
      for (const [name, value] of changes) {
        if (value === null) store.delete(name);
        else store.put(value, name);
      }
    });
  },
  read: (name) => run<unknown>('readonly', (store) => store.get(name)),
  async names(start) {
    const range = IDBKeyRange.bound(start, `${start}\uffff`);
    return ((await run('readonly', (store) => store.getAllKeys(range))) ?? []).map(String);
  },
  async protect() {
    try {
      return await navigator.storage.persist();
    } catch {
      return false;
    }
  },
  async used() {
    try {
      return (await navigator.storage.estimate()).usage ?? null;
    } catch {
      return null;
    }
  },
};
