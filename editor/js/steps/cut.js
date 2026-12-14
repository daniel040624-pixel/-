// 2. 컷 편집 — 무음 구간을 잘라내고 영상 트랙을 새로 구성
import { runtime } from '../media.js';
import { speechSegments } from '../analysis.js';
import { mediaSegment } from '../model.js';

export default {
  id: 'cut',
  label: '무음 컷 편집',
  toggle: 'cut.silenceCut',
  desc: '말이 끊긴 구간을 잘라 브랜드 템포로 맞춥니다',
  run(ctx) {
    const { brand, store } = ctx;
    const segs = [];
    let removed = 0;
    for (const id of ctx.mediaIds) {
      const m = store.project.media[id];
      let ranges = [{ s: 0, e: m.duration }];
      if (brand.cut.silenceCut) {
        const r = speechSegments(runtime.analysis.get(id), brand.cut);
        if (r) ranges = r.map((x) => ({ s: x.s, e: Math.min(x.e, m.duration) })).filter((x) => x.e - x.s > 0.05);
      }
      const kept = ranges.reduce((a, r) => a + r.e - r.s, 0);
      removed += Math.max(0, m.duration - kept);
      for (const r of ranges) segs.push(mediaSegment(id, r.s, r.e, { speed: Number(brand.cut.speed) || 1 }));
    }
    ctx.apply('자동 컷 편집', (p) => {
      p.segments = segs;
    });
    ctx.log(`컷 ${segs.length}개 · ${removed.toFixed(1)}초 제거`);
  },
};
