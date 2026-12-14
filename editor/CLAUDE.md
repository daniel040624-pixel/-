# editor/ — 브랜드 영상 편집기 개발 가이드 (for Claude)

사용자는 이 편집기를 **대화로 계속 고쳐 나갑니다**. 요청을 받으면 이 문서의 구조와 규칙을 따라 수정하고,
`CHANGELOG.md` 에 한 줄을 추가하고, `node editor/tests/smoke.cjs` 로 확인하세요.

## 원칙
- **빌드 없음**: 순수 ES 모듈 + HTML/CSS. 번들러·프레임워크·npm 런타임 의존성 추가 금지 (CDN 폰트와 transformers.js 워커만 예외).
  GitHub Pages 에 그대로 올라가야 합니다.
- **UI 문구는 한국어**. 사용자는 비개발자 크리에이터입니다 — 버튼/도움말은 쉬운 말로.
- **톤앤매너 값은 하드코딩 금지**: 색·크기·타이밍 등 "브랜드가 바꾸고 싶을 만한 값"은 `brand.js` 에 옵션으로 추가하고 renderer/steps 에서 읽습니다.
- 영상은 서버로 보내지 않습니다 (모든 처리는 브라우저 안).

## 파일 지도
```
editor/
  index.html, styles.css      화면 골격 · 편집기 UI 테마(결과물 브랜드 색과 별개)
  brand/default.json          저장소에 커밋된 "사용자의 기본 브랜드". 처음 실행 시 로드
  js/
    main.js                   시작점: 복원 → Player/Renderer 생성 → UI·이벤트·단축키 연결 · 내보내기 모달
    state.js                  store(상태·이벤트·undo/redo) + project 데이터 구조 설명
    brand.js                  DEFAULT_BRAND(모든 옵션 기본값) · BRAND_SCHEMA(브랜드 패널 자동 생성) · 저장
    presets.js                시작용 프리셋 (DEFAULT_BRAND 에 덮어쓰는 차이점만)
    model.js                  타임라인 계산 (layout, itemAt, 원본↔타임라인 시간 변환, splitAt)
    media.js                  가져오기 · IndexedDB blob · 오디오 분석(10ms dB) · 16kHz PCM
    analysis.js               무음 감지 → 말하는 구간
    renderer.js               한 프레임 합성 (영상·색보정·카드·오버레이·자막·로고·진행바)
    text.js                   캔버스 텍스트 (*강조*, 키워드, 줄바꿈, 외곽선, 박스)
    player.js                 재생 엔진 (A/B video 프리로드, WebAudio 믹스, 덕킹, BGM)
    exporter.js               MediaRecorder 실시간 녹화 (MP4 우선, 없으면 WebM)
    captions.js               Whisper 결과 → 자막 분할, SRT 입출력
    transcribe.js + workers/asr-worker.js   브라우저 내 Whisper (transformers.js@3, WebGPU→WASM)
    fonts.js                  폰트 업로드/등록/사전 로딩
    pipeline.js               자동 편집 실행기
    steps/                    ★ 자동 편집 레시피 단계들 (index.js 의 STEPS 순서대로 실행)
    actions.js                사용자 동작(자르기·삭제·가져오기·자동편집·새 프로젝트)
    ui/timeline.js            4트랙 타임라인 (드래그 트림/이동/순서변경, 스냅)
    ui/inspector.js           선택 항목 속성 패널
    ui/panels.js              자동편집 · 미디어 · 자막 · 브랜드 패널
    ui/fields.js              폼 필드 헬퍼
  tests/smoke.cjs             Playwright 스모크 테스트 (ffmpeg 로 테스트 영상 생성)
```

