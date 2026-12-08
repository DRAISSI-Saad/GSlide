const DB_NAME = 'gslide-db';
const STORE_NAME = 'recent_pdfs';
const MAX_RECENTS = 5;

function openDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponible'));
      return;
    }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'name' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveRecentPdf(name, bytes) {
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put({
      name,
      size: bytes.byteLength,
      lastOpened: Date.now(),
      data: bytes.slice(0)
    });

    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });

    // Conserver uniquement les 5 plus récents
    const all = await listRecentPdfs();
    if (all.length > MAX_RECENTS) {
      const cleanupTx = db.transaction(STORE_NAME, 'readwrite');
      const cleanupStore = cleanupTx.objectStore(STORE_NAME);
      for (const old of all.slice(MAX_RECENTS)) {
        cleanupStore.delete(old.name);
      }
    }
    db.close();
  } catch {
    // Ignorer silencieusement si le stockage navigateur est restreint
  }
}

export async function listRecentPdfs() {
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const items = await new Promise((resolve, reject) => {
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return items.sort((a, b) => b.lastOpened - a.lastOpened);
  } catch {
    return [];
  }
}

export async function deleteRecentPdf(name) {
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(name);
    await new Promise((resolve) => {
      tx.oncomplete = resolve;
      tx.onerror = resolve;
    });
    db.close();
  } catch {
    // No-op
  }
}
