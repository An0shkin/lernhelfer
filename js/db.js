// Локальное хранилище (IndexedDB). Позже сверху добавится синхронизация с облаком.
const DB_NAME = 'lernhelfer';
const VERSION = 1;
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('docs')) db.createObjectStore('docs', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('pages')) {
        const s = db.createObjectStore('pages', { keyPath: 'id' });
        s.createIndex('doc', 'docId');
      }
      if (!db.objectStoreNames.contains('cards')) {
        const s = db.createObjectStore('cards', { keyPath: 'id' });
        s.createIndex('topic', 'topic');
      }
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function tx(store, mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    Promise.resolve(fn(s)).then((v) => { out = v; });
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}
const req2p = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

// Слушатель изменений (для облачной синхронизации). silent=true — запись пришла из облака.
let changeHook = null;
export const onChange = (fn) => { changeHook = fn; };
const SYNCED = new Set(['docs', 'pages', 'cards']);
const notify = (store, id, deleted) => { if (changeHook) try { changeHook(store, id, deleted); } catch (e) { console.warn(e); } };

export const db = {
  all: (store) => tx(store, 'readonly', (s) => req2p(s.getAll())),
  get: (store, id) => tx(store, 'readonly', (s) => req2p(s.get(id))),
  put: (store, obj, silent) => tx(store, 'readwrite', (s) => req2p(s.put(obj))).then((r) => { if (!silent && SYNCED.has(store)) notify(store, obj.id, false); return r; }),
  del: (store, id, silent) => tx(store, 'readwrite', (s) => req2p(s.delete(id))).then((r) => { if (!silent && SYNCED.has(store)) notify(store, id, true); return r; }),
  byIndex: (store, index, value) => tx(store, 'readonly', (s) => req2p(s.index(index).getAll(value))),
  kvGet: (key) => tx('kv', 'readonly', (s) => req2p(s.get(key))),
  kvSet: (key, val, silent) => tx('kv', 'readwrite', (s) => req2p(s.put(val, key))).then((r) => { if (!silent && key === 'settings') notify('kv', 'settings', false); return r; }),
  kvDel: (key) => tx('kv', 'readwrite', (s) => req2p(s.delete(key))),
  clear: (store) => tx(store, 'readwrite', (s) => req2p(s.clear()))
};

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
