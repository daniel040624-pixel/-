// 시작용 브랜드 프리셋. DEFAULT_BRAND 위에 덮어쓰는 "차이점"만 적습니다.
// 새 프리셋을 추가하려면 이 배열에 객체 하나만 추가하면 됩니다.
export const PRESETS = [
  {
    id: 'preset_clean',
    name: '프리셋 · 클린 미니멀',
    palette: ['#FFFFFF', '#111111', '#9AA0A6', '#E8E3DA'],
    grade: { brightness: 1.04, contrast: 1.02, saturation: 0.92, warmth: 0.04, vignette: 0.1 },
    captions: {
      font: 'Pretendard', weight: 600, size: 5.2, color: '#FFFFFF', highlight: '#FFFFFF',
      strokeColor: '#000000', strokeWidth: 0, box: true, boxColor: '#000000', boxOpacity: 0.45,
      y: 78, animation: 'fade', shadow: false,
    },
    hook: { font: 'Pretendard', weight: 700, size: 6.4, color: '#111111', bg: '#FFFFFF', y: 14 },
    progress: { enabled: false },
    outro: { bg: '#FFFFFF', color: '#111111' },
    cut: { punchZoom: false },
  },
  {
    id: 'preset_pop',
    name: '프리셋 · 볼드 팝',
    palette: ['#7B2FF7', '#00E5A8', '#FFE600', '#111111', '#FFFFFF'],
    grade: { brightness: 1.05, contrast: 1.14, saturation: 1.28, warmth: 0, vignette: 0.18 },
    captions: {
      font: 'Black Han Sans', weight: 400, size: 7.2, color: '#FFFFFF', highlight: '#00E5A8',
      strokeColor: '#111111', strokeWidth: 18, box: false, y: 66, animation: 'pop', shadow: true,
    },
    hook: { font: 'Black Han Sans', weight: 400, size: 8.4, color: '#FFFFFF', highlight: '#FFE600', bg: '#7B2FF7', y: 15 },
    progress: { enabled: true, color: '#00E5A8' },
    intro: { enabled: true, bg: '#7B2FF7' },
    outro: { bg: '#7B2FF7' },
    cut: { zoomAmount: 1.18, speed: 1.1 },
  },
];
