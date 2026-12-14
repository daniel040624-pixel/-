// 6. 브랜드 BGM — 전체 길이에 깔고, 말할 때는 자동으로 줄어듦(덕킹은 재생 엔진에서)
import { uid } from '../util.js';
import { ensureUrl, probe } from '../media.js';
import { totalDuration } from '../model.js';

export default {
  id: 'bgm',
  label: '브랜드 BGM',
  desc: '브랜드 배경음악을 전체 길이에 맞춰 깝니다',
  async run(ctx) {
    const a = ctx.brand.audio;
    if (!a.bgmAssetId) {
      ctx.log('브랜드 BGM 미지정 → 건너뜀 (브랜드 탭 > 오디오에서 지정)', 'warn');
      return;
    }
    const url = await ensureUrl(a.bgmAssetId);
    if (!url) {
      ctx.log('BGM 파일을 찾을 수 없습니다. 브랜드 탭에서 다시 올려주세요', 'warn');
      return;
    }
    let med = ctx.store.project.media[a.bgmAssetId];
    if (!med) med = { id: a.bgmAssetId, name: a.bgmName || 'BGM', kind: 'audio', ...(await probe(url, 'audio')) };
    const total = totalDuration(ctx.store.project);
    ctx.apply('브랜드 BGM', (p) => {
      p.media[med.id] = med;
      p.music = [{ id: uid('a'), mediaId: med.id, start: 0, in: 0, duration: total, volume: a.bgmVolume, loop: true, fadeIn: 0.5 }];
    });
  },
};
