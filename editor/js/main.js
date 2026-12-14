// 앱 시작점: 상태 복원 → 엔진 생성 → UI 연결
import { store, emptyProject, migrateProject } from './state.js';
import { initBrands } from './brand.js';
import { idb, requestPersistence } from './storage.js';
import { restoreMedia } from './media.js';
import { Renderer } from './renderer.js';
import { Player } from './player.js';
import { createActions } from './actions.js';
import { TimelineUI } from './ui/timeline.js';
import { renderInspector } from './ui/inspector.js';
import {
  renderAutoPanel, renderMediaPanel, renderCaptionsPanel, renderBrandPanel,
  highlightCaptionRow, onBrandEdited, logLine,
} from './ui/panels.js';
import { registerBrandFonts, loadBrandFonts } from './fonts.js';
import { exportVideo, pickType } from './exporter.js';
import { fmtTime, debounce, isTyping, toast, h, downloadBlob } from './util.js';
import { totalDuration, layout } from './model.js';

const $ = (s) => document.querySelector(s);

// 같은 프레임 안의 여러 요청을 한 번으로 묶음
function coalesce(fn) {
  let queued = false;
  return () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      fn();
    });
  };
}

async function boot() {
  requestPersistence();
  const { list, active } = await initBrands();
  store.brands = list;
  store.brand = active;
  store._logs = [];

  let saved = null;
  try {
    saved = await idb.get('kv', 'project');
  } catch (e) {
    console.warn(e);
  }
  store.project = saved ? migrateProject(saved) : emptyProject();
  await restoreMedia(store.project);

  const canvas = $('#preview');
  const player = new Player(store, new Renderer(), canvas);
  const actions = createActions(player);
  const ctx = { store, player, actions };
  window.__bve = ctx; // 디버깅용

  registerBrandFonts(list).then(() => player.invalidate());
  loadBrandFonts(store.brand).then(() => player.invalidate());

  // ── 사이드바 탭 ─────────────────────
  const PANELS = { auto: renderAutoPanel, media: renderMediaPanel, captions: renderCaptionsPanel, brand: renderBrandPanel };
  let tab = localStorage.getItem('bve.tab') || 'auto';
  if (!PANELS[tab]) tab = 'auto';
  const panelRoot = $('#panel');
  const renderPanel = coalesce(() => {
    PANELS[tab](panelRoot, ctx);
    if (tab === 'captions') highlightCaptionRow(panelRoot, store.time);
  });
  const showTab = (t) => {
    tab = t;
    localStorage.setItem('bve.tab', t);
    document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === t));
    panelRoot.replaceChildren();
    panelRoot.scrollTop = 0;
    renderPanel();
  };
  document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));

  // ── 타임라인 · 인스펙터 ─────────────────────
  const timeline = new TimelineUI($('#timeline'), ctx);
  const renderTimeline = coalesce(() => timeline.render());
  const renderInsp = coalesce(() => renderInspector($('#inspector'), ctx));

  // ── 상단바 ─────────────────────
  const nameInput = $('#projectName');
  nameInput.addEventListener('input', () => store.softCommit('name', (p) => (p.name = nameInput.value), 'topbar'));
  const aspectSel = $('#aspectSelect');
  aspectSel.addEventListener('change', () => store.commit((p) => (p.aspect = aspectSel.value || null), 'topbar'));
  $('#undoBtn').addEventListener('click', () => store.undo());
  $('#redoBtn').addEventListener('click', () => store.redo());
  $('#newBtn').addEventListener('click', () => actions.newProject());
  $('#exportBtn').addEventListener('click', () => doExport(ctx));
  const updateTop = () => {
    if (document.activeElement !== nameInput) nameInput.value = store.project.name;
    aspectSel.options[0].textContent = `비율: 브랜드 기본 (${store.brand.canvas.aspect})`;
    aspectSel.value = store.project.aspect || '';
    $('#brandName').textContent = store.brand.name;
  };
  const updateHistory = () => {
    $('#undoBtn').disabled = !store.undoStack.length;
    $('#redoBtn').disabled = !store.redoStack.length;
  };

  // ── 트랜스포트 ─────────────────────
  const playBtn = $('#playBtn');
  playBtn.addEventListener('click', () => player.toggle());
  $('#startBtn').addEventListener('click', () => player.seek(0));
  $('#prevCutBtn').addEventListener('click', () => jumpCut(-1));
  $('#nextCutBtn').addEventListener('click', () => jumpCut(1));
  const jumpCut = (dir) => {
    const L = layout(store.project);
    const t = store.time;
    const edges = L.map((it) => it.t0).concat(L.length ? [L[L.length - 1].t1] : []);
    const target = dir > 0 ? edges.find((e) => e > t + 0.01) : [...edges].reverse().find((e) => e < t - 0.01);
    if (target != null) player.seek(target);
  };
  const timecode = $('#timecode');
  const updateTime = () => {
    timecode.textContent = `${fmtTime(store.time)} / ${fmtTime(totalDuration(store.project))}`;
  };

  // ── 미리보기 크기 맞춤 ─────────────────────
  const wrap = $('.preview-wrap');
  const fitPreview = () => {
    const r = wrap.getBoundingClientRect();
    const s = Math.min((r.width - 24) / canvas.width, (r.height - 24) / canvas.height);
    canvas.style.width = `${Math.max(10, canvas.width * s)}px`;
    canvas.style.height = `${Math.max(10, canvas.height * s)}px`;
  };
  new ResizeObserver(fitPreview).observe(wrap);

  // ── 저장 ─────────────────────
  const saveNow = () => idb.put('kv', 'project', store.project).catch((e) => console.warn('저장 실패', e));
  const saveSoon = debounce(saveNow, 700);
  document.addEventListener('visibilitychange', () => document.hidden && saveNow());

  // ── 이벤트 연결 ─────────────────────
  store.on('project', ({ source }) => {
    player.invalidate();
    if (timeline.autoFit && (source === 'auto' || source === 'load' || source === 'history')) requestAnimationFrame(() => timeline.fit());
    renderTimeline();
    if (source !== 'inspector') renderInsp();
    const skip = (tab === 'captions' && source === 'captions-panel') || (tab === 'auto' && source === 'auto-panel') || tab === 'brand' || source === 'timeline';
    if (!skip) renderPanel();
    if (source === 'timeline' && tab === 'captions') renderPanel();
    updateTop();
    updateTime();
    saveSoon();
  });
  store.on('selection', () => {
    renderTimeline();
    renderInsp();
  });
  store.on('time', () => {
    timeline.updatePlayhead();
    updateTime();
    if (tab === 'captions') highlightCaptionRow(panelRoot, store.time);
  });
  store.on('brand', ({ source }) => {
    player.invalidate();
    player.applyAudioBrand();
    updateDatalist();
    updateTop();
    renderInsp();
    if (source !== 'brand-panel' && (tab === 'brand' || tab === 'auto')) renderPanel();
    if (source === 'switch') loadBrandFonts(store.brand).then(() => player.invalidate());
  });
  store.on('brand-edit', () => {
    onBrandEdited(ctx, 'recipe');
    renderPanel();
  });
  store.on('playstate', () => {
    playBtn.textContent = store.playing ? '❚❚' : '▶';
    playBtn.classList.toggle('playing', store.playing);
  });
  store.on('history', updateHistory);
  store.on('canvas-size', fitPreview);
  store.on('log', (l) => {
    store._logs.push(l);
    if (store._logs.length > 200) store._logs.shift();
    const box = document.getElementById('autoLog');
    if (box) {
      box.append(logLine(l));
      box.scrollTop = box.scrollHeight;
    }
  });
  store.on('status', (msg) => {
    const el = document.getElementById('autoStatus');
    if (el) el.textContent = msg || '';
    $('#busy').textContent = store.busy && msg ? `⏳ ${msg}` : '';
  });
  store.on('busy', () => {
    $('#busy').textContent = store.busy ? '⏳ 자동 편집 중…' : '';
    if (tab === 'auto') renderPanel();
  });

  // 팔레트 → 모든 색상 선택기에 추천색
  const updateDatalist = () => {
    $('#brandPalette').replaceChildren(...store.brand.palette.map((c) => h('option', { value: c })));
  };

  // ── 화면 어디든 파일 드롭 ─────────────────────
  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => {
    if ([...(e.dataTransfer?.types || [])].includes('Files')) {
      dragDepth++;
      document.body.classList.add('dragging-file');
    }
  });
  window.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) document.body.classList.remove('dragging-file');
  });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    document.body.classList.remove('dragging-file');
    const files = [...(e.dataTransfer?.files || [])];
    if (!files.length) return;
    const auto = !store.project.segments.length;
    if (!auto) toast('미디어에 추가했습니다. 자동편집 탭에서 다시 편집할 수 있어요');
    actions.importFiles(files, { auto });
  });

  // ── 단축키 ─────────────────────
  window.addEventListener('keydown', (e) => {
    if (store.exporting || isTyping(e)) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      e.shiftKey ? store.redo() : store.undo();
    } else if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      store.redo();
    } else if (e.code === 'Space') {
      e.preventDefault();
      player.toggle();
    } else if (e.key === 's' || e.key === 'S') {
      actions.split();
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      actions.deleteSelection();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const fps = Number(store.brand.canvas.fps) || 30;
      const d = (e.shiftKey ? 1 : 1 / fps) * (e.key === 'ArrowLeft' ? -1 : 1);
      player.seek(store.time + d);
    } else if (e.key === 'Home') player.seek(0);
    else if (e.key === 'End') player.seek(totalDuration(store.project));
    else if (e.key === 'Escape') store.select(null);
  });

  // 첫 화면
  showTab(tab);
  updateTop();
  updateHistory();
  updateTime();
  updateDatalist();
  timeline.fit();
  renderInsp();
  if (!pickType()) toast('이 브라우저는 영상 내보내기를 지원하지 않을 수 있어요. Chrome/Edge 를 권장합니다', 'warn', 6000);
}

