// 캔버스 텍스트: 줄바꿈 · *강조* 마크업 · 키워드 하이라이트 · 외곽선/박스 그리기
import { hexToRgba } from './util.js';

export const fontStr = (weight, px, family) =>
  `${weight} ${Math.round(px)}px "${family}", "Pretendard", "Noto Sans KR", sans-serif`;

// "오늘은 *정말* 중요한 꿀팁" → 단어 배열 [{ runs:[{t,hl}] }]
export function parseRich(text, keywords = []) {
  const paragraphs = [];
  for (const para of String(text || '').split('\n')) {
    const runs = [];
    let hl = false;
    let buf = '';
    for (const ch of para) {
      if (ch === '*') {
        if (buf) runs.push({ t: buf, hl });
        buf = '';
        hl = !hl;
      } else buf += ch;
    }
    if (buf) runs.push({ t: buf, hl });
    // 공백 기준으로 단어 나누기 (단어 안에 강조/비강조가 섞일 수 있음)
    const words = [];
    let cur = [];
    for (const r of runs) {
      const parts = r.t.split(/(\s+)/);
      for (const p of parts) {
        if (!p) continue;
        if (/^\s+$/.test(p)) {
          if (cur.length) words.push({ runs: cur });
          cur = [];
        } else cur.push({ t: p, hl: r.hl });
      }
    }
    if (cur.length) words.push({ runs: cur });
    if (keywords.length) {
      for (const w of words) {
        const whole = w.runs.map((r) => r.t).join('');
        if (!w.runs.some((r) => r.hl) && keywords.some((k) => k && whole.includes(k))) {
          w.runs = [{ t: whole, hl: true }];
        }
      }
    }
    paragraphs.push(words);
  }
  return paragraphs;
}

function measureWord(ctx, w) {
  return w.runs.reduce((a, r) => a + ctx.measureText(r.t).width, 0);
}

export function wrap(ctx, paragraphs, maxW) {
  const space = ctx.measureText(' ').width;
  const lines = [];
  for (const words of paragraphs) {
    let line = { words: [], width: 0 };
    for (const w0 of words) {
      const pieces = [];
      let w = { runs: w0.runs, width: measureWord(ctx, w0) };
      // 너무 긴 단어는 글자 단위로 쪼갬
      if (w.width > maxW) {
        let acc = [];
        let accW = 0;
        for (const r of w.runs) {
          for (const ch of r.t) {
            const cw = ctx.measureText(ch).width;
            if (accW + cw > maxW && acc.length) {
              pieces.push({ runs: acc, width: accW });
              acc = [];
              accW = 0;
            }
            const last = acc[acc.length - 1];
            if (last && last.hl === r.hl) last.t += ch;
            else acc.push({ t: ch, hl: r.hl });
            accW += cw;
          }
        }
        if (acc.length) pieces.push({ runs: acc, width: accW });
      } else pieces.push(w);
      for (const p of pieces) {
        const add = line.words.length ? space + p.width : p.width;
        if (line.words.length && line.width + add > maxW) {
          lines.push(line);
          line = { words: [p], width: p.width };
        } else {
          line.words.push(p);
          line.width += add;
        }
      }
    }
    if (line.words.length) lines.push(line);
  }
  return { lines, space };
}

// 텍스트 블록 그리기. 원점(0,0) = 블록 중앙
// style: { family, weight, px, color, hl, strokeColor, strokeW(px), shadow, box, boxColor, boxAlpha, maxW, lineGap, keywords }
export function drawTextBlock(ctx, text, st) {
  ctx.font = fontStr(st.weight, st.px, st.family);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  const { lines, space } = wrap(ctx, parseRich(text, st.keywords || []), st.maxW);
  if (st.maxLines && lines.length > st.maxLines) lines.length = st.maxLines;
  const lh = st.px * (st.lineGap || 1.28);
  const total = lines.length * lh;
  const top = -total / 2;
  const padX = st.px * 0.38;
  const padY = st.px * 0.16;

  if (st.box) {
    ctx.fillStyle = hexToRgba(st.boxColor, st.boxAlpha ?? 1);
    lines.forEach((ln, i) => {
      const y = top + i * lh;
      roundRect(ctx, -ln.width / 2 - padX, y + (lh - st.px) / 2 - padY - st.px * 0.06, ln.width + padX * 2, st.px + padY * 2 + st.px * 0.1, st.px * 0.22);
      ctx.fill();
    });
  }
  const passes = [];
  if (st.strokeW > 0) passes.push('stroke');
  passes.push('fill');
  for (const pass of passes) {
    if (pass === 'stroke') {
      ctx.strokeStyle = st.strokeColor;
      ctx.lineWidth = st.strokeW;
    }
    if (st.shadow && pass === passes[0]) {
      ctx.shadowColor = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur = st.px * 0.18;
      ctx.shadowOffsetY = st.px * 0.06;
    } else {
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
    }
    lines.forEach((ln, i) => {
      const y = top + i * lh + lh / 2;
      let x = -ln.width / 2;
      for (const w of ln.words) {
        for (const r of w.runs) {
          if (pass === 'stroke') ctx.strokeText(r.t, x, y);
          else {
            ctx.fillStyle = r.hl ? st.hl || st.color : st.color;
            ctx.fillText(r.t, x, y);
          }
          x += ctx.measureText(r.t).width;
        }
        x += space;
      }
    });
  }
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  return { height: total, width: Math.max(0, ...lines.map((l) => l.width)) };
}

export function roundRect(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
