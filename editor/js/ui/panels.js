// 왼쪽 사이드바 패널: 자동편집 · 미디어 · 자막 · 브랜드
import { h, fmtTime, getPath, setPath, toast, pickFiles, downloadBlob, clone, debounce, uid } from '../util.js';
import { BRAND_SCHEMA, FONTS, normalizeBrand, saveBrands, fetchRepoBrand, DEFAULT_BRAND } from '../brand.js';
import { STEPS } from '../steps/index.js';
import { captionPieces, layout } from '../model.js';
import { toSRT, parseSRT, srtToCaptions } from '../captions.js';
import { storeAsset, runtime } from '../media.js';
import { uploadFont, loadBrandFonts } from '../fonts.js';
import { isRunning } from '../pipeline.js';
import { row, rangeInput, selectInput, toggleInput, colorInput } from './fields.js';

const schemaLabel = (key) => {
  for (const s of BRAND_SCHEMA) for (const f of s.fields) if (f.key === key) return f.label;
  return key;
};

// ═════════════ 자동 편집 ═════════════
export function renderAutoPanel(root, { store, actions }) {
  const b = store.brand;
  const p = store.project;
  const videos = Object.values(p.media).filter((m) => m.kind === 'video');
  const drop = h('label', { class: 'dropzone big' },
    h('input', { type: 'file', accept: 'video/*,.mov,.mp4,.webm,.m4v', multiple: true, hidden: true,
      onchange: (e) => actions.importFiles([...e.target.files], { auto: true }) }),
    h('div', { class: 'dz-icon' }, '＋'),
    h('b', {}, '영상 넣고 자동 편집'),
    h('span', {}, '파일을 끌어다 놓거나 클릭하세요 · 여러 개면 순서대로 이어붙입니다'));
  bindDrop(drop, (files) => actions.importFiles(files, { auto: true }));

  const toggles = STEPS.filter((s) => s.toggle).map((s) => {
    const keys = Array.isArray(s.toggle) ? s.toggle : [s.toggle];
    return h('div', { class: 'recipe-step' },
      h('div', { class: 'rs-head' }, h('b', {}, s.label), h('small', {}, s.desc)),
      ...keys.map((k) => h('div', { class: 'rs-toggle' },
        h('span', {}, schemaLabel(k)),
        toggleInput(getPath(b, k), (v) => {
          setPath(b, k, v);
          store.emit('brand-edit');
        }))));
  });

  root.replaceChildren(
    h('div', { class: 'panel-head' }, h('h2', {}, '원클릭 브랜드 편집'), h('span', { class: 'pill' }, b.name)),
    h('p', { class: 'lead' }, '영상만 넣으면 브랜드 규칙대로 컷 · 자막 · 오디오 · 트랙이 자동으로 구성됩니다.'),
    drop,
    row('후킹 문구 (선택)', h('input', { type: 'text', value: p.hookText, placeholder: '예: 이거 모르면 *손해*입니다',
      oninput: (e) => store.softCommit('hookText', (pp) => (pp.hookText = e.target.value), 'auto-panel') }), '첫 장면 상단 타이틀 · 인트로 문구로 사용'),
    h('h4', {}, '이번 편집 레시피'),
    h('div', { class: 'recipe' }, toggles),
    h('p', { class: 'hint' }, '스위치를 바꾸면 현재 브랜드에 저장됩니다. 세부 값은 브랜드 탭에서.'),
    h('div', { class: 'btns' },
      h('button', { class: 'primary', disabled: !videos.length || isRunning(), onclick: () => actions.autoEdit() }, `다시 자동 편집 (${videos.length}개 영상)`),
      h('button', { disabled: !videos.length || isRunning(), onclick: () => actions.autoEdit(null, { only: ['analyze', 'captions'] }) }, '자막만 다시 생성')),
    h('div', { class: 'status-line', id: 'autoStatus' }),
    h('div', { class: 'log', id: 'autoLog' }, ...(store._logs || []).map(logLine)),
  );
}

