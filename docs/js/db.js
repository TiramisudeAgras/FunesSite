// A small wrapper around IndexedDB, the browser's own database.
// Stores: packets (yours), games, archive (downloaded packets) and misc.

const STORES = ['packets', 'games', 'archive', 'misc'];

let opening = null;
function open() {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('funes', 1);
    req.onupgradeneeded = () => { for (const s of STORES) req.result.createObjectStore(s); };
    req.onsuccess = () => {
      // Let a newer version of the site, open in another tab, upgrade the database.
      req.result.onversionchange = () => { req.result.close(); opening = null; };
      resolve(req.result);
    };
    req.onerror = () => reject(req.error);
  }).catch((e) => {
    opening = null;
    throw new Error('This browser is blocking storage, so Funes can’t save anything. Private windows often do this. Try a normal window.', { cause: e });
  });
  return opening;
}

async function run(store, mode, work) {
  const database = await open();
  return new Promise((resolve, reject) => {
    const tx = database.transaction(store, mode);
    const req = work(tx.objectStore(store));
    // A write only counts once the whole transaction is on disk.
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = tx.onerror = () => reject(tx.error?.name === 'QuotaExceededError'
      ? new Error('This browser is out of storage space. Free some space and try again.')
      : new Error('The browser could not save or read that. Try again.', { cause: tx.error }));
  });
}

export const db = {
  get: (store, key) => run(store, 'readonly', (s) => s.get(key)),
  all: (store) => run(store, 'readonly', (s) => s.getAll()),
  put: (store, key, value) => run(store, 'readwrite', (s) => s.put(value, key)),
  remove: (store, key) => run(store, 'readwrite', (s) => s.delete(key)),
};
