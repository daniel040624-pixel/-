// 재생 엔진: 세그먼트들을 끊김 없이 이어 재생 + 오디오 믹싱(노멀라이즈·컴프레서·BGM 덕킹)
// 같은 원본 영상에 <video> 2개(A/B)를 번갈아 써서 다음 컷을 미리 탐색(preload)해 둡니다.
import { layout, itemAt, srcTime, totalDuration, aspectOf, ASPECTS } from './model.js';
import { runtime } from './media.js';
import { thresholdFor } from './analysis.js';
import { dbToGain, clamp } from './util.js';

export class Player {
  constructor(store, renderer, canvas) {
    this.store = store;
    this.renderer = renderer;
    this.canvas = canvas;
    this.ctx2d = canvas.getContext('2d');
    this.pools = new Map();
    this.music = new Map();
    this.actx = null;
    this.activeIdx = -1;
    this.activeEl = null;
    this.cardT0 = 0;
    this.cardPerf = 0;
    this.dirty = true;
    this.exportCanvas = null;
    this.onEnded = null;
    this.previewMin = 640;
    this.hidden = document.createElement('div');
    this.hidden.className = 'media-pool';
    document.body.append(this.hidden);
    renderer.onAsset = () => (this.dirty = true);
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  get project() {
    return this.store.project;
  }

  invalidate() {
    this.dirty = true;
  }

  previewSize() {
    const [W, H] = ASPECTS[aspectOf(this.project, this.store.brand)];
    const s = this.previewMin / Math.min(W, H);
    return [Math.round(W * s), Math.round(H * s)];
  }

  syncCanvasSize() {
    const [w, h] = this.previewSize();
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.dirty = true;
      this.store.emit('canvas-size');
    }
  }

  // ── 오디오 그래프 ─────────────────────────────
  ensureAudio() {
    if (this.actx) return;
    const a = (this.actx = new AudioContext({ latencyHint: 'playback' }));
    this.master = a.createGain();
    this.comp = a.createDynamicsCompressor();
    this.voiceBus = a.createGain();
    this.musicBus = a.createGain();
    this.duck = a.createGain();
    this.voiceBus.connect(this.comp);
    this.comp.connect(this.master);
    this.musicBus.connect(this.duck);
    this.duck.connect(this.master);
    this.master.connect(a.destination);
    this.applyAudioBrand();
    for (const pool of this.pools.values()) pool.forEach((v) => this.wire(v, this.voiceBus));
    for (const el of this.music.values()) this.wire(el, this.musicBus);
  }

  wire(el, bus) {
    if (el._g || !this.actx) return;
    const s = this.actx.createMediaElementSource(el);
    const g = this.actx.createGain();
    g.gain.value = 0;
    s.connect(g);
    g.connect(bus);
    el._g = g;
  }

  applyAudioBrand() {
    if (!this.actx) return;
    const b = this.store.brand.audio;
    const c = this.comp;
    if (b.compressor) {
      c.threshold.value = -24;
      c.knee.value = 10;
      c.ratio.value = 3.5;
      c.attack.value = 0.005;
      c.release.value = 0.2;
    } else {
      c.threshold.value = 0;
      c.knee.value = 0;
      c.ratio.value = 1;
    }
    if (this.activeEl && this.store.playing) {
      const it = layout(this.project)[this.activeIdx];
      if (it) this.setGain(this.activeEl, this.voiceGainFor(it.seg));
    }
  }

  setGain(el, v, tc = 0.012) {
    if (!el._g || !this.actx) return;
    const g = el._g.gain;
    const now = this.actx.currentTime;
    g.cancelScheduledValues(now);
    g.setTargetAtTime(v, now, tc);
  }

  voiceGainFor(seg) {
    if (seg.muted) return 0;
    const b = this.store.brand.audio;
    let db = seg.gainDb || 0;
    const a = runtime.analysis.get(seg.mediaId);
    if (b.normalize && a && !a.none && isFinite(a.speechDb)) db += clamp(b.targetDb - a.speechDb, -12, 12);
    return dbToGain(db);
  }

  // ── 미디어 엘리먼트 ─────────────────────────────
  el(mediaId, slot) {
    let pool = this.pools.get(mediaId);
    if (!pool) {
      pool = [this.mkVideo(mediaId), this.mkVideo(mediaId)];
      this.pools.set(mediaId, pool);
    }
    const v = pool[slot];
    if (!v.getAttribute('src') && runtime.urls.get(mediaId)) v.src = runtime.urls.get(mediaId);
    return v;
  }

  mkVideo(mediaId) {
    const v = document.createElement('video');
    v.preload = 'auto';
    v.playsInline = true;
    const url = runtime.urls.get(mediaId);
    if (url) v.src = url;
    v.addEventListener('seeked', () => (this.dirty = true));
    v.addEventListener('loadeddata', () => (this.dirty = true));
    this.hidden.append(v);
    if (this.actx) this.wire(v, this.voiceBus);
    return v;
  }