## 데이터 모델 핵심 (깨지면 안 되는 불변식)
- `project` 는 **순수 JSON** (undo 스냅샷 = JSON.stringify). Blob/TypedArray/DOM 을 넣지 말 것 → 런타임 캐시는 `media.js` 의 `runtime`.
- `segments` 는 순서대로 이어붙는 영상 트랙. 위치(t0/t1)는 저장하지 않고 `layout()` 으로 계산.
- **자막(captions)은 원본 영상 시간(mediaId, s, e)** 기준 → 컷·순서·속도를 바꿔도 싱크 유지. 표시 위치는 `captionPieces()`.
- `overlays`, `music` 은 **타임라인 시간** 기준.
- 렌더러의 모든 크기는 `u = min(W,H)/100` 비례 → 미리보기(640px)와 내보내기(1080px)가 동일하게 보임.
- 변경은 `store.commit(fn, source)` (undo 1단계) 또는 연속 입력은 `store.softCommit(key, fn, source)`.
  `source` 는 자기 자신 패널의 재렌더(포커스 손실)를 피하는 데 쓰입니다 (main.js 의 `store.on('project')` 참고).

## 자주 오는 요청 → 수정 방법

### A. 브랜드 옵션 추가 (예: "자막 배경을 그라데이션으로")
1. `brand.js` `DEFAULT_BRAND` 에 기본값 추가
2. 같은 파일 `BRAND_SCHEMA` 해당 섹션에 필드 한 줄 (type: color|range|select|toggle|text|font|image|audio|palette) → 브랜드 패널 UI 자동 생성
3. `renderer.js`(화면) 또는 `steps/*`(자동편집) 에서 값 사용
4. 필요하면 `brand/default.json` 에도 같은 키 추가 (없어도 기본값으로 채워짐: `normalizeBrand`)

### B. 자동 편집 단계 추가 (예: "필러 단어 제거", "자동 효과음")
1. `js/steps/새단계.js` 작성: `{ id, label, desc, toggle?: '브랜드키', async run(ctx) }`
   - `ctx = { store, brand, mediaIds, apply(label, fn), log(msg, kind), status(msg) }`
   - 프로젝트 변경은 반드시 `ctx.apply('이름', p => {...})` 로 (undo 가능)
2. `steps/index.js` 의 `STEPS` 배열에 원하는 순서로 추가 → 자동편집 탭 레시피에 스위치 자동 표시
3. 단계의 옵션은 A 방법으로 브랜드에 추가

### C. 자막 애니메이션/스타일 추가
- `renderer.js` `drawCaption()` 의 animation 분기 + `brand.js` `captions.animation` options 에 항목 추가.
- 단어별 하이라이트(카라오케)는 단어 타임스탬프가 필요: `asr-worker.js` 에서 `return_timestamps: 'word'` 로 받아 caption 에 `words:[{t,s,e}]` 를 저장하는 방식 권장.

### D. 기본 브랜드 값 변경 ("기본 색을 네이비로")
- `editor/brand/default.json` 수정. (이미 사용 중인 브라우저는 브랜드 탭 > `저장소 기본값 불러오기`)

### E. 새 트랙/요소 종류 (예: 스티커 이미지, 효과음)
- `state.js` project 에 배열 추가(+`migrateProject` 기본값), `renderer.js` 그리기, `ui/timeline.js` ROWS 에 행 추가,
  `ui/inspector.js` 에 속성 패널, 오디오면 `player.js` 에 `syncMusic` 과 같은 동기화.

## 테스트
```
node editor/tests/smoke.cjs      # 자동편집·재생·자르기/undo·내보내기 확인 (자막 AI 는 네트워크 필요라 제외)
```
UI 를 바꿨으면 Playwright 로 스크린샷을 찍어 눈으로도 확인하세요 (`window.__bve` 로 store/player/actions 접근 가능).

## 알려진 한계 / 다음 후보
- 내보내기가 실시간(MediaRecorder). 더 빠른 오프라인 렌더는 WebCodecs + mp4 muxer 로 교체 가능.
- 트랜지션(크로스페이드) 없음 — 컷 전환은 하드컷.
- 필러 단어 제거, 단어 단위 자막, 자동 효과음, 여러 프로젝트 목록 — 아직 없음 (위 B/C/E 방식으로 추가).
