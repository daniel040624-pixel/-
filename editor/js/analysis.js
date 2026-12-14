// 무음 감지 → 남길 구간(말하는 구간) 계산
export function thresholdFor(a, cut) {
  return cut.thresholdMode === 'manual' ? cut.thresholdDb : a.autoThreshold;
}

export function speechSegments(a, cut) {
  if (!a || a.none || !a.db) return null;
  const th = thresholdFor(a, cut);
  const fd = a.frameDur;
  const db = a.db;
  const n = db.length;
  const dur = a.duration;

  // 1) 소리가 나는 연속 구간
  const runs = [];
  let start = -1;
  for (let i = 0; i <= n; i++) {
    const v = i < n && db[i] > th;
    if (v && start < 0) start = i;
    else if (!v && start >= 0) {
      runs.push([start * fd, i * fd]);
      start = -1;
    }
  }
  if (!runs.length) return [{ s: 0, e: dur }];

  // 2) 짧은 쉼(minSilence 미만)은 이어붙임
  const merged = [runs[0].slice()];
  for (let i = 1; i < runs.length; i++) {
    const last = merged[merged.length - 1];
    if (runs[i][0] - last[1] < cut.minSilence) last[1] = runs[i][1];
    else merged.push(runs[i].slice());
  }

  // 3) 딸깍 소리 같은 아주 짧은 잡음 제거
  const voiced = merged.filter(([s, e]) => e - s >= 0.12);
  if (!voiced.length) return [{ s: 0, e: dur }];

  // 4) 앞뒤 여유 + 최소 길이 보장
  const out = [];
  for (let [s, e] of voiced) {
    s = Math.max(0, s - cut.padding);
    e = Math.min(dur, e + cut.padding);
    if (e - s < cut.minClip) {
      const mid = (s + e) / 2;
      s = Math.max(0, mid - cut.minClip / 2);
      e = Math.min(dur, mid + cut.minClip / 2);
    }
    const last = out[out.length - 1];
    if (last && s <= last.e + 0.02) last.e = Math.max(last.e, e);
    else out.push({ s, e });
  }
  return out;
}