export const logLine = ({ msg, kind }) => h('div', { class: `log-line log-${kind}` }, msg);

// ═════════════ 미디어 ═════════════
export function renderMediaPanel(root, { store, actions }) {
  const p = store.project;
  const media = Object.values(p.media);
  const drop = h('label', { class: 'dropzone' },
    h('input', { type: 'file', accept: 'video/*,audio/*', multiple: true, hidden: true, onchange: (e) => actions.importFiles([...e.target.files]) }),
    h('b', {}, '영상/음악 가져오기'), h('span', {}, '자동 편집 없이 라이브러리에만 추가'));
  bindDrop(drop, (files) => actions.importFiles(files));

  const item = (m) => {
    const a = runtime.analysis.get(m.id);
    const usedBrand = store.brand.audio.bgmAssetId === m.id;
    return h('div', { class: 'media-item' },
      h('div', { class: `mi-icon mi-${m.kind}` }, m.kind === 'video' ? '▶' : '♪'),
      h('div', { class: 'mi-body' },
        h('b', { title: m.name }, m.name),
        h('small', {}, `${fmtTime(m.duration, false)}${m.width ? ` · ${m.width}×${m.height}` : ''}${a ? (a.none ? ' · 오디오 없음' : ' · 분석 완료') : ' · 분석 중…'}${usedBrand ? ' · 브랜드 BGM' : ''}`),
        h('div', { class: 'mi-actions' },
          h('button', { onclick: () => actions.appendToTimeline(m.id) }, m.kind === 'video' ? '+ 타임라인' : '+ 음악 트랙'),
          m.kind === 'video' ? h('button', { onclick: () => actions.autoEdit([m.id]) }, '이 영상만 자동편집') : null,
          m.kind === 'audio' && !usedBrand ? h('button', { onclick: () => {
            store.brand.audio.bgmAssetId = m.id;
            store.brand.audio.bgmName = m.name;
            store.emit('brand-edit');
            toast(`"${m.name}" 을(를) 브랜드 BGM 으로 지정했습니다`, 'ok');
          } }, '브랜드 BGM 지정') : null,
          h('button', { class: 'danger', onclick: () => confirm(`${m.name} 을(를) 프로젝트에서 뺄까요?`) && actions.removeMedia(m.id) }, '삭제'))));
  };
  root.replaceChildren(
    h('div', { class: 'panel-head' }, h('h2', {}, '미디어')),
    drop,
    media.length ? h('div', { class: 'media-list' }, media.map(item)) : h('p', { class: 'hint' }, '아직 가져온 파일이 없습니다.'),
    h('p', { class: 'hint' }, '파일은 이 브라우저 안(IndexedDB)에만 저장되며 어디에도 업로드되지 않습니다.'),
  );
}

