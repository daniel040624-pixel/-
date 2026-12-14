// 자동 편집 실행기 — steps/index.js 의 단계를 순서대로 실행
import { STEPS } from './steps/index.js';

let running = false;

export function isRunning() {
  return running;
}

export async function runAutoEdit(store, mediaIds, { log, status, only } = {}) {
  if (running) throw new Error('이미 자동 편집이 진행 중입니다');
  const ids = mediaIds.filter((id) => store.project.media[id]?.kind === 'video');
  if (!ids.length) throw new Error('편집할 영상이 없습니다');
  running = true;
  store.busy = true;
  store.emit('busy');
  const ctx = {
    store,
    brand: store.brand,
    mediaIds: ids,
    apply: (label, fn) => store.commit(fn, 'auto'),
    log: (m, kind) => log?.(m, kind),
    status: (m) => status?.(m),
  };
  try {
    for (const step of STEPS) {
      if (only && !only.includes(step.id)) continue;
      ctx.status(step.label);
      try {
        await step.run(ctx);
      } catch (err) {
        console.error(err);
        ctx.log(`${step.label} 실패: ${err.message}`, 'error');
      }
    }
    ctx.status('완료');
  } finally {
    running = false;
    store.busy = false;
    store.emit('busy');
  }
}
