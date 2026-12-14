// ─────────────────────────────────────────────────────────────
//  자동 편집 레시피 = 아래 순서대로 실행되는 단계(step)들
//  새 기능 추가: steps/ 에 파일 하나 만들고 여기 배열에 넣으면 끝.
//
//  step 형식:
//  {
//    id, label, desc,
//    toggle?: '브랜드 키 경로' | [...]  // 자동편집 탭에 켜기/끄기 스위치로 표시
//    run(ctx): ctx = { store, brand, mediaIds, apply(label, fn), log(msg), status(msg) }
//  }
// ─────────────────────────────────────────────────────────────
import analyze from './analyze.js';
import cut from './cut.js';
import punchZoom from './punchZoom.js';
import cards from './cards.js';
import hook from './hook.js';
import bgm from './bgm.js';
import captions from './captions.js';

export const STEPS = [analyze, cut, punchZoom, cards, hook, bgm, captions];