// ═════════════ 자막 ═════════════
export function renderCaptionsPanel(root, { store, actions, player }) {
  const p = store.project;
  const pieces = captionPieces(p, layout(p));
  const seen = new Set();
  const list = pieces.filter((pc) => (seen.has(pc.cap.id) ? false : seen.add(pc.cap.id)));
  const hiddenCount = p.captions.length - list.length;
  const rows = list.map((pc) => h('div', { class: 'cap-row', 'data-id': pc.cap.id, 'data-t0': pc.t0, 'data-t1': pc.t1 },
    h('button', { class: 'cap-time', title: '이 자막으로 이동', onclick: () => {
      player.seek(pc.t0 + 0.01);
      store.select({ type: 'caption', id: pc.cap.id });
    } }, fmtTime(pc.t0)),
    h('textarea', { rows: 1, oninput: (e) => store.softCommit(`cap:${pc.cap.id}`, () => (pc.cap.text = e.target.value), 'captions-panel') }, pc.cap.text),
    h('button', { class: 'icon', title: '삭제', onclick: () => store.commit((pp) => (pp.captions = pp.captions.filter((c) => c.id !== pc.cap.id))) }, '×')));

  root.replaceChildren(
    h('div', { class: 'panel-head' }, h('h2', {}, '자막'), h('span', { class: 'pill' }, `${list.length}개`)),
    h('div', { class: 'btns' },
      h('button', { onclick: () => actions.addCaption() }, '+ 재생헤드에 추가'),
      h('button', { onclick: async () => {
        const [f] = await pickFiles('.srt', false);
        if (!f) return;
        const caps = srtToCaptions(p, parseSRT(await f.text()));
        store.commit((pp) => pp.captions.push(...caps));
        toast(`자막 ${caps.length}개를 가져왔습니다`, 'ok');
      } }, 'SRT 가져오기'),
      h('button', { disabled: !list.length, onclick: () => downloadBlob(new Blob([toSRT(p)], { type: 'text/plain' }), `${p.name || 'captions'}.srt`) }, 'SRT 내보내기'),
      h('button', { class: 'danger', disabled: !p.captions.length, onclick: () => confirm('자막을 모두 지울까요?') && store.commit((pp) => (pp.captions = [])) }, '모두 삭제')),
    h('p', { class: 'hint' }, '*단어* 로 감싸면 브랜드 강조색 · 컷을 바꿔도 자막은 말과 함께 따라갑니다.'),
    hiddenCount > 0 ? h('p', { class: 'hint' }, `잘려나간 구간에 있는 자막 ${hiddenCount}개는 숨겨져 있습니다.`) : null,
    h('div', { class: 'cap-list' }, rows.length ? rows : h('p', { class: 'hint' }, '자막이 없습니다. 자동편집 탭에서 "자막만 다시 생성"을 누르거나 SRT를 가져오세요.')),
  );
}

export function highlightCaptionRow(root, t) {
  for (const r of root.querySelectorAll('.cap-row')) {
    r.classList.toggle('active', t >= +r.dataset.t0 && t < +r.dataset.t1);
  }
}

