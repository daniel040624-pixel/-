// 자막 데이터 처리: AI 인식 결과 → 자막 단위로 나누기, SRT 가져오기/내보내기
import { uid } from './util.js';
import { captionPieces, layout, itemAt, srcTime } from './model.js';

const charLen = (s) => s.replace(/\s/g, '').length;

// 긴 문장을 (maxChars × maxLines) 이하 단위로 쪼갬
export function splitText(text, maxChars, maxLines) {
  const limit = Math.max(4, maxChars * maxLines);
  const sentences = text.split(/(?<=[.!?。…,])\s+/).filter(Boolean);
  const units = [];
  for (const sentence of sentences) {
    let cur = '';
    for (const w of sentence.split(/\s+/).filter(Boolean)) {
      const cand = cur ? `${cur} ${w}` : w;
      if (cur && charLen(cand) > limit) {
        units.push(cur);
        cur = w;
      } else cur = cand;
    }
    if (cur) units.push(cur);
  }
  // 끝 문장부호 정리 (쉼표/마침표는 자막에서 빼는 편이 깔끔)
  return units.map((u) => u.replace(/[,.]$/, '').trim()).filter(Boolean);
}

// Whisper 의 구간 시간은 몇 초 단위로 거칠어서(예: 0~7초) 자막이 말보다 먼저 뜨거나 일찍 사라집니다.
// 오디오 분석으로 찾은 실제 말소리 구간(speech: [{s,e}])에 각 구간의 시작·끝을 맞춥니다.
// 반환: 구간마다 그 안의 말소리 조각 목록 [{s,e}] (자막을 말소리 시간에만 나눠 배치하는 데 사용)
const SNAP_TOL = 2; // 초

export function snapToSpeech(spans, speech) {
  const own = spans.map(() => []);
  if (speech && speech.length) {
    // 말소리 조각마다 가장 많이 겹치는 Whisper 구간에 배정
    for (const r of speech) {
      let best = -1;
      let bestOv = 0;
      spans.forEach(([s, e], i) => {
        const ov = Math.min(e + SNAP_TOL, r.e) - Math.max(s - SNAP_TOL, r.s);
        if (ov > bestOv) {
          bestOv = ov;
          best = i;
        }
      });
      if (best < 0) continue;
      // Whisper 시간이 틀려도 몇 초 안쪽이라고 보고, 그보다 멀리 이어지는 긴 말소리는 잘라 씀
      const [s, e] = spans[best];
      const piece = { s: Math.max(r.s, s - SNAP_TOL), e: Math.min(r.e, e + SNAP_TOL) };
      if (piece.e - piece.s > 0.05) own[best].push(piece);
    }
  }
  const out = spans.map(([s, e], i) => {
    if (own[i].length) return own[i];
    // 배정된 조각이 없으면(긴 말이 두 구간에 걸친 경우 등) 구간과 겹치는 부분만 사용
    const clip = (speech || [])
      .map((r) => ({ s: Math.max(s, r.s), e: Math.min(e, r.e) }))
      .filter((r) => r.e - r.s > 0.05);
    return clip.length ? clip : [{ s, e }];
  });
  // 앞 구간과 겹치지 않게 정리
  for (let i = 1; i < out.length; i++) {
    const prev = out[i - 1];
    const cur = out[i];
    const pe = prev[prev.length - 1];
    if (cur[0].s < pe.e) {
      const mid = (Math.max(cur[0].s, prev[0].s) + Math.min(pe.e, cur[cur.length - 1].e)) / 2;
      pe.e = Math.max(prev[0].s + 0.05, Math.min(pe.e, mid));
      cur[0].s = Math.max(cur[0].s, pe.e);
      if (cur[0].e <= cur[0].s) cur[0].e = cur[0].s + 0.05;
    }
  }
  return out;
}

