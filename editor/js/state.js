// 앱 상태 + 이벤트 + 실행취소(undo/redo)
//
// project 구조 (순수 JSON — 저장/undo 가 쉬움)
// {
//   name, aspect(null=브랜드 기본), hookText,
//   media:    { [id]: { id, name, kind:'video'|'audio', duration, width, height } },
//   segments: [ { id, type:'media', mediaId, in, out, zoom, panX, panY, speed, gainDb, muted }
//             | { id, type:'card', kind:'intro'|'outro', duration, text } ],   // 영상 트랙 (순서대로 이어붙임)
//   captions: [ { id, mediaId, s, e, text } ],   // 자막 — "원본 영상 시간" 기준이라 컷을 바꿔도 싱크 유지
//   overlays: [ { id, kind:'hook'|'text', text, start, end, y } ],  // 타임라인 시간 기준
//   music:    [ { id, mediaId, start, in, duration, volume, loop, fadeIn } ],
// }
import { uid } from './util.js';

const listeners = new Map();

export function emptyProject() {
  return {
    version: 1,
    id: uid('p'),
    name: '새 영상',
    aspect: null,
    hookText: '',
    media: {},
    segments: [],
    captions: [],
    overlays: [],
    music: [],
  };
}

export function migrateProject(p) {
  const base = emptyProject();
  for (const k of Object.keys(base)) if (p[k] === undefined) p[k] = base[k];
  return p;
}

export const store = {
  project: null,
  brand: null,
  brands: [],
  selection: null, // { type:'segment'|'caption'|'overlay'|'music', id }
  time: 0,
  playing: false,
  busy: false,
  undoStack: [],
  redoStack: [],
  _soft: { key: null, at: 0 },

  on(evt, fn) {
    if (!listeners.has(evt)) listeners.set(evt, new Set());
    listeners.get(evt).add(fn);
  },
  emit(evt, data) {
    const set = listeners.get(evt);
    if (!set) return;
    for (const fn of set) {
      try {
        fn(data || {});
      } catch (e) {
        console.error(e);
      }
    }
  },

  // 변경 전 스냅샷 저장
  checkpoint() {
    this.undoStack.push(JSON.stringify(this.project));
    if (this.undoStack.length > 150) this.undoStack.shift();
    this.redoStack.length = 0;
    this._soft.key = null;
    this.emit('history');
  },
  commit(fn, source) {
    this.checkpoint();
    fn(this.project);
    this.changed(source);
  },
  // 슬라이더/타이핑처럼 연속 입력: 같은 key 로 1초 안에 들어온 변경은 undo 한 번으로 묶음
  softCommit(key, fn, source) {
    const now = performance.now();
    if (this._soft.key !== key || now - this._soft.at > 1000) {
      this.checkpoint();
      this._soft.key = key;
    }
    this._soft.at = now;
    fn(this.project);
    this.changed(source);
  },
  changed(source) {
    this.emit('project', { source });
  },
  undo() {
    if (!this.undoStack.length) return;
    this.redoStack.push(JSON.stringify(this.project));
    this.project = JSON.parse(this.undoStack.pop());
    this._soft.key = null;
    this.fixSelection();
    this.changed('history');
    this.emit('history');
  },
  redo() {
    if (!this.redoStack.length) return;
    this.undoStack.push(JSON.stringify(this.project));
    this.project = JSON.parse(this.redoStack.pop());
    this._soft.key = null;
    this.fixSelection();
    this.changed('history');
    this.emit('history');
  },
  replaceProject(p) {
    this.project = migrateProject(p);
    this.undoStack = [];
    this.redoStack = [];
    this.selection = null;
    this.time = 0;
    this.changed('load');
    this.emit('history');
    this.emit('selection');
  },

  select(sel) {
    this.selection = sel;
    this.emit('selection');
  },
  fixSelection() {
    if (this.selection && !findItem(this.project, this.selection)) {
      this.selection = null;
      this.emit('selection');
    }
  },
  setTime(t) {
    this.time = t;
    this.emit('time');
  },
  brandChanged(source) {
    this.emit('brand', { source });
  },
};

export function findItem(project, sel) {
  if (!sel || !project) return null;
  const list = {
    segment: project.segments,
    caption: project.captions,
    overlay: project.overlays,
    music: project.music,
  }[sel.type];
  return list ? list.find((x) => x.id === sel.id) : null;
}