// ═════════════ 브랜드 ═════════════
export function renderBrandPanel(root, ctx) {
  const { store, player } = ctx;
  const prevOpen = [...root.querySelectorAll('details.brand-section')].map((d) => d.open);
  const prevScroll = root.scrollTop;
  const b = store.brand;
  const persist = () => saveBrands(store.brands, b.id);

  const set = (key, v) => {
    setPath(b, key, v);
    onBrandEdited(ctx, key);
  };

  const fieldEl = (f) => {
    const v = getPath(b, f.key);
    let input;
    switch (f.type) {
      case 'range': input = rangeInput(v, f, (x) => set(f.key, x)); break;
      case 'select': input = selectInput(v, f.options, (x) => set(f.key, typeof f.options[0][0] === 'number' ? +x : x)); break;
      case 'toggle': input = toggleInput(v, (x) => set(f.key, x)); break;
      case 'color': input = colorInput(v, (x) => set(f.key, x)); break;
      case 'text': input = h('input', { type: 'text', value: v, placeholder: f.placeholder || '', oninput: (e) => set(f.key, e.target.value) }); break;
      case 'font': input = selectInput(v, [...FONTS, ...(b.fonts || []).map((x) => x.family)].map((x) => [x, x]), (x) => set(f.key, x)); break;
      case 'palette': input = paletteInput(b, () => {
        onBrandEdited(ctx, 'palette');
        renderBrandPanel(root, ctx);
      }); break;
      case 'image': input = imageInput(v, (x) => {
        set(f.key, x);
        renderBrandPanel(root, ctx);
      }); break;
      case 'audio': input = audioInput(b, () => {
        onBrandEdited(ctx, 'audio');
        renderBrandPanel(root, ctx);
      }); break;
      default: input = h('span', {}, String(v));
    }
    return row(f.label, input, f.help);
  };

  const kitSelect = selectInput(b.id, store.brands.map((x) => [x.id, x.name]), (id) => {
    store.brand = store.brands.find((x) => x.id === id);
    saveBrands(store.brands, id);
    loadBrandFonts(store.brand).then(() => player.invalidate());
    store.brandChanged('switch');
  });

  const addKit = (brand) => {
    store.brands.push(brand);
    store.brand = brand;
    saveBrands(store.brands, brand.id);
    store.brandChanged('switch');
  };

  root.replaceChildren(
    h('div', { class: 'panel-head' }, h('h2', {}, '브랜드 키트'), h('span', { class: 'pill' }, '톤앤매너')),
    h('p', { class: 'lead' }, '여기서 정한 규칙이 모든 영상에 똑같이 적용됩니다. 바꾸면 미리보기에 바로 반영돼요.'),
    row('사용할 브랜드', kitSelect),
    row('브랜드 이름', h('input', { type: 'text', value: b.name, onchange: (e) => {
      b.name = e.target.value || '이름 없음';
      persist();
      store.brandChanged('rename');
    } })),
    h('div', { class: 'btns wrap' },
      h('button', { onclick: () => addKit({ ...clone(b), id: uid('brand'), name: `${b.name} 복사본` }) }, '복제'),
      h('button', { onclick: () => addKit(normalizeBrand({ id: uid('brand'), name: '새 브랜드' })) }, '새로 만들기'),
      h('button', { onclick: () => downloadBlob(new Blob([JSON.stringify(b, null, 2)], { type: 'application/json' }), `${b.name}.brand.json`) }, 'JSON 내보내기'),
      h('button', { onclick: async () => {
        const [f] = await pickFiles('.json,application/json');
        if (!f) return;
        try {
          addKit(normalizeBrand({ ...JSON.parse(await f.text()), id: uid('brand') }));
          toast('브랜드를 가져왔습니다', 'ok');
        } catch {
          toast('올바른 브랜드 JSON 이 아닙니다', 'error');
        }
      } }, 'JSON 가져오기'),
      h('button', { title: '저장소의 editor/brand/default.json 을 새 브랜드로 불러옵니다', onclick: async () => {
        const repo = await fetchRepoBrand();
        if (!repo) return toast('brand/default.json 을 찾을 수 없습니다', 'warn');
        addKit(normalizeBrand({ ...repo, id: uid('brand'), name: `${repo.name || '저장소 브랜드'} (저장소)` }));
        toast('저장소 기본 브랜드를 불러왔습니다', 'ok');
      } }, '저장소 기본값 불러오기'),
      h('button', { class: 'danger', disabled: store.brands.length < 2, onclick: () => {
        if (!confirm(`"${b.name}" 브랜드를 삭제할까요?`)) return;
        store.brands = store.brands.filter((x) => x.id !== b.id);
        store.brand = store.brands[0];
        saveBrands(store.brands, store.brand.id);
        store.brandChanged('switch');
      } }, '삭제')),
    h('details', { class: 'brand-section' },
      h('summary', {}, '폰트 업로드'),
      h('p', { class: 'hint' }, '브랜드 전용 폰트(.ttf/.otf/.woff)를 올리면 모든 폰트 목록에 추가됩니다.'),
      h('div', { class: 'btns' }, h('button', { onclick: async () => {
        const [f] = await pickFiles('.ttf,.otf,.woff,.woff2');
        if (!f) return;
        const font = await uploadFont(f);
        b.fonts = [...(b.fonts || []).filter((x) => x.family !== font.family), font];
        persist();
        toast(`폰트 "${font.family}" 추가됨`, 'ok');
        renderBrandPanel(root, ctx);
      } }, '폰트 파일 선택')),
      (b.fonts || []).length ? h('p', { class: 'muted' }, '등록됨: ' + b.fonts.map((x) => x.family).join(', ')) : null),
    ...BRAND_SCHEMA.map((sec, i) => h('details', { class: 'brand-section', open: i < 2 },
      h('summary', {}, sec.title), ...sec.fields.map(fieldEl))),
    h('div', { class: 'btns' }, h('button', { onclick: () => {
      if (!confirm('이 브랜드의 모든 값을 기본값으로 되돌릴까요? (이름은 유지)')) return;
      const keep = { id: b.id, name: b.name };
      Object.assign(b, normalizeBrand({ ...clone(DEFAULT_BRAND), ...keep }));
      onBrandEdited(ctx, '*');
      renderBrandPanel(root, ctx);
    } }, '기본값으로 초기화')),
  );
  if (prevOpen.length) root.querySelectorAll('details.brand-section').forEach((d, i) => (d.open = prevOpen[i] ?? d.open));
  root.scrollTop = prevScroll;
}

