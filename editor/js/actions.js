// 사용자 동작 모음 — UI(버튼·단축키)는 여기 함수만 호출합니다
import { store, findItem, emptyProject } from './state.js';
import { splitAt, toSource, totalDuration, mediaSegment, layout } from './model.js';
import { importFile, analyzeMedia, runtime } from './media.js';
import { runAutoEdit, isRunning } from './pipeline.js';
import { idb } from './storage.js';
import { brandAssetIds } from './brand.js';
import { uid, toast, clone } from './util.js';

export function createActions(player) {
  const log = (msg, kind = 'info') => store.emit('log', { msg, kind });
  const status = (msg) => store.emit('status', msg);

  const A = {
    log,
    status,
    find: (sel) => findItem(store.project, sel),

    split() {
      let made = null;
      store.commit((p) => {
        made = splitAt(p, store.time);
      });
      if (!made) {
        store.undoStack.pop();
        toast('영상 클립 위에서만 자를 수 있습니다', 'warn');
        return;
      }
      store.select({ type: 'segment', id: made.id });
    },

    deleteSelection() {
      const sel = store.selection;
      if (!sel || !A.find(sel)) return;
      const key = { segment: 'segments', caption: 'captions', overlay: 'overlays', music: 'music' }[sel.type];
      store.commit((p) => {
        p[key] = p[key].filter((x) => x.id !== sel.id);
      });
      store.select(null);
      player.seek(Math.min(store.time, totalDuration(store.project)));
    },

    addText() {
      const o = { id: uid('o'), kind: 'text', text: '텍스트를 입력하세요', start: store.time, end: store.time + 2.5, y: 40 };
      store.commit((p) => p.overlays.push(o));
      store.select({ type: 'overlay', id: o.id });
    },

    addHook() {
      const b = store.brand.hook;
      const o = { id: uid('o'), kind: 'hook', text: store.project.hookText || '후킹 문구', start: store.time, end: store.time + b.duration, y: b.y };
      store.commit((p) => p.overlays.push(o));
      store.select({ type: 'overlay', id: o.id });
    },

    addCaption() {
      const loc = toSource(store.project, store.time);
      if (!loc) return toast('영상 클립 위에서 자막을 추가하세요', 'warn');
      const c = { id: uid('c'), mediaId: loc.mediaId, s: loc.src, e: Math.min(loc.src + 2, loc.it.seg.out), text: '자막' };
      store.commit((p) => p.captions.push(c));
      store.select({ type: 'caption', id: c.id });
    },

    moveSegment(id, dir) {
      store.commit((p) => {
        const i = p.segments.findIndex((s) => s.id === id);
        const j = i + dir;
        if (i < 0 || j < 0 || j >= p.segments.length) return;
        [p.segments[i], p.segments[j]] = [p.segments[j], p.segments[i]];
      });
    },

    duplicateSegment(id) {
      store.commit((p) => {
        const i = p.segments.findIndex((s) => s.id === id);
        if (i >= 0) p.segments.splice(i + 1, 0, { ...clone(p.segments[i]), id: uid('s') });
      });
    },

    async importFiles(files, { auto = false } = {}) {
      const added = [];
      for (const f of files) {
        try {
          status(`가져오는 중: ${f.name}`);
          const m = await importFile(f);
          store.commit((p) => {
            p.media[m.id] = m;
          });
          added.push(m);
          log(`가져옴: ${m.name} (${m.duration.toFixed(1)}초)`);
          analyzeMedia(m.id).then(() => store.changed('analysis'));
        } catch (err) {
          log(err.message, 'error');
          toast(err.message, 'error');
        }
      }
      status('');
      const videos = added.filter((m) => m.kind === 'video');
      if (auto && videos.length) await A.autoEdit(videos.map((m) => m.id));
      return added;
    },

    appendToTimeline(mediaId) {
      const m = store.project.media[mediaId];
      if (!m) return;
      if (m.kind === 'audio') return A.addMusic(mediaId);
      store.commit((p) => {
        const outroIdx = p.segments.findIndex((s) => s.type === 'card' && s.kind === 'outro');
        const seg = mediaSegment(mediaId, 0, m.duration);
        if (outroIdx >= 0) p.segments.splice(outroIdx, 0, seg);
        else p.segments.push(seg);
      });
    },

    addMusic(mediaId) {
      const m = store.project.media[mediaId];
      const total = totalDuration(store.project) || m.duration;
      store.commit((p) => {
        p.music.push({ id: uid('a'), mediaId, start: 0, in: 0, duration: total, volume: store.brand.audio.bgmVolume, loop: true, fadeIn: 0.5 });
      });
    },

    removeMedia(mediaId) {
      store.commit((p) => {
        delete p.media[mediaId];
        p.segments = p.segments.filter((s) => s.mediaId !== mediaId);
        p.captions = p.captions.filter((c) => c.mediaId !== mediaId);
        p.music = p.music.filter((m) => m.mediaId !== mediaId);
      });
      store.fixSelection();
    },

    async autoEdit(mediaIds, opts = {}) {
      if (isRunning()) return toast('자동 편집이 이미 진행 중입니다', 'warn');
      const ids = mediaIds || Object.values(store.project.media).filter((m) => m.kind === 'video').map((m) => m.id);
      if (!ids.length) return toast('먼저 영상을 넣어주세요', 'warn');
      player.pause();
      log(`▶ 자동 편집 시작 · 브랜드 "${store.brand.name}"`);
      try {
        await runAutoEdit(store, ids, { log, status, only: opts.only });
        player.seek(0);
        log('✔ 자동 편집 완료 — 타임라인에서 자유롭게 다듬으세요', 'ok');
        toast('자동 편집 완료', 'ok');
      } catch (err) {
        log(err.message, 'error');
        toast(err.message, 'error');
      }
    },

    async newProject() {
      if (!confirm('현재 프로젝트를 닫고 새로 시작할까요? (브랜드 설정은 유지됩니다)')) return;
      player.reset();
      const keep = brandAssetIds(store.brands);
      for (const id of Object.keys(store.project.media)) {
        if (keep.has(id)) continue;
        const u = runtime.urls.get(id);
        if (u) URL.revokeObjectURL(u);
        runtime.urls.delete(id);
        runtime.analysis.delete(id);
        runtime.pcm.delete(id);
        await idb.del('blobs', id);
        await idb.del('analysis', id);
      }
      store.replaceProject(emptyProject());
      player.seek(0);
    },

    exportJSON() {
      return JSON.stringify({ project: store.project, brand: store.brand }, null, 2);
    },
  };
  return A;
}

