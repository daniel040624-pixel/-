// 내보내기: 1080p 캔버스 + 믹싱된 오디오를 실시간으로 녹화 (MediaRecorder)
// 브라우저가 지원하면 MP4(H.264), 아니면 WebM 으로 저장합니다.
import { ASPECTS, aspectOf, totalDuration, layout } from './model.js';

const TYPES = [
  ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'mp4'],
  ['video/mp4;codecs=avc1,mp4a', 'mp4'],
  ['video/mp4', 'mp4'],
  ['video/webm;codecs=vp9,opus', 'webm'],
  ['video/webm;codecs=vp8,opus', 'webm'],
  ['video/webm', 'webm'],
];

export function pickType() {
  for (const [t, ext] of TYPES) if (window.MediaRecorder && MediaRecorder.isTypeSupported(t)) return { mimeType: t, ext };
  return null;
}

export async function exportVideo({ store, player, onProgress, signal }) {
  const project = store.project;
  const brand = store.brand;
  const total = totalDuration(project);
  if (!total) throw new Error('타임라인이 비어 있습니다');
  const type = pickType();
  if (!type) throw new Error('이 브라우저는 영상 녹화를 지원하지 않습니다 (Chrome/Edge 권장)');

  const [W, H] = ASPECTS[aspectOf(project, brand)];
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;

  player.pause();
  player.ensureAudio();
  await player.actx.resume();
  const dest = player.actx.createMediaStreamDestination();
  player.master.connect(dest);

  const fps = Number(brand.canvas.fps) || 30;
  const stream = new MediaStream([...canvas.captureStream(fps).getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const rec = new MediaRecorder(stream, {
    mimeType: type.mimeType,
    videoBitsPerSecond: (brand.export?.bitrate || 12) * 1e6,
    audioBitsPerSecond: 192000,
  });
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);

  player.exportCanvas = canvas;
  player.seek(0);
  await player.waitFirstFrame();
  player.render(layout(project), 0);

  const stopped = new Promise((r) => (rec.onstop = r));
  let cancelled = false;
  const ended = new Promise((res) => {
    player.onEnded = res;
    signal?.addEventListener('abort', () => {
      cancelled = true;
      player.pause();
      res();
    });
  });
  const tick = setInterval(() => onProgress?.(Math.min(1, store.time / total)), 200);

  rec.start(500);
  player.play();
  await ended;
  clearInterval(tick);
  // 마지막 프레임이 녹화되도록 잠깐 대기
  await new Promise((r) => setTimeout(r, 250));
  rec.stop();
  await stopped;

  player.exportCanvas = null;
  player.onEnded = null;
  try {
    player.master.disconnect(dest);
  } catch {
    /* ignore */
  }
  stream.getTracks().forEach((t) => t.stop());
  player.invalidate();
  if (cancelled) return null;
  onProgress?.(1);
  return { blob: new Blob(chunks, { type: type.mimeType.split(';')[0] }), ext: type.ext };
}