function paletteInput(b, onChange) {
  const wrap = h('div', { class: 'palette' });
  b.palette.forEach((c, i) => {
    const inp = h('input', { type: 'color', value: c });
    inp.addEventListener('change', () => {
      b.palette[i] = inp.value;
      onChange();
    });
    wrap.append(h('div', { class: 'sw' }, inp, h('button', { class: 'icon', title: '빼기', onclick: (e) => {
      e.preventDefault();
      b.palette.splice(i, 1);
      onChange();
    } }, '×')));
  });
  wrap.append(h('button', { class: 'icon add', title: '색 추가', onclick: (e) => {
    e.preventDefault();
    b.palette.push('#888888');
    onChange();
  } }, '+'));
  return wrap;
}

function imageInput(value, onSet) {
  return h('div', { class: 'image-input' },
    value ? h('img', { src: value, class: 'logo-preview' }) : h('span', { class: 'muted' }, '없음'),
    h('button', { onclick: async (e) => {
      e.preventDefault();
      const [f] = await pickFiles('image/*');
      if (f) onSet(await toDataUrl(f, 640));
    } }, '이미지 선택'),
    value ? h('button', { class: 'danger', onclick: (e) => {
      e.preventDefault();
      onSet('');
    } }, '제거') : null);
}

function toDataUrl(file, max) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s);
      c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      res(c.toDataURL('image/png'));
    };
    img.onerror = rej;
    img.src = URL.createObjectURL(file);
  });
}

function audioInput(b, onChange) {
  const a = b.audio;
  return h('div', { class: 'image-input' },
    h('span', { class: a.bgmAssetId ? '' : 'muted' }, a.bgmAssetId ? `♪ ${a.bgmName || 'BGM'}` : '없음'),
    h('button', { onclick: async (e) => {
      e.preventDefault();
      const [f] = await pickFiles('audio/*');
      if (!f) return;
      a.bgmAssetId = await storeAsset(f);
      a.bgmName = f.name;
      onChange();
    } }, '음악 선택'),
    a.bgmAssetId ? h('button', { class: 'danger', onclick: (e) => {
      e.preventDefault();
      a.bgmAssetId = '';
      a.bgmName = '';
      onChange();
    } }, '제거') : null);
}

// 브랜드 값이 바뀌었을 때 공통 처리
const saveSoon = debounce((store) => saveBrands(store.brands, store.brand.id), 400);
export function onBrandEdited({ store, player }, key) {
  saveSoon(store);
  if (key === '*' || key.startsWith('audio') || key.startsWith('cut')) player.applyAudioBrand();
  if (key === '*' || /font|weight/.test(key)) loadBrandFonts(store.brand).then(() => player.invalidate());
  store.brandChanged('brand-panel');
}

export function bindDrop(el, onFiles) {
  el.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.stopPropagation();
    el.classList.add('over');
  });
  el.addEventListener('dragleave', () => el.classList.remove('over'));
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    e.stopPropagation();
    el.classList.remove('over');
    const files = [...(e.dataTransfer?.files || [])];
    if (files.length) onFiles(files);
  });
}