  musicEl(m) {
    let el = this.music.get(m.id);
    if (!el) {
      el = document.createElement('audio');
      el.preload = 'auto';
      this.hidden.append(el);
      this.music.set(m.id, el);
      if (this.actx) this.wire(el, this.musicBus);
    }
    const url = runtime.urls.get(m.mediaId);
    if (url && el._url !== url) {
      el._url = url;
      el.src = url;
    }
    return el;
  }

  releaseMedia(mediaId) {
    const pool = this.pools.get(mediaId);
    if (pool) {
      for (const v of pool) {
        v.pause();
        v._g?.disconnect();
        v.removeAttribute('src');
        v.load();
        v.remove();
      }
      this.pools.delete(mediaId);
    }
  }

  reset() {
    this.pause();
    for (const id of [...this.pools.keys()]) this.releaseMedia(id);
    for (const el of this.music.values()) {
      el.pause();
      el._g?.disconnect();
      el.remove();
    }
    this.music.clear();
    this.dirty = true;
  }

  // ── 재생 제어 ─────────────────────────────
  play() {
    if (!this.project.segments.length) return;
    this.ensureAudio();
    this.actx.resume();
    const total = totalDuration(this.project);
    if (this.store.time >= total - 0.02) this.store.time = 0;
    this.store.playing = true;
    this.store.emit('playstate');
    this.enter(this.indexAt(this.store.time), this.store.time);
  }

  pause() {
    const was = this.store.playing;
    this.store.playing = false;
    if (this.activeEl) {
      this.setGain(this.activeEl, 0);
      this.activeEl.pause();
    }
    this.activeEl = null;
    this.activeIdx = -1;
    for (const el of this.music.values()) {
      this.setGain(el, 0);
      el.pause();
    }
    this.dirty = true;
    if (was) this.store.emit('playstate');
  }

  toggle() {
    if (this.store.playing) this.pause();
    else this.play();
  }

  seek(t) {
    const total = totalDuration(this.project);
    t = clamp(t, 0, total);
    this.store.setTime(t);
    if (this.store.playing) {
      this.enter(this.indexAt(t), t);
      this.syncMusic(t, true, true);
    }
    this.dirty = true;
  }

  indexAt(t) {
    const it = itemAt(layout(this.project), t);
    return it ? it.index : -1;
  }

  prepareStill(L, t) {
    const it = itemAt(L, t);
    if (it && it.seg.type === 'media') {
      const v = this.el(it.seg.mediaId, it.index % 2);
      const s = srcTime(it, Math.min(t, it.t1 - 0.001));
      if (Math.abs(v.currentTime - s) > 0.02 && !v.seeking) v.currentTime = s;
    }
  }

  enter(idx, t) {
    const L = layout(this.project);
    const it = L[idx];
    const prev = this.activeEl;
    this.activeIdx = idx;
    this.activeEl = null;
    if (!it) {
      if (prev) {
        this.setGain(prev, 0);
        prev.pause();
      }
      this.endReached();
      return;
    }
    if (it.seg.type === 'media') {
      const v = this.el(it.seg.mediaId, idx % 2);
      if (prev && prev !== v) {
        this.setGain(prev, 0);
        prev.pause();
      }
      const s = srcTime(it, t);
      if (Math.abs(v.currentTime - s) > 0.04) v.currentTime = s;
      v.playbackRate = it.seg.speed || 1;
      this.setGain(v, this.voiceGainFor(it.seg));
      v.play()?.catch(() => {});
      this.activeEl = v;
    } else {
      if (prev) {
        this.setGain(prev, 0);
        prev.pause();
      }
      this.cardT0 = t;
      this.cardPerf = performance.now();
    }
  }

  advance(L) {
    const next = this.activeIdx + 1;
    if (next >= L.length) this.endReached();
    else this.enter(next, L[next].t0);
  }

  endReached() {
    const total = totalDuration(this.project);
    this.pause();
    this.store.setTime(total);
    const cb = this.onEnded;
    this.onEnded = null;
    cb?.();
  }

  preloadNext(L) {
    const n = L[this.activeIdx + 1];
    if (!n || n.seg.type !== 'media') return;
    const v = this.el(n.seg.mediaId, n.index % 2);
    if (v === this.activeEl || !v.paused || v.seeking) return;
    if (Math.abs(v.currentTime - n.seg.in) > 0.04) v.currentTime = n.seg.in;
  }

