// ─────────────────────────────────────────────────────────────
//  브랜드 키트 = 톤앤매너의 단일 출처(single source of truth)
//
//  - DEFAULT_BRAND : 모든 옵션의 기본값 (새 옵션은 여기에 먼저 추가)
//  - BRAND_SCHEMA  : 브랜드 패널 UI 가 자동으로 만들어지는 설명서
//                    (항목 추가 = 여기에 한 줄 + renderer/steps 에서 사용)
//  - brand/default.json : 저장소에 커밋된 "내 기본 브랜드". 처음 실행 시 불러옴
// ─────────────────────────────────────────────────────────────
import { clone, deepMerge, uid } from './util.js';
import { PRESETS } from './presets.js';

export const FONTS = [
  'Pretendard',
  'Noto Sans KR',
  'Black Han Sans',
  'Do Hyeon',
  'Jua',
  'Gowun Dodum',
  'Nanum Myeongjo',
  'Nanum Pen Script',
];

export const WHISPER_MODELS = [
  ['onnx-community/whisper-tiny', 'Tiny · 가장 빠름 (정확도 낮음)'],
  ['onnx-community/whisper-base', 'Base · 빠름 (기본)'],
  ['onnx-community/whisper-small', 'Small · 한국어 추천 (다운로드 큼)'],
  ['onnx-community/whisper-large-v3-turbo', 'Large v3 Turbo · 최고 정확도 (WebGPU 권장)'],
];

export const DEFAULT_BRAND = {
  id: 'brand_default',
  name: '내 브랜드',
  palette: ['#FF5A36', '#FFD23F', '#111111', '#FFFFFF', '#2EC4B6'],
  canvas: { aspect: '9:16', fps: 30, fit: 'cover', background: '#0E0E10' },
  grade: { brightness: 1.03, contrast: 1.08, saturation: 1.1, warmth: 0.1, vignette: 0.22 },
  captions: {
    enabled: true,
    font: 'Pretendard',
    weight: 800,
    size: 6.2, // 화면 짧은 변의 %
    color: '#FFFFFF',
    highlight: '#FFD23F', // *강조* 또는 키워드 색
    strokeColor: '#000000',
    strokeWidth: 14, // 글자 크기 대비 %
    box: false,
    boxColor: '#000000',
    boxOpacity: 0.55,
    y: 70, // 화면 높이 %
    maxChars: 14,
    maxLines: 2,
    animation: 'pop',
    shadow: true,
    keywords: '',
  },
  hook: {
    enabled: true,
    duration: 3,
    font: 'Pretendard',
    weight: 900,
    size: 7.4,
    color: '#111111',
    highlight: '#FF5A36',
    bg: '#FFD23F',
    y: 15,
    animation: 'slide',
  },
  logo: { image: '', position: 'top-right', size: 14, opacity: 0.9, margin: 4 },
  progress: { enabled: true, color: '#FFD23F', height: 0.7, position: 'bottom' },
  intro: { enabled: false, duration: 1.2, text: '', bg: '#FF5A36', color: '#FFFFFF', showLogo: true },
  outro: { enabled: true, duration: 2, text: '팔로우하고 다음 영상도 보기', bg: '#111111', color: '#FFFFFF', showLogo: true },
  cut: {
    silenceCut: true,
    thresholdMode: 'auto',
    thresholdDb: -40,
    minSilence: 0.35,
    padding: 0.1,
    minClip: 0.35,
    punchZoom: true,
    zoomAmount: 1.12,
    speed: 1,
  },
  audio: {
    normalize: true,
    targetDb: -18,
    compressor: true,
    bgmAssetId: '',
    bgmName: '',
    bgmVolume: 0.15,
    duck: true,
    duckLevel: 0.35,
    fadeOut: 1.5,
  },
  autoCaptions: { enabled: true, model: 'onnx-community/whisper-base', language: 'korean' },
  export: { bitrate: 12 },
  fonts: [], // 업로드한 폰트: { family, assetId }
};

const ASPECT_OPTS = [
  ['9:16', '9:16 · 릴스/쇼츠/틱톡'],
  ['4:5', '4:5 · 인스타 피드'],
  ['1:1', '1:1 · 정사각'],
  ['16:9', '16:9 · 유튜브'],
];

