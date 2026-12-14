// 오른쪽 속성 패널 — 선택한 항목(클립/자막/텍스트/음악) 세부 조정
import { h, fmtTime } from '../util.js';
import { layout, captionPieces, totalDuration, segDur } from '../model.js';
import { row, rangeInput, numberInput, selectInput, toggleInput } from './fields.js';

export function renderInspector(root, { store, actions, player }) {
  const sel = store.selection;
  const p = store.project;
  const obj = sel && actions.find(sel);
  const edit = (key, fn) => store.softCommit(`${sel ? sel.id : 'project'}:${key}`, () => fn(), 'inspector');
  const body = [];

  if (!obj) {
    const L = layout(p);
    body.push(
      h('h3', {}, '프로젝트'),
      row('제목 (파일 이름)', h('input', { type: 'text', value: p.name, oninput: (e) => edit('name', () => (p.name = e.target.value)) })),
      row('후킹 문구', h('textarea', { rows: 2, placeholder: '예: 이거 모르면 *손해*입니다', oninput: (e) => edit('hook', () => (p.hookText = e.target.value)) }, p.hookText),
        '자동 편집 시 첫 장면 상단 타이틀로 들어갑니다. *단어* 는 강조색'),
      row('화면 비율', selectInput(p.aspect || '', [['', `브랜드 기본 (${store.brand.canvas.aspect})`], ['9:16', '9:16'], ['4:5', '4:5'], ['1:1', '1:1'], ['16:9', '16:9']],
        (v) => store.commit(() => (p.aspect = v || null), 'inspector'))),
      h('div', { class: 'stats' },
        stat('길이', fmtTime(totalDuration(p))),
        stat('컷', L.filter((it) => it.seg.type === 'media').length),
        stat('자막', captionPieces(p, L).length),
        stat('텍스트', p.overlays.length)),
      h('p', { class: 'hint' }, '타임라인에서 클립을 클릭하면 여기서 세부 조정할 수 있어요.'),
      h('div', { class: 'kbd' },
        kbd('Space', '재생/정지'), kbd('S', '자르기'), kbd('Del', '삭제'), kbd('⌘/Ctrl+Z', '실행취소'), kbd('← →', '프레임 이동'), kbd('Ctrl+휠', '타임라인 확대')),
    );
  } else if (sel.type === 'segment' && obj.type === 'media') {
    const m = p.media[obj.mediaId];
    body.push(
      h('h3', {}, '영상 클립'),
      h('p', { class: 'muted' }, m?.name || ''),
      row('원본 시작 (초)', numberInput(obj.in, { min: 0, max: obj.out - 0.1, step: 0.01 }, (v) => edit('in', () => (obj.in = Math.max(0, Math.min(v, obj.out - 0.1)))))),
      row('원본 끝 (초)', numberInput(obj.out, { min: obj.in + 0.1, max: m?.duration, step: 0.01 }, (v) => edit('out', () => (obj.out = Math.min(m?.duration ?? v, Math.max(v, obj.in + 0.1)))))),
      h('p', { class: 'muted' }, `길이 ${fmtTime(segDur(obj))}`),
      row('줌 (펀치인)', rangeInput(obj.zoom || 1, { min: 1, max: 2, step: 0.01 }, (v) => edit('zoom', () => (obj.zoom = v)))),
      row('좌우 위치', rangeInput(obj.panX || 0, { min: -1, max: 1, step: 0.01 }, (v) => edit('panX', () => (obj.panX = v))), '꽉 채우기/줌 상태에서 화면 위치 조정'),
      row('상하 위치', rangeInput(obj.panY || 0, { min: -1, max: 1, step: 0.01 }, (v) => edit('panY', () => (obj.panY = v)))),
      row('속도', selectInput(obj.speed || 1, [[0.75, '0.75x'], [1, '1x'], [1.1, '1.1x'], [1.25, '1.25x'], [1.5, '1.5x'], [2, '2x']], (v) => store.commit(() => (obj.speed = +v), 'inspector'))),
      row('볼륨 (dB)', rangeInput(obj.gainDb || 0, { min: -20, max: 12, step: 0.5 }, (v) => edit('gain', () => (obj.gainDb = v)))),
      row('음소거', toggleInput(obj.muted, (v) => store.commit(() => (obj.muted = v), 'inspector'))),
      h('div', { class: 'btns' },
        h('button', { onclick: () => actions.moveSegment(obj.id, -1) }, '◀ 앞으로'),
        h('button', { onclick: () => actions.moveSegment(obj.id, 1) }, '뒤로 ▶'),
        h('button', { onclick: () => actions.duplicateSegment(obj.id) }, '복제'),
        h('button', { onclick: () => actions.split() }, '✂ 자르기'),
        h('button', { class: 'danger', onclick: () => actions.deleteSelection() }, '삭제')),
    );
  } else if (sel.type === 'segment') {
    body.push(
      h('h3', {}, obj.kind === 'intro' ? '인트로 카드' : '아웃트로 카드'),
      row('문구 (비우면 브랜드 기본)', h('input', { type: 'text', value: obj.text || '', placeholder: store.brand[obj.kind]?.text || '', oninput: (e) => edit('text', () => (obj.text = e.target.value)) })),
      row('길이 (초)', rangeInput(obj.duration, { min: 0.3, max: 8, step: 0.1 }, (v) => edit('dur', () => (obj.duration = v)))),
      h('p', { class: 'hint' }, '색·로고 등 디자인은 브랜드 탭 > 인트로·아웃트로에서 바꿉니다.'),
      h('div', { class: 'btns' }, h('button', { class: 'danger', onclick: () => actions.deleteSelection() }, '삭제')),
    );
  } else if (sel.type === 'caption') {
    const pc = captionPieces(p).find((x) => x.cap.id === obj.id);
    body.push(
      h('h3', {}, '자막'),
      row('내용', h('textarea', { rows: 3, oninput: (e) => edit('text', () => (obj.text = e.target.value)) }, obj.text), '*단어* 로 감싸면 강조색, 줄바꿈은 Enter'),
      h('p', { class: 'muted' }, pc ? `타임라인 ${fmtTime(pc.t0)} → ${fmtTime(pc.t1)}` : '현재 컷 밖에 있는 자막입니다 (보이지 않음)'),
      row('시작 (원본 초)', numberInput(obj.s, { step: 0.01 }, (v) => edit('s', () => (obj.s = Math.min(v, obj.e - 0.05))))),
      row('끝 (원본 초)', numberInput(obj.e, { step: 0.01 }, (v) => edit('e', () => (obj.e = Math.max(v, obj.s + 0.05))))),
      h('div', { class: 'btns' },
        pc ? h('button', { onclick: () => player.seek(pc.t0 + 0.01) }, '여기로 이동') : null,
        h('button', { class: 'danger', onclick: () => actions.deleteSelection() }, '삭제')),
    );
  } else if (sel.type === 'overlay') {
    body.push(
      h('h3', {}, obj.kind === 'hook' ? '후킹 타이틀' : '텍스트'),
      row('내용', h('textarea', { rows: 3, oninput: (e) => edit('text', () => (obj.text = e.target.value)) }, obj.text), '*단어* 로 감싸면 강조색'),
      row('스타일', selectInput(obj.kind, [['hook', '후킹 타이틀 스타일 (박스)'], ['text', '자막 스타일']], (v) => store.commit(() => (obj.kind = v), 'inspector'))),
      row('시작 (초)', numberInput(obj.start, { min: 0, step: 0.05 }, (v) => edit('start', () => (obj.start = Math.max(0, Math.min(v, obj.end - 0.1)))))),
      row('끝 (초)', numberInput(obj.end, { min: 0, step: 0.05 }, (v) => edit('end', () => (obj.end = Math.max(v, obj.start + 0.1))))),
      row('세로 위치 (%)', rangeInput(obj.y ?? 40, { min: 5, max: 95, step: 1 }, (v) => edit('y', () => (obj.y = v)))),
      h('div', { class: 'btns' },
        h('button', { onclick: () => player.seek(obj.start + 0.01) }, '여기로 이동'),
        h('button', { class: 'danger', onclick: () => actions.deleteSelection() }, '삭제')),
    );
  } else if (sel.type === 'music') {
    const m = p.media[obj.mediaId];
    body.push(
      h('h3', {}, '배경음악'),
      h('p', { class: 'muted' }, m?.name || ''),
      row('볼륨', rangeInput(obj.volume, { min: 0, max: 1, step: 0.01 }, (v) => edit('vol', () => (obj.volume = v))), '말할 때는 브랜드 덕킹 설정만큼 자동으로 줄어듭니다'),
      row('타임라인 시작 (초)', numberInput(obj.start, { min: 0, step: 0.1 }, (v) => edit('start', () => (obj.start = Math.max(0, v))))),
      row('음악 시작 지점 (초)', numberInput(obj.in, { min: 0, step: 0.1 }, (v) => edit('in', () => (obj.in = Math.max(0, v)))), '음악의 하이라이트부터 시작하고 싶을 때'),
      row('길이 (초)', numberInput(obj.duration, { min: 0.2, step: 0.1 }, (v) => edit('dur', () => (obj.duration = Math.max(0.2, v))))),
      row('페이드 인 (초)', rangeInput(obj.fadeIn ?? 0.5, { min: 0, max: 5, step: 0.1 }, (v) => edit('fi', () => (obj.fadeIn = v)))),
      row('반복', toggleInput(obj.loop, (v) => store.commit(() => (obj.loop = v), 'inspector'))),
      h('div', { class: 'btns' },
        h('button', { onclick: () => store.commit(() => (obj.duration = Math.max(0.2, totalDuration(p) - obj.start)), 'inspector') }, '영상 길이에 맞춤'),
        h('button', { class: 'danger', onclick: () => actions.deleteSelection() }, '삭제')),
    );
  }
  root.replaceChildren(...body);
}

const stat = (k, v) => h('div', { class: 'stat' }, h('b', {}, String(v)), h('span', {}, k));
const kbd = (k, d) => h('div', {}, h('kbd', {}, k), ' ', d);