async function doExport({ store, player }) {
  if (!store.project.segments.length) return toast('타임라인이 비어 있습니다', 'warn');
  const total = totalDuration(store.project);
  const ac = new AbortController();
  const bar = h('div', { class: 'bar-fill' });
  const msg = h('p', {}, `실시간으로 녹화합니다 (약 ${Math.ceil(total)}초). 이 탭을 닫거나 다른 탭으로 옮기지 마세요.`);
  const cancelBtn = h('button', { onclick: () => ac.abort() }, '취소');
  const modal = h('div', { class: 'modal' },
    h('div', { class: 'modal-card' }, h('h3', {}, '내보내는 중…'), msg, h('div', { class: 'bar' }, bar), h('div', { class: 'btns' }, cancelBtn)));
  document.body.append(modal);
  store.exporting = true;
  try {
    const res = await exportVideo({ store, player, signal: ac.signal, onProgress: (p) => (bar.style.width = `${(p * 100).toFixed(1)}%`) });
    if (!res) {
      modal.remove();
      toast('내보내기를 취소했습니다');
      return;
    }
    const name = `${(store.project.name || 'video').replace(/[\\/:*?"<>|]/g, '_')}.${res.ext}`;
    downloadBlob(res.blob, name);
    modal.querySelector('h3').textContent = '완료!';
    msg.textContent = `${name} · ${(res.blob.size / 1048576).toFixed(1)}MB${res.ext === 'webm' ? ' · 이 브라우저는 MP4 녹화를 지원하지 않아 WebM 으로 저장했습니다' : ''}`;
    cancelBtn.replaceWith(
      h('button', { onclick: () => downloadBlob(res.blob, name) }, '다시 다운로드'),
      h('button', { class: 'primary', onclick: () => modal.remove() }, '닫기'));
  } catch (err) {
    console.error(err);
    modal.remove();
    toast(`내보내기 실패: ${err.message}`, 'error', 6000);
  } finally {
    store.exporting = false;
  }
}

boot().catch((err) => {
  console.error(err);
  document.body.prepend(h('div', { class: 'fatal' }, `시작 실패: ${err.message}`));
});
