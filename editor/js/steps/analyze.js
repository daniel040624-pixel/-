// 1. 오디오 분석 (음량·무음) — 다른 단계들이 이 결과를 사용합니다
import { analyzeMedia } from '../media.js';

export default {
  id: 'analyze',
  label: '오디오 분석',
  desc: '말소리·무음 구간과 음량을 측정합니다',
  async run(ctx) {
    for (const id of ctx.mediaIds) {
      ctx.status(`분석 중: ${ctx.store.project.media[id]?.name}`);
      const a = await analyzeMedia(id);
      if (a.none) ctx.log(`오디오 없음: ${ctx.store.project.media[id]?.name}`, 'warn');
    }
  },
};