  syncMusic(t, playing, force = false) {
    const p = this.project;
    const total = totalDuration(p);
    const ids = new Set();
    for (const m of p.music) {
      ids.add(m.id);
      const el = this.musicEl(m);
      const mdur = p.media[m.mediaId]?.duration || 0;
      const local = t - m.start;
      const end = Math.min(m.duration, total - m.start);
      let src = null;
      if (local >= 0 && local < end && mdur > 0) {
        const span = Math.max(0.1, mdur - m.in);
        src = m.loop ? m.in + (local % span) : m.in + local;
        if (!m.loop && src >= mdur) src = null;
      }
      if (playing && src != null) {
        if (el.paused) {
          el.currentTime = src;
          el.play()?.catch(() => {});
        } else if (force || Math.abs(el.currentTime - src) > 0.3) el.currentTime = src;
        const fi = m.fadeIn ?? 0.5;
        const fo = this.store.brand.audio.fadeOut;
        const f = Math.min(1, fi > 0 ? local / fi : 1, fo > 0 ? (end - local) / fo : 1);
        this.setGain(el, Math.max(0, m.volume * f), 0.05);
      } else if (!el.paused) {
        this.setGain(el, 0);
        el.pause();
      }
    }
    for (const [id, el] of this.music) {
      if (!ids.has(id) && !el.paused) el.pause();
    }
  }

  updateDuck(L, t) {
    if (!this.actx) return;
    const b = this.store.brand.audio;
    let target = 1;
    if (b.duck) {
      const it = itemAt(L, t);
      if (it && it.seg.type === 'media' && !it.seg.muted) {
        const a = runtime.analysis.get(it.seg.mediaId);
        if (a && a.db) {
          const th = thresholdFor(a, this.store.brand.cut);
          const i = Math.floor(srcTime(it, t) / a.frameDur);
          for (let k = i - 20; k <= i + 20; k += 2) {
            if (a.db[k] > th) {
              target = b.duckLevel;
              break;
            }
          }
        }
      }
    }
    if (this._duckT !== target) {
      this._duckT = target;
      const g = this.duck.gain;
      const now = this.actx.currentTime;
      g.cancelScheduledValues(now);
      g.setTargetAtTime(target, now, target < 1 ? 0.08 : 0.4);
    }
  }

  // ── 메인 루프 ─────────────────────────────
  loop(now) {
    requestAnimationFrame(this.loop);
    const st = this.store;
    if (!st.project) return;
    if (!this.exportCanvas) this.syncCanvasSize();
    if (st.playing) {
      const L = layout(st.project);
      let it = L[this.activeIdx];
      if (!it) {
        this.pause();
        return;
      }
      let t = st.time;
      if (it.seg.type === 'media') {
        const v = this.activeEl;
        if (v) {
          t = it.t0 + (v.currentTime - it.seg.in) / (it.seg.speed || 1);
          if (v.currentTime >= it.seg.out - 0.015 || v.ended) {
            t = it.t1;
            this.advance(L);
            it = L[this.activeIdx];
          }
        }
      } else {
        t = this.cardT0 + (performance.now() - this.cardPerf) / 1000;
        if (t >= it.t1) {
          t = it.t1;
          this.advance(L);
          it = L[this.activeIdx];
        }
      }
      if (!st.playing) return; // 끝에 도달
      if (it) t = clamp(t, it.t0, it.t1);
      st.time = t;
      st.emit('time');
      this.preloadNext(L);
      this.syncMusic(t, true);
      this.updateDuck(L, t);
      this.render(L, t);
    } else if (this.dirty) {
      this.dirty = false;
      const L = layout(st.project);
      this.prepareStill(L, st.time);
      this.render(L, st.time);
    }
  }

  render(L, t) {
    const opts = {
      project: this.project,
      brand: this.store.brand,
      L,
      frameFor: (it) => {
        const v = this.el(it.seg.mediaId, it.index % 2);
        return v.readyState >= 2 ? v : null;
      },
    };
    if (this.exportCanvas) {
      const ec = this.exportCanvas;
      this.renderer.draw(ec.getContext('2d'), ec.width, ec.height, t, opts);
      this.ctx2d.drawImage(ec, 0, 0, this.canvas.width, this.canvas.height);
    } else {
      this.renderer.draw(this.ctx2d, this.canvas.width, this.canvas.height, t, opts);
    }
  }

  // 첫 프레임 준비 대기 (내보내기 시작 전)
  async waitFirstFrame(timeout = 4000) {
    const L = layout(this.project);
    const it = L[0];
    if (!it || it.seg.type !== 'media') return;
    const v = this.el(it.seg.mediaId, 0);
    if (Math.abs(v.currentTime - it.seg.in) > 0.02) v.currentTime = it.seg.in;
    const t0 = performance.now();
    while ((v.readyState < 2 || v.seeking) && performance.now() - t0 < timeout) {
      await new Promise((r) => setTimeout(r, 50));
    }
  }
}
