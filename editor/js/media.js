// 미디어 가져오기 · 메타데이터 · 오디오 분석
import { idb } from './storage.js';
import { uid } from './util.js';

// 저장하지 않는 런타임 캐시
export const runtime = {
  urls: new Map(), // mediaId → objectURL
  analysis: new Map(), // mediaId → { frameDur, db(Float32Array), noiseDb, loudDb, speechDb, autoThreshold, duration } | { none:true }
  pcm: new Map(), // mediaId → Float32Array (16kHz mono, 음성인식용)
};

const EXT_KIND = {
  mp4: 'video', mov: 'video', webm: 'video', m4v: 'video', mkv: 'video',
  mp3: 'audio', wav: 'audio', m4a: 'audio', aac: 'audio', ogg: 'audio', flac: 'audio',
};

export function kindOf(file) {
  if (file.type.startsWith('video/')) return 'video';
  if (file.type.startsWith('audio/')) return 'audio';
  const ext = file.name.split('.').pop().toLowerCase();
  return EXT_KIND[ext] || null;
}

export async function importFile(file) {
  const kind = kindOf(file);
  if (!kind) throw new Error(`지원하지 않는 파일 형식: ${file.name}`);
  const id = uid('m');
  await idb.put('blobs', id, file);
  const url = URL.createObjectURL(file);
  runtime.urls.set(id, url);
  const meta = await probe(url, kind);
  return { id, name: file.name, kind, ...meta };
}

// 저장해둔 blob 을 id 로 다시 사용 (BGM 등 브랜드 자산)
export async function storeAsset(file) {
  const id = uid('asset');
  await idb.put('blobs', id, file);
  runtime.urls.set(id, URL.createObjectURL(file));
  return id;
}

export async function ensureUrl(id) {
  if (runtime.urls.has(id)) return runtime.urls.get(id);
  const b = await idb.get('blobs', id);
  if (!b) return null;
  const u = URL.createObjectURL(b);
  runtime.urls.set(id, u);
  return u;
}

export function probe(url, kind) {
  return new Promise((res, rej) => {
    const el = document.createElement(kind === 'audio' ? 'audio' : 'video');
    el.preload = 'metadata';
    el.muted = true;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      res({ duration: el.duration, width: el.videoWidth || 0, height: el.videoHeight || 0 });
      el.removeAttribute('src');
      el.load();
    };
    el.onloadedmetadata = () => {
      if (isFinite(el.duration)) return finish();
      // MediaRecorder 로 만든 webm 등 길이 정보가 없는 파일
      el.ondurationchange = () => isFinite(el.duration) && finish();
      el.currentTime = 1e9;
    };
    el.onerror = () => rej(new Error('미디어를 읽을 수 없습니다 (코덱 미지원일 수 있음)'));
    el.src = url;
    setTimeout(() => (done ? null : isFinite(el.duration) ? finish() : rej(new Error('메타데이터 시간 초과'))), 20000);
  });
}

export async function restoreMedia(project) {
  for (const id of Object.keys(project.media)) {
    await ensureUrl(id);
    if (!runtime.analysis.has(id)) {
      const a = await idb.get('analysis', id);
      if (a) runtime.analysis.set(id, a);
    }
  }
}

async function decodeTo16k(id) {
  const blob = await idb.get('blobs', id);
  if (!blob) throw new Error('원본 파일이 없습니다');
  const buf = await blob.arrayBuffer();
  let audio;
  try {
    audio = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(buf);
  } catch {
    return null; // 오디오 트랙 없음 / 디코딩 불가
  }
  const len = Math.max(1, Math.ceil(audio.duration * 16000));
  const oc = new OfflineAudioContext(1, len, 16000);
  const src = oc.createBufferSource();
  src.buffer = audio;
  src.connect(oc.destination);
  src.start();
  const rendered = await oc.startRendering();
  return rendered.getChannelData(0);
}

// 같은 파일을 동시에 두 번 디코딩하지 않도록 진행 중인 작업을 공유
const inflight = new Map();
function once(key, fn) {
  if (!inflight.has(key)) inflight.set(key, fn().finally(() => inflight.delete(key)));
  return inflight.get(key);
}

export function getPcm(id) {
  if (runtime.pcm.has(id)) return Promise.resolve(runtime.pcm.get(id));
  return once(`pcm:${id}`, async () => {
    const pcm = await decodeTo16k(id);
    if (pcm) runtime.pcm.set(id, pcm);
    return pcm;
  });
}

// 10ms 단위 음량(dB) 분석 → 무음 컷·덕킹·노멀라이즈·파형에 사용
export function analyzeMedia(id, force = false) {
  if (!force && runtime.analysis.has(id)) return Promise.resolve(runtime.analysis.get(id));
  return once(`analysis:${id}:${force}`, () => analyzeNow(id, force));
}

async function analyzeNow(id, force) {
  if (!force) {
    const saved = await idb.get('analysis', id);
    if (saved) {
      runtime.analysis.set(id, saved);
      return saved;
    }
  }
  const pcm = await getPcm(id);
  const a = pcm ? computeLevels(pcm, 16000) : { none: true };
  runtime.analysis.set(id, a);
  await idb.put('analysis', id, a);
  return a;
}

export function computeLevels(pcm, sr) {
  const frameDur = 0.01;
  const n = Math.round(sr * frameDur);
  const frames = Math.floor(pcm.length / n);
  const db = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    const o = f * n;
    for (let i = 0; i < n; i++) {
      const v = pcm[o + i];
      sum += v * v;
    }
    db[f] = 10 * Math.log10(sum / n + 1e-10);
  }
  const sorted = Float32Array.from(db).sort();
  const pct = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? -100;
  const noiseDb = pct(0.1);
  const loudDb = pct(0.95);
  const range = loudDb - noiseDb;
  let autoThreshold;
  if (range < 8) autoThreshold = noiseDb - 3; // 다이내믹이 거의 없음 → 자르지 않음
  else autoThreshold = Math.min(-20, Math.max(-62, noiseDb + range * 0.35));
  // 말하는 구간의 평균 에너지
  let e = 0;
  let c = 0;
  const activeTh = noiseDb + range * 0.5;
  for (let f = 0; f < frames; f++) {
    if (db[f] > activeTh) {
      e += Math.pow(10, db[f] / 10);
      c++;
    }
  }
  const speechDb = c ? 10 * Math.log10(e / c) : loudDb;
  return { frameDur, db, noiseDb, loudDb, speechDb, autoThreshold, duration: pcm.length / sr };
}