// 말소리 조각 목록에서 "말한 시간"의 비율 f(0~1) 위치를 실제 시간으로 변환
// atStart: 조각 경계에 떨어지면 다음 조각의 시작을 사용 (자막이 쉬는 구간에서 시작하지 않도록)
function timeAt(ranges, f, atStart) {
  const total = ranges.reduce((a, r) => a + (r.e - r.s), 0);
  let left = f * total;
  for (let i = 0; i < ranges.length; i++) {
    const d = ranges[i].e - ranges[i].s;
    if (left < d - 1e-6 || (!atStart && left <= d + 1e-6) || i === ranges.length - 1) return ranges[i].s + Math.min(left, d);
    left -= d;
  }
  return ranges[ranges.length - 1].e;
}

// Whisper chunks [{ text, timestamp:[s,e] }] → captions
// speech: 오디오 분석으로 찾은 말소리 구간 (없으면 Whisper 시간을 그대로 사용)
export function chunksToCaptions(chunks, mediaId, capStyle, duration, speech = null) {
  const spans = [];
  chunks.forEach((c, i) => {
    let [s, e] = c.timestamp || [];
    if (s == null) return;
    if (e == null) e = chunks[i + 1]?.timestamp?.[0] ?? duration;
    const text = (c.text || '').trim();
    if (!text || e <= s) return;
    spans.push({ s, e, text });
  });
  const snapped = snapToSpeech(spans.map((x) => [x.s, x.e]), speech);
  const out = [];
  spans.forEach((span, i) => {
    const ranges = snapped[i];
    const pieces = splitText(span.text, capStyle.maxChars, capStyle.maxLines);
    const total = pieces.reduce((a, p) => a + charLen(p), 0) || 1;
    let acc = 0;
    for (const p of pieces) {
      const f0 = acc / total;
      acc += charLen(p);
      const s = timeAt(ranges, f0, true);
      const e = Math.max(s + 0.2, timeAt(ranges, acc / total, false));
      out.push({ id: uid('c'), mediaId, s, e, text: p });
    }
  });
  return out;
}

// ── SRT ────────────────────────────────────────────────
const srtTime = (t) => {
  const ms = Math.max(0, Math.round(t * 1000));
  const hh = Math.floor(ms / 3600000);
  const mm = Math.floor((ms % 3600000) / 60000);
  const ss = Math.floor((ms % 60000) / 1000);
  const mmm = ms % 1000;
  const p = (n, l = 2) => String(n).padStart(l, '0');
  return `${p(hh)}:${p(mm)}:${p(ss)},${p(mmm, 3)}`;
};

export function toSRT(project) {
  return captionPieces(project)
    .map((p, i) => `${i + 1}\n${srtTime(p.t0)} --> ${srtTime(p.t1)}\n${p.cap.text.replace(/\*/g, '')}\n`)
    .join('\n');
}

const parseT = (s) => {
  const m = s.trim().match(/(\d+):(\d+):(\d+)[,.](\d+)/);
  if (!m) return NaN;
  return +m[1] * 3600 + +m[2] * 60 + +m[3] + +m[4].padEnd(3, '0').slice(0, 3) / 1000;
};

export function parseSRT(text) {
  const out = [];
  for (const block of text.replace(/\r/g, '').split(/\n\n+/)) {
    const lines = block.trim().split('\n');
    const ti = lines.findIndex((l) => l.includes('-->'));
    if (ti < 0) continue;
    const [a, b] = lines[ti].split('-->');
    const s = parseT(a);
    const e = parseT(b);
    const t = lines.slice(ti + 1).join('\n').trim();
    if (isFinite(s) && isFinite(e) && t) out.push({ s, e, text: t });
  }
  return out;
}

// SRT(타임라인 시간) → 원본 시간 기준 자막으로 변환
export function srtToCaptions(project, entries) {
  const L = layout(project);
  const out = [];
  for (const en of entries) {
    const it = itemAt(L, (en.s + en.e) / 2);
    if (!it || it.seg.type !== 'media') continue;
    const s = srcTime(it, Math.max(en.s, it.t0));
    const e = srcTime(it, Math.min(en.e, it.t1));
    out.push({ id: uid('c'), mediaId: it.seg.mediaId, s, e: Math.max(e, s + 0.2), text: en.text });
  }
  return out;
}
