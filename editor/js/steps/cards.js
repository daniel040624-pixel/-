// 4. 인트로/아웃트로 카드
import { uid } from '../util.js';

export default {
  id: 'cards',
  label: '인트로 · 아웃트로',
  toggle: ['intro.enabled', 'outro.enabled'],
  desc: '브랜드 색 카드로 시작/끝을 통일합니다',
  run(ctx) {
    const { brand } = ctx;
    ctx.apply('인트로/아웃트로', (p) => {
      p.segments = p.segments.filter((s) => s.type !== 'card');
      if (brand.intro.enabled) p.segments.unshift({ id: uid('s'), type: 'card', kind: 'intro', duration: brand.intro.duration, text: '' });
      if (brand.outro.enabled) p.segments.push({ id: uid('s'), type: 'card', kind: 'outro', duration: brand.outro.duration, text: '' });
    });
  },
};
