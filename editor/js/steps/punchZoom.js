// 3. 펀치인 줌 — 같은 영상의 점프컷마다 확대/원본을 번갈아 리듬감 부여
export default {
  id: 'punchZoom',
  label: '펀치인 줌',
  toggle: 'cut.punchZoom',
  desc: '점프컷마다 줌을 교차해 지루함을 줄입니다',
  run(ctx) {
    const { brand } = ctx;
    if (!brand.cut.punchZoom) return;
    let n = 0;
    ctx.apply('펀치인 줌', (p) => {
      let prev = null;
      let alt = false;
      for (const s of p.segments) {
        if (s.type !== 'media') {
          prev = null;
          continue;
        }
        alt = prev && prev.mediaId === s.mediaId ? !alt : false;
        s.zoom = alt ? brand.cut.zoomAmount : 1;
        if (alt) n++;
        prev = s;
      }
    });
    ctx.log(`펀치인 ${n}곳`);
  },
};
