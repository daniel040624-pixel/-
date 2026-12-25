// 7. 자동 자막 — 브라우저 안 Whisper 로 음성 인식 후 브랜드 자막 규칙(글자수/줄수)으로 분할
import { getPcm, runtime } from '../media.js';
import { transcribe } from '../transcribe.js';
import { chunksToCaptions } from '../captions.js';
import { speechSegments } from '../analysis.js';

export default {
  id: 'captions',
  label: '자동 자막 (AI)',
  toggle: 'autoCaptions.enabled',
  desc: '음성을 인식해 자막을 만듭니다 (첫 실행 시 모델 다운로드)',
  async run(ctx) {
    const { brand, store } = ctx;
    if (!brand.autoCaptions.enabled) return;
    for (const id of ctx.mediaIds) {
      if (runtime.analysis.get(id)?.none) continue;
      const m = store.project.media[id];
      ctx.status(`자막 준비: ${m.name}`);
      const pcm = await getPcm(id);
      if (!pcm) continue;
      const chunks = await transcribe(pcm, {
        model: brand.autoCaptions.model,
        language: brand.autoCaptions.language,
        onProgress: (type, d) => {
          if (type === 'status') ctx.status(d);
          else if (d && d.progress != null) ctx.status(`모델 다운로드 ${Math.round(d.progress)}% · ${d.file || ''}`);
        },
      });
      // 자막 시작·끝을 실제 말소리 구간에 맞춤 (Whisper 시간은 몇 초 단위로 거칢)
      let speech = speechSegments(runtime.analysis.get(id), { ...brand.cut, padding: 0.05, minClip: 0 });
      // 말소리 구간을 못 찾아 영상 전체가 한 덩어리로 나오면 맞출 정보가 없으므로 Whisper 시간을 그대로 씀
      if (speech && speech.length === 1 && speech[0].e - speech[0].s > 0.9 * m.duration) speech = null;
      const caps = chunksToCaptions(chunks, id, brand.captions, m.duration, speech);
      ctx.apply('자동 자막', (p) => {
        p.captions = p.captions.filter((c) => c.mediaId !== id).concat(caps);
      });
      ctx.log(`자막 ${caps.length}개 생성: ${m.name}`);
    }
  },
};
