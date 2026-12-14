// 브라우저 안에서 Whisper 음성 인식 (영상이 외부 서버로 전송되지 않음)
let worker = null;
let seq = 0;
const pending = new Map();

function getWorker() {
  if (!worker) {
    worker = new Worker(new URL('./workers/asr-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      const { id, type, data } = e.data;
      const p = pending.get(id);
      if (!p) return;
      if (type === 'progress' || type === 'status') p.onProgress?.(type, data);
      else if (type === 'result') {
        pending.delete(id);
        p.resolve(data);
      } else if (type === 'error') {
        pending.delete(id);
        p.reject(new Error(data));
      }
    };
    worker.onerror = (e) => {
      for (const p of pending.values()) p.reject(new Error(e.message || '음성 인식 워커 오류'));
      pending.clear();
      worker = null;
    };
  }
  return worker;
}

// pcm: 16kHz mono Float32Array → [{ text, timestamp:[s,e] }]
export function transcribe(pcm, { model, language, onProgress }) {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, onProgress });
    getWorker().postMessage({ id, audio: pcm, model, language });
  });
}
