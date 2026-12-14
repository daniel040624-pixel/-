// 5. 후킹 타이틀 — 첫 장면 상단에 고정 문구
import { uid } from '../util.js';

export default {
  id: 'hook',
  label: '후킹 타이틀',
  toggle: 'hook.enabled',
  desc: '첫 몇 초 동안 상단에 브랜드 스타일 제목을 띄웁니다',
  run(ctx) {
    const { brand, store } = ctx;
    const text = (store.project.hookText || '').trim();
    ctx.apply('후킹 타이틀', (p) => {
      p.overlays = p.overlays.filter((o) => o.kind !== 'hook');
      if (!brand.hook.enabled || !text) return;
      const first = p.segments.find((s) => s.type === 'media');
      const start = p.segments[0]?.type === 'card' && p.segments[0].kind === 'intro' ? p.segments[0].duration : 0;
      if (first) p.overlays.push({ id: uid('o'), kind: 'hook', text, start, end: start + brand.hook.duration, y: brand.hook.y });
    });
    if (brand.hook.enabled && !text) ctx.log('후킹 문구가 비어 있어 건너뜀', 'warn');
  },
};
