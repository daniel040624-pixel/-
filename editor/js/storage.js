// IndexedDB: 영상/음악/폰트 원본(blobs), 오디오 분석 결과(analysis), 프로젝트(kv)를 브라우저에 보관
let dbp;

function db() {
  if (!dbp) {
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open('brand-video-editor', 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        for (const s of ['blobs', 'analysis', 'kv']) {
          if (!d.objectStoreNames.contains(s)) d.createObjectStore(s);
        }
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  return dbp;
}

async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => res(req ? req.result : undefined);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
}

export const idb = {
  get: (s, k) => tx(s, 'readonly', (st) => st.get(k)),
  put: (s, k, v) => tx(s, 'readwrite', (st) => st.put(v, k)),
  del: (s, k) => tx(s, 'readwrite', (st) => st.delete(k)),
  keys: (s) => tx(s, 'readonly', (st) => st.getAllKeys()),
};

// 큰 영상이 브라우저에 의해 지워지지 않도록 요청 (가능한 경우)
export function requestPersistence() {
  try {
    navigator.storage?.persist?.();
  } catch {
    /* ignore */
  }
}
