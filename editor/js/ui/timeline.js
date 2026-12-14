// 타임라인: 영상 · 자막 · 텍스트 · 음악 4개 트랙
// 클릭=선택+이동, 가장자리 드래그=트림, 영상 클립 드래그=순서 변경, 빈 곳/눈금 드래그=스크럽
import { h, clamp, fmtTime } from '../util.js';
import { layout, captionPieces } from '../model.js';
import { runtime } from '../media.js';

const ROWS = [
  { key: 'video', label: '영상', h: 62 },
  { key: 'captions', label: '자막', h: 30 },
  { key: 'overlays', label: '텍스트', h: 30 },
  { key: 'music', label: '음악', h: 34 },
];

export class TimelineUI {
  constructor(root, { store, player, actions }) {
    this.root = root;
    this.store = store;
    this.player = player;
    this.actions = actions;
    this.pps = 40; // pixels per second
    this.autoFit = true;
    root.innerHTML = '';

    this.zoomInput = h('input', { type: 'range', min: 4, max: 400, value: this.pps, oninput: (e) => this.setPps(+e.target.value) });
    this.toolbar = h('div', { class: 'tl-toolbar' },
      h('button', { title: '재생헤드 위치에서 자르기 (S)', onclick: () => actions.split() }, '✂ 자르기'),
      h('button', { title: '선택한 항목 삭제 (Delete)', onclick: () => actions.deleteSelection() }, '삭제'),
      h('span', { class: 'sep' }),
      h('button', { title: '재생헤드에 텍스트 추가', onclick: () => actions.addText() }, '+ 텍스트'),
      h('button', { title: '재생헤드에 후킹 타이틀 추가', onclick: () => actions.addHook() }, '+ 후킹'),
      h('button', { title: '재생헤드에 자막 추가', onclick: () => actions.addCaption() }, '+ 자막'),
      h('div', { class: 'spacer' }),
      h('label', { class: 'zoom' }, '확대', this.zoomInput),
      h('button', { onclick: () => this.fit() }, '전체 맞춤'));

    this.labels = h('div', { class: 'tl-labels' },
      h('div', { class: 'tl-ruler-label' }),
      ...ROWS.map((r) => h('div', { class: 'tl-label', style: { height: r.h + 'px' } }, r.label)));
    this.ruler = h('div', { class: 'tl-ruler' });
    this.rows = {};
    const rowEls = ROWS.map((r) => (this.rows[r.key] = h('div', { class: `tl-row tl-row-${r.key}`, style: { height: r.h + 'px' } })));
    this.playhead = h('div', { class: 'tl-playhead' });
    this.content = h('div', { class: 'tl-content' }, this.ruler, ...rowEls, this.playhead);
    this.scroller = h('div', { class: 'tl-scroll' }, this.content);
    root.append(this.toolbar, h('div', { class: 'tl-body' }, this.labels, this.scroller));

    this.content.addEventListener('pointerdown', (e) => this.onDown(e));
    this.scroller.addEventListener('wheel', (e) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        this.setPps(this.pps * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX);
      }
    }, { passive: false });
    new ResizeObserver(() => this.autoFit ? this.fit() : this.render()).observe(this.scroller);
  }

  total() {
    const L = layout(this.store.project);
    return L.length ? L[L.length - 1].t1 : 0;
  }

  setPps(v, anchorX) {
    const old = this.pps;
    this.pps = clamp(v, 4, 400);
    this.zoomInput.value = this.pps;
    this.autoFit = false;
    if (anchorX != null) {
      const r = this.scroller.getBoundingClientRect();
      const t = (this.scroller.scrollLeft + anchorX - r.left) / old;
      this.render();
      this.scroller.scrollLeft = t * this.pps - (anchorX - r.left);
    } else this.render();
  }

  fit() {
    const total = Math.max(this.total(), 5);
    this.pps = clamp((this.scroller.clientWidth - 30) / total, 4, 400);
    this.zoomInput.value = this.pps;
    this.autoFit = true;
    this.render();
  }

  // ── 그리기 ─────────────────────────────
  render() {
    const p = this.store.project;
    const L = layout(p);
    const total = L.length ? L[L.length - 1].t1 : 0;
    const extra = Math.max(0, ...p.music.map((m) => m.start + m.duration), ...p.overlays.map((o) => o.end));
    const span = Math.max(total, extra);
    const width = Math.max(this.scroller.clientWidth - 2, span * this.pps + 40);
    this.content.style.width = width + 'px';
    this.renderRuler(width);

    const sel = this.store.selection;
    const isSel = (type, id) => (sel && sel.type === type && sel.id === id ? ' selected' : '');
    const pps = this.pps;
    const box = (x0, x1) => ({ left: x0 * pps + 'px', width: Math.max(3, (x1 - x0) * pps) + 'px' });
    const handles = () => [h('i', { class: 'handle l', 'data-edge': 'l' }), h('i', { class: 'handle r', 'data-edge': 'r' })];

    // 영상
    const vr = this.rows.video;
    vr.replaceChildren(...L.map((it) => {
      const s = it.seg;
      const w = (it.t1 - it.t0) * pps;
      const label = s.type === 'card' ? (s.kind === 'intro' ? '인트로' : '아웃트로') : p.media[s.mediaId]?.name || '영상';
      const tags = [];
      if (s.type === 'media') {
        if ((s.zoom || 1) > 1.001) tags.push(`${Math.round(s.zoom * 100)}%`);
        if ((s.speed || 1) !== 1) tags.push(`${s.speed}x`);
        if (s.muted) tags.push('음소거');
      }
      return h('div', { class: `clip clip-${s.type}${isSel('segment', s.id)}`, style: box(it.t0, it.t1), 'data-type': 'segment', 'data-id': s.id, title: `${label} · ${fmtTime(it.t1 - it.t0)}` },
        s.type === 'media' ? this.wave(s, w) : null,
        h('span', { class: 'clip-label' }, label, tags.length ? h('em', {}, ' ' + tags.join(' · ')) : null),
        ...handles());
    }));

    // 자막
    this.rows.captions.replaceChildren(...captionPieces(p, L).map((pc) =>
      h('div', { class: `clip clip-caption${isSel('caption', pc.cap.id)}`, style: box(pc.t0, pc.t1), 'data-type': 'caption', 'data-id': pc.cap.id, title: pc.cap.text },
        h('span', { class: 'clip-label' }, pc.cap.text.replace(/\*/g, '')), ...handles())));

    // 텍스트 오버레이
    this.rows.overlays.replaceChildren(...p.overlays.map((o) =>
      h('div', { class: `clip clip-overlay clip-${o.kind}${isSel('overlay', o.id)}`, style: box(o.start, o.end), 'data-type': 'overlay', 'data-id': o.id, title: o.text },
        h('span', { class: 'clip-label' }, (o.kind === 'hook' ? '★ ' : 'T ') + o.text), ...handles())));

    // 음악
    this.rows.music.replaceChildren(...p.music.map((m) =>
      h('div', { class: `clip clip-music${isSel('music', m.id)}`, style: box(m.start, m.start + m.duration), 'data-type': 'music', 'data-id': m.id },
        h('span', { class: 'clip-label' }, '♪ ' + (p.media[m.mediaId]?.name || '음악') + ` · ${Math.round(m.volume * 100)}%`), ...handles())));

    this.updatePlayhead();
  }

  renderRuler(width) {
    const steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
    const step = steps.find((s) => s * this.pps >= 64) || 600;
    const kids = [];
    for (let t = 0; t * this.pps < width; t += step) {
      kids.push(h('span', { class: 'tick', style: { left: t * this.pps + 'px' } }, fmtTime(t, step < 1)));
    }
    this.ruler.replaceChildren(...kids);
  }

  wave(s, w) {
    const a = runtime.analysis.get(s.mediaId);
    if (!a || !a.db) return null;
    const cw = Math.min(4000, Math.max(1, Math.floor(w)));
    const c = h('canvas', { class: 'wave', width: cw, height: 40 });
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(255,255,255,.38)';
    const i0 = s.in / a.frameDur;
    const per = (s.out - s.in) / a.frameDur / cw;
    for (let x = 0; x < cw; x += 2) {
      let m = -100;
      const k0 = Math.floor(i0 + x * per);
      const k1 = Math.max(k0 + 1, Math.floor(i0 + (x + 2) * per));
      for (let k = k0; k < k1 && k < a.db.length; k++) if (a.db[k] > m) m = a.db[k];
      const v = clamp((m + 60) / 55, 0, 1);
      const bh = Math.max(1, v * 38);
      g.fillRect(x, 20 - bh / 2, 1.4, bh);
    }
    return c;
  }

  updatePlayhead() {
    const x = this.store.time * this.pps;
    this.playhead.style.transform = `translateX(${x}px)`;
    if (this.store.playing) {
      const sl = this.scroller.scrollLeft;
      const w = this.scroller.clientWidth;
      if (x < sl || x > sl + w - 40) this.scroller.scrollLeft = x - 60;
    }
  }

  // ── 마우스 조작 ─────────────────────────────
  timeAt(clientX) {
    const r = this.content.getBoundingClientRect();
    return Math.max(0, (clientX - r.left) / this.pps);
  }

  snapCandidates() {
    const L = layout(this.store.project);
    const c = [0, this.store.time];
    for (const it of L) c.push(it.t0, it.t1);
    return c;
  }

  snap(t, cands) {
    let best = t;
    let bd = 8 / this.pps;
    for (const c of cands) {
      const d = Math.abs(c - t);
      if (d < bd) {
        bd = d;
        best = c;
      }
    }
    return best;
  }

  drag(move, up) {
    const mv = (e) => move(e);
    const u = (e) => {
      window.removeEventListener('pointermove', mv);
      window.removeEventListener('pointerup', u);
      up?.(e);
    };
    window.addEventListener('pointermove', mv);
    window.addEventListener('pointerup', u);
  }

  onDown(e) {
    if (e.button !== 0) return;
    e.preventDefault();
    const clip = e.target.closest('.clip');
    if (!clip) {
      this.store.select(null);
      const move = (ev) => this.player.seek(this.timeAt(ev.clientX));
      move(e);
      this.drag(move);
      return;
    }
    const type = clip.dataset.type;
    const id = clip.dataset.id;
    const edge = e.target.dataset.edge;
    this.store.select({ type, id });
    const obj0 = this.actions.find({ type, id });
    if (!obj0) return;
    const orig = JSON.parse(JSON.stringify(obj0));
    const startX = e.clientX;
    const cands = this.snapCandidates();
    let started = false;
    const reorder = type === 'segment' && !edge;

    const move = (ev) => {
      const dx = ev.clientX - startX;
      if (!started) {
        if (Math.abs(dx) < 4) return;
        started = true;
        if (!reorder) this.store.checkpoint();
      }
      if (reorder) {
        clip.style.transform = `translateX(${dx}px)`;
        clip.classList.add('dragging');
        return;
      }
      const o = this.actions.find({ type, id });
      if (o) this.applyDrag(type, o, orig, edge, dx / this.pps, cands);
    };
    const up = (ev) => {
      if (!started) {
        this.player.seek(this.timeAt(ev.clientX));
        return;
      }
      if (reorder) this.dropReorder(id, this.timeAt(ev.clientX));
    };
    this.drag(move, up);
  }

  applyDrag(type, o, orig, edge, dt, cands) {
    const p = this.store.project;
    if (type === 'segment') {
      if (o.type === 'card') {
        if (edge) o.duration = Math.max(0.3, orig.duration + (edge === 'r' ? dt : -dt));
      } else {
        const sp = o.speed || 1;
        const dur = p.media[o.mediaId]?.duration ?? orig.out;
        if (edge === 'l') o.in = clamp(orig.in + dt * sp, 0, orig.out - 0.1);
        else if (edge === 'r') o.out = clamp(orig.out + dt * sp, orig.in + 0.1, dur);
      }
    } else if (type === 'caption') {
      if (edge === 'l') o.s = Math.min(orig.s + dt, orig.e - 0.1);
      else if (edge === 'r') o.e = Math.max(orig.e + dt, orig.s + 0.1);
      else {
        o.s = Math.max(0, orig.s + dt);
        o.e = o.s + (orig.e - orig.s);
      }
    } else if (type === 'overlay') {
      if (edge === 'l') o.start = clamp(this.snap(orig.start + dt, cands), 0, orig.end - 0.2);
      else if (edge === 'r') o.end = Math.max(this.snap(orig.end + dt, cands), orig.start + 0.2);
      else {
        o.start = Math.max(0, this.snap(orig.start + dt, cands));
        o.end = o.start + (orig.end - orig.start);
      }
    } else if (type === 'music') {
      if (edge === 'l') {
        const d = clamp(dt, -Math.min(orig.in, orig.start), orig.duration - 0.2);
        o.start = orig.start + d;
        o.in = orig.in + d;
        o.duration = orig.duration - d;
      } else if (edge === 'r') o.duration = Math.max(0.2, this.snap(orig.start + orig.duration + dt, cands) - orig.start);
      else o.start = Math.max(0, this.snap(orig.start + dt, cands));
    }
    this.store.changed('timeline');
  }

  dropReorder(id, t) {
    const segs = this.store.project.segments;
    const from = segs.findIndex((s) => s.id === id);
    const L = layout(this.store.project).filter((it) => it.seg.id !== id);
    let to = L.filter((it) => (it.t0 + it.t1) / 2 < t).length;
    if (to === from) {
      this.render();
      return;
    }
    this.store.commit((p) => {
      const [seg] = p.segments.splice(from, 1);
      p.segments.splice(to, 0, seg);
    });
  }
}