export const BRAND_SCHEMA = [
  {
    title: '캔버스 · 색감',
    fields: [
      { key: 'palette', label: '브랜드 팔레트', type: 'palette', help: '모든 색상 선택기에 추천색으로 나타납니다' },
      { key: 'canvas.aspect', label: '기본 화면 비율', type: 'select', options: ASPECT_OPTS },
      { key: 'canvas.fit', label: '화면 채우기', type: 'select', options: [['cover', '꽉 채우기 (가장자리 크롭)'], ['blur', '블러 배경 + 원본 전체'], ['contain', '단색 배경 + 원본 전체']] },
      { key: 'canvas.background', label: '배경색', type: 'color' },
      { key: 'canvas.fps', label: '프레임레이트', type: 'select', options: [[24, '24fps 시네마'], [30, '30fps 기본'], [60, '60fps 부드럽게']] },
      { key: 'grade.brightness', label: '밝기', type: 'range', min: 0.7, max: 1.3, step: 0.01 },
      { key: 'grade.contrast', label: '대비', type: 'range', min: 0.7, max: 1.5, step: 0.01 },
      { key: 'grade.saturation', label: '채도', type: 'range', min: 0, max: 1.8, step: 0.01 },
      { key: 'grade.warmth', label: '색온도 (− 차갑게 / + 따뜻하게)', type: 'range', min: -0.5, max: 0.5, step: 0.01 },
      { key: 'grade.vignette', label: '비네팅', type: 'range', min: 0, max: 0.8, step: 0.01 },
    ],
  },
  {
    title: '자막 스타일',
    fields: [
      { key: 'captions.enabled', label: '자막 표시', type: 'toggle' },
      { key: 'captions.font', label: '폰트', type: 'font' },
      { key: 'captions.weight', label: '굵기', type: 'select', options: [[400, '보통'], [600, '세미볼드'], [700, '볼드'], [800, '엑스트라볼드'], [900, '블랙']] },
      { key: 'captions.size', label: '크기', type: 'range', min: 3, max: 12, step: 0.1 },
      { key: 'captions.color', label: '글자색', type: 'color' },
      { key: 'captions.highlight', label: '강조색 (*단어* / 키워드)', type: 'color' },
      { key: 'captions.keywords', label: '자동 강조 키워드 (쉼표로 구분)', type: 'text', placeholder: '예: 무료, 꿀팁, 브랜드명' },
      { key: 'captions.strokeColor', label: '외곽선 색', type: 'color' },
      { key: 'captions.strokeWidth', label: '외곽선 두께', type: 'range', min: 0, max: 30, step: 1 },
      { key: 'captions.shadow', label: '그림자', type: 'toggle' },
      { key: 'captions.box', label: '배경 박스', type: 'toggle' },
      { key: 'captions.boxColor', label: '박스 색', type: 'color' },
      { key: 'captions.boxOpacity', label: '박스 불투명도', type: 'range', min: 0, max: 1, step: 0.05 },
      { key: 'captions.y', label: '세로 위치 (%)', type: 'range', min: 10, max: 92, step: 1 },
      { key: 'captions.maxChars', label: '한 줄 최대 글자수', type: 'range', min: 6, max: 30, step: 1 },
      { key: 'captions.maxLines', label: '최대 줄 수', type: 'select', options: [[1, '1줄'], [2, '2줄'], [3, '3줄']] },
      { key: 'captions.animation', label: '등장 효과', type: 'select', options: [['none', '없음'], ['pop', '팝 (튀어나오기)'], ['fade', '페이드'], ['rise', '아래에서 위로']] },
    ],
  },
  {
    title: '후킹 타이틀 (첫 장면 상단 문구)',
    fields: [
      { key: 'hook.enabled', label: '사용', type: 'toggle' },
      { key: 'hook.duration', label: '표시 시간 (초)', type: 'range', min: 1, max: 10, step: 0.5 },
      { key: 'hook.font', label: '폰트', type: 'font' },
      { key: 'hook.weight', label: '굵기', type: 'select', options: [[400, '보통'], [700, '볼드'], [800, '엑스트라볼드'], [900, '블랙']] },
      { key: 'hook.size', label: '크기', type: 'range', min: 3, max: 14, step: 0.1 },
      { key: 'hook.color', label: '글자색', type: 'color' },
      { key: 'hook.highlight', label: '강조색 (*단어*)', type: 'color', help: '박스 색과 다른 색을 고르세요' },
      { key: 'hook.bg', label: '박스 색', type: 'color' },
      { key: 'hook.y', label: '세로 위치 (%)', type: 'range', min: 5, max: 60, step: 1 },
      { key: 'hook.animation', label: '등장 효과', type: 'select', options: [['none', '없음'], ['slide', '슬라이드'], ['pop', '팝']] },
    ],
  },
  {
    title: '로고 · 진행바',
    fields: [
      { key: 'logo.image', label: '로고 이미지 (PNG 권장)', type: 'image' },
      { key: 'logo.position', label: '로고 위치', type: 'select', options: [['top-left', '좌상단'], ['top-right', '우상단'], ['bottom-left', '좌하단'], ['bottom-right', '우하단']] },
      { key: 'logo.size', label: '로고 크기 (%)', type: 'range', min: 4, max: 40, step: 1 },
      { key: 'logo.opacity', label: '로고 불투명도', type: 'range', min: 0.1, max: 1, step: 0.05 },
      { key: 'logo.margin', label: '여백 (%)', type: 'range', min: 0, max: 12, step: 0.5 },
      { key: 'progress.enabled', label: '진행바 표시', type: 'toggle' },
      { key: 'progress.color', label: '진행바 색', type: 'color' },
      { key: 'progress.height', label: '진행바 두께', type: 'range', min: 0.2, max: 2.5, step: 0.1 },
      { key: 'progress.position', label: '진행바 위치', type: 'select', options: [['top', '상단'], ['bottom', '하단']] },
    ],
  },
  {
    title: '인트로 · 아웃트로',
    fields: [
      { key: 'intro.enabled', label: '인트로 사용', type: 'toggle' },
      { key: 'intro.duration', label: '인트로 길이 (초)', type: 'range', min: 0.5, max: 5, step: 0.1 },
      { key: 'intro.text', label: '인트로 문구 (비우면 후킹 문구 사용)', type: 'text' },
      { key: 'intro.bg', label: '인트로 배경', type: 'color' },
      { key: 'intro.color', label: '인트로 글자색', type: 'color' },
      { key: 'intro.showLogo', label: '인트로에 로고', type: 'toggle' },
      { key: 'outro.enabled', label: '아웃트로 사용', type: 'toggle' },
      { key: 'outro.duration', label: '아웃트로 길이 (초)', type: 'range', min: 0.5, max: 6, step: 0.1 },
      { key: 'outro.text', label: '아웃트로 문구 (CTA)', type: 'text' },
      { key: 'outro.bg', label: '아웃트로 배경', type: 'color' },
      { key: 'outro.color', label: '아웃트로 글자색', type: 'color' },
      { key: 'outro.showLogo', label: '아웃트로에 로고', type: 'toggle' },
    ],
  },
  {
    title: '컷 편집 규칙',
    fields: [
      { key: 'cut.silenceCut', label: '무음 구간 자동 컷', type: 'toggle' },
      { key: 'cut.thresholdMode', label: '무음 기준', type: 'select', options: [['auto', '자동 (영상마다 측정)'], ['manual', '수동 (아래 dB 사용)']] },
      { key: 'cut.thresholdDb', label: '무음 기준 dB (수동)', type: 'range', min: -60, max: -20, step: 1 },
      { key: 'cut.minSilence', label: '이 시간 이상 쉬면 컷 (초)', type: 'range', min: 0.15, max: 1.5, step: 0.05, help: '짧을수록 템포가 빨라집니다' },
      { key: 'cut.padding', label: '말 앞뒤 여유 (초)', type: 'range', min: 0, max: 0.4, step: 0.01 },
      { key: 'cut.minClip', label: '최소 클립 길이 (초)', type: 'range', min: 0.1, max: 2, step: 0.05 },
      { key: 'cut.punchZoom', label: '점프컷마다 줌 교차 (펀치인)', type: 'toggle' },
      { key: 'cut.zoomAmount', label: '펀치인 배율', type: 'range', min: 1.02, max: 1.5, step: 0.01 },
      { key: 'cut.speed', label: '기본 재생 속도', type: 'select', options: [[1, '1.0x'], [1.05, '1.05x'], [1.1, '1.1x'], [1.15, '1.15x'], [1.25, '1.25x']] },
    ],
  },
  {
    title: '오디오',
    fields: [
      { key: 'audio.normalize', label: '목소리 음량 자동 맞춤', type: 'toggle' },
      { key: 'audio.targetDb', label: '목표 음량 (dB)', type: 'range', min: -30, max: -10, step: 1 },
      { key: 'audio.compressor', label: '컴프레서 (목소리 고르게)', type: 'toggle' },
      { key: 'audio.bgmAssetId', label: '브랜드 BGM', type: 'audio' },
      { key: 'audio.bgmVolume', label: 'BGM 볼륨', type: 'range', min: 0, max: 1, step: 0.01 },
      { key: 'audio.duck', label: '말할 때 BGM 자동으로 줄이기 (덕킹)', type: 'toggle' },
      { key: 'audio.duckLevel', label: '덕킹 시 BGM 비율', type: 'range', min: 0, max: 1, step: 0.05 },
      { key: 'audio.fadeOut', label: 'BGM 페이드아웃 (초)', type: 'range', min: 0, max: 5, step: 0.1 },
    ],
  },
  {
    title: '자동 자막 (AI 음성 인식)',
    fields: [
      { key: 'autoCaptions.enabled', label: '자동 편집 시 자막 생성', type: 'toggle' },
      { key: 'autoCaptions.model', label: '인식 모델', type: 'select', options: WHISPER_MODELS, help: '처음 한 번 모델을 내려받고 이후엔 캐시됩니다. 영상은 서버로 전송되지 않고 브라우저 안에서 인식합니다.' },
      { key: 'autoCaptions.language', label: '언어', type: 'select', options: [['korean', '한국어'], ['english', '영어'], ['japanese', '일본어']] },
      { key: 'export.bitrate', label: '내보내기 화질 (Mbps)', type: 'range', min: 4, max: 30, step: 1 },
    ],
  },
];

