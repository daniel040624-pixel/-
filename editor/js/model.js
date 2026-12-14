// 타임라인 계산 (순수 함수) — "타임라인 시간 t" ↔ "원본 영상 시간" 변환
import { clone, uid } from './util.js';

export const ASPECTS = {
  '9:16': [1080, 1920],
  '4:5': [1080, 1350],
  '1:1': [1080, 1080],
  '16:9': [1920, 1080],
};

export const aspectOf = (project, brand) => project.aspect || brand.canvas.aspect || '9:16';

export function segDur(s) {
  if (s.type === 'card') return Math.max(0, s.duration || 0);
  return Math.max(0, (s.out - s.in) / (s.speed || 1));
}

// 각 세그먼트의 타임라인 위치 [t0, t1)
export function layout(project) {
  let t = 0;
  return project.segments.map((seg, index) => {
    const d = segDur(seg);
    const it = { seg, index, t0: t, t1: t + d };
    t += d;
    return it;
  });
}

export function totalDuration(project) {
  let t = 0;
  for (const s of project.segments) t += segDur(s);
  return t;
}

export function itemAt(L, t) {
  if (!L.length) return null;
  for (const it of L) if (t >= it.t0 && t < it.t1) return it;
  return t >= L[L.length - 1].t1 - 1e-6 ? L[L.length - 1] : L[0];
}

export const srcTime = (it, t) => it.seg.in + (t - it.t0) * (it.seg.speed || 1);

// 자막(원본 시간)을 타임라인 조각들로 펼침
export function captionPieces(project, L = layout(project)) {
  const byMedia = new Map();
  for (const c of project.captions) {
    if (!byMedia.has(c.mediaId)) byMedia.set(c.mediaId, []);
    byMedia.get(c.mediaId).push(c);
  }
  const pieces = [];
  for (const it of L) {
    if (it.seg.type !== 'media') continue;
    const caps = byMedia.get(it.seg.mediaId);
    if (!caps) continue;
    const sp = it.seg.speed || 1;
    for (const c of caps) {
      const s = Math.max(c.s, it.seg.in);
      const e = Math.min(c.e, it.seg.out);
      if (e - s > 0.01) {
        pieces.push({ cap: c, t0: it.t0 + (s - it.seg.in) / sp, t1: it.t0 + (e - it.seg.in) / sp, index: it.index });
      }
    }
  }
  pieces.sort((a, b) => a.t0 - b.t0);
  return pieces;
}

// 시간 t 에 보이는 자막 (가장 늦게 시작한 것)
export function activeCaption(project, L, t) {
  const it = itemAt(L, t);
  if (!it || it.seg.type !== 'media' || t >= it.t1 + 1e-6) return null;
  const src = srcTime(it, t);
  let best = null;
  for (const c of project.captions) {
    if (c.mediaId === it.seg.mediaId && src >= c.s && src < c.e && src >= it.seg.in) {
      if (!best || c.s > best.s) best = c;
    }
  }
  if (!best) return null;
  const sp = it.seg.speed || 1;
  return { cap: best, t0: it.t0 + (Math.max(best.s, it.seg.in) - it.seg.in) / sp };
}

// 타임라인 시간 → 원본 위치 ({ mediaId, src, it })
export function toSource(project, t, L = layout(project)) {
  const it = itemAt(L, t);
  if (!it || it.seg.type !== 'media') return null;
  return { it, mediaId: it.seg.mediaId, src: srcTime(it, Math.min(t, it.t1)) };
}

// 재생헤드 위치에서 세그먼트 자르기 → 새 세그먼트 반환
export function splitAt(project, t) {
  const L = layout(project);
  const it = itemAt(L, t);
  if (!it || it.seg.type !== 'media') return null;
  const src = srcTime(it, t);
  if (src - it.seg.in < 0.05 || it.seg.out - src < 0.05) return null;
  const b = { ...clone(it.seg), id: uid('s'), in: src };
  it.seg.out = src;
  project.segments.splice(it.index + 1, 0, b);
  return b;
}

export function mediaSegment(mediaId, inT, outT, extra = {}) {
  return { id: uid('s'), type: 'media', mediaId, in: inT, out: outT, zoom: 1, panX: 0, panY: 0, speed: 1, gainDb: 0, muted: false, ...extra };
}
