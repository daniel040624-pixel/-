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

// Whisper chunks [{ text, timestamp:[s,e] }] → captions
export function chunksToCaptions(chunks, mediaId, capStyle, duration) {
  const out = [];
  chunks.forEach((c, i) => {
    let [s, e] = c.timestamp || [];
    if (s == null) return;
    if (e == null) e = chunks[i + 1]?.timestamp?.[0] ?? duration;
    const text = (c.text || '').trim();
    if (!text || e <= s) return;
    const pieces = splitText(text, capStyle.maxChars, capStyle.maxLines);
    const total = pieces.reduce((a, p) => a + charLen(p), 0) || 1;
    let t = s;
    for (const p of pieces) {
      const d = (e - s) * (charLen(p) / total);
      out.push({ id: uid('c'), mediaId, s: t, e: t + d, text: p });
      t += d;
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