// ── 저장/불러오기 ─────────────────────────────────────────────
const LS_KEY = 'bve.brands.v1';
const LS_ACTIVE = 'bve.activeBrand';

export function normalizeBrand(b) {
  const out = deepMerge(clone(DEFAULT_BRAND), b ? clone(b) : {});
  if (!out.id) out.id = uid('brand');
  return out;
}

export function loadBrands() {
  try {
    return (JSON.parse(localStorage.getItem(LS_KEY)) || []).map(normalizeBrand);
  } catch {
    return [];
  }
}

export function saveBrands(list, activeId) {
  localStorage.setItem(LS_KEY, JSON.stringify(list));
  if (activeId) localStorage.setItem(LS_ACTIVE, activeId);
}

export async function fetchRepoBrand() {
  try {
    const r = await fetch('brand/default.json', { cache: 'no-cache' });
    if (r.ok) return await r.json();
  } catch {
    /* 파일 없음 → 내장 기본값 */
  }
  return null;
}

export async function initBrands() {
  let list = loadBrands();
  if (!list.length) {
    const repo = await fetchRepoBrand();
    list = [normalizeBrand(repo || {}), ...PRESETS.map(normalizeBrand)];
    saveBrands(list, list[0].id);
  }
  const activeId = localStorage.getItem(LS_ACTIVE);
  return { list, active: list.find((b) => b.id === activeId) || list[0] };
}

export function brandAssetIds(list) {
  const ids = new Set();
  for (const b of list) {
    if (b.audio?.bgmAssetId) ids.add(b.audio.bgmAssetId);
    for (const f of b.fonts || []) if (f.assetId) ids.add(f.assetId);
  }
  return ids;
}
